import { ConvexError, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

import { mutation, query } from "./_generated/server";
import { getAuthenticatedUser, requireAuth } from "./lib/auth";
import { loadBanned, withoutBanned } from "./lib/banned";
import { softDeleteComment } from "./lib/cascade";
import { commentsOf, hydrateComment, oldestFirst } from "./lib/comments";
import { areFriends, getFriendIds } from "./lib/friends";
import { keepHighlight } from "./lib/imports";
import { assertMaxLength, LIMITS } from "./lib/limits";
import { assertWithinLimit } from "./lib/ratelimit";
import { findCreated, rememberCreated } from "./lib/retries";
import { addUnread, updateUnread } from "./lib/unread";

function assertContent(content: string) {
	if (!content.trim()) throw new ConvexError("Comment is empty.");
	assertMaxLength("Comment", content, LIMITS.comment);
}

/** Mentions are limited to the author and their friends. */
async function insertMentions(
	ctx: MutationCtx,
	authorId: Id<"users">,
	commentId: Id<"comments">,
	mentionedUserIds: Id<"users">[]
): Promise<Id<"users">[]> {
	if (mentionedUserIds.length === 0) return [];
	const allowed = new Set([authorId, ...(await getFriendIds(ctx, authorId))]);
	const mentioned = [...new Set(mentionedUserIds)]
		.filter((id) => allowed.has(id))
		.slice(0, LIMITS.mentions);
	for (const mentionedUserId of mentioned) {
		await ctx.db.insert("commentMentions", { commentId, mentionedUserId });
	}
	return mentioned;
}

async function hydrateCommentById(
	ctx: QueryCtx | MutationCtx,
	id: Id<"comments">
) {
	const comment = await ctx.db.get(id);
	if (!comment) throw new ConvexError("Comment not found");
	return hydrateComment(ctx, comment);
}

export const getForHighlight = query({
	args: { highlightId: v.id("highlights") },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);

		// Check highlight visibility
		const highlight = await ctx.db.get(args.highlightId);
		const banned = await loadBanned(ctx);
		if (!highlight || banned.has(highlight.userId)) return [];

		// Visibility check
		if (highlight.visibility === "private") {
			if (!auth || highlight.userId !== auth.userId) return [];
		} else if (highlight.visibility === "friends") {
			if (!auth) return [];
			if (
				highlight.userId !== auth.userId &&
				!(await areFriends(ctx, auth.userId, highlight.userId))
			)
				return [];
		}

		const comments = await commentsOf(ctx, args.highlightId).collect();
		return Promise.all(
			oldestFirst(withoutBanned(comments, banned)).map((c) =>
				hydrateComment(ctx, c)
			)
		);
	},
});

export const create = mutation({
	args: {
		highlightId: v.id("highlights"),
		content: v.string(),
		parentId: v.optional(v.id("comments")),
		mentionedUserIds: v.optional(v.array(v.id("users"))),
		/** A UUID made by the client, reused when it repeats this request. */
		clientId: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);

		const created = await findCreated(ctx, "comments", userId, args.clientId);
		if (created) return hydrateComment(ctx, created);
		await assertWithinLimit(ctx, "commentCreate", userId);

		assertContent(args.content);

		const highlight = await ctx.db.get(args.highlightId);
		if (!highlight || (await ctx.db.get(highlight.userId))?.banned) {
			throw new ConvexError("Highlight not found");
		}

		// Authorization: can this user comment?
		if (highlight.userId !== userId) {
			if (highlight.visibility === "private")
				throw new ConvexError("Cannot comment on private highlight");
			if (highlight.visibility === "friends") {
				if (!(await areFriends(ctx, userId, highlight.userId)))
					throw new ConvexError("Cannot comment on this highlight");
			}
		}

		// Validate parent comment
		if (args.parentId) {
			const parent = await ctx.db.get(args.parentId);
			if (
				!parent ||
				parent.deletedAt ||
				parent.highlightId !== args.highlightId
			)
				throw new ConvexError("Invalid parent comment");
		}

		const commentId = await ctx.db.insert("comments", {
			highlightId: args.highlightId,
			authorId: userId,
			parentId: args.parentId,
			content: args.content,
			searchContent: args.content,
		});
		await keepHighlight(ctx, highlight);

		const mentioned = await insertMentions(
			ctx,
			userId,
			commentId,
			args.mentionedUserIds ?? []
		);
		const comment = await ctx.db.get(commentId);
		if (comment) await addUnread(ctx, comment, highlight, mentioned);
		await rememberCreated(ctx, "comments", userId, args.clientId, commentId);

		return hydrateCommentById(ctx, commentId);
	},
});

export const update = mutation({
	args: {
		id: v.id("comments"),
		content: v.string(),
		mentionedUserIds: v.optional(v.array(v.id("users"))),
	},
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		assertContent(args.content);
		const comment = await ctx.db.get(args.id);
		if (!comment || comment.deletedAt)
			throw new ConvexError("Comment not found");
		if (comment.authorId !== userId)
			throw new ConvexError("Not authorized to edit this comment");

		await ctx.db.patch(args.id, {
			content: args.content,
			searchContent: args.content,
			updatedAt: Date.now(),
		});
		// Matters for an imported comment: undoing the import now keeps it.
		const highlight = await ctx.db.get(comment.highlightId);
		if (highlight) await keepHighlight(ctx, highlight);

		// Re-sync mentions
		if (args.mentionedUserIds !== undefined) {
			const existingMentions = await ctx.db
				.query("commentMentions")
				.withIndex("by_commentId", (q) => q.eq("commentId", args.id))
				.collect();
			for (const m of existingMentions) {
				await ctx.db.delete(m._id);
			}

			const mentioned = await insertMentions(
				ctx,
				userId,
				args.id,
				args.mentionedUserIds
			);
			if (highlight) {
				const before = existingMentions.map((m) => m.mentionedUserId);
				await updateUnread(ctx, comment, highlight, before, mentioned);
			}
		}

		return hydrateCommentById(ctx, args.id);
	},
});

export const remove = mutation({
	args: { id: v.id("comments") },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const comment = await ctx.db.get(args.id);
		if (!comment) throw new ConvexError("Comment not found");

		// Author or highlight owner can delete
		const highlight = await ctx.db.get(comment.highlightId);
		if (comment.authorId !== userId && highlight?.userId !== userId)
			throw new ConvexError("Not authorized to delete this comment");

		await softDeleteComment(ctx, args.id);
		return { success: true };
	},
});
