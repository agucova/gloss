import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

import { deleteUnreadOf } from "./unread";

/**
 * Cascade delete a highlight and all its comments + comment mentions.
 */
export async function cascadeDeleteHighlight(
	ctx: MutationCtx,
	highlightId: Id<"highlights">
) {
	// Delete comment mentions for all comments on this highlight
	const comments = await ctx.db
		.query("comments")
		.withIndex("by_highlightId", (q) => q.eq("highlightId", highlightId))
		.collect();

	for (const comment of comments) {
		await deleteMentions(ctx, comment._id);
		await ctx.db.delete(comment._id);
	}

	await ctx.db.delete(highlightId);
}

/**
 * Cascade delete a bookmark and its tag associations.
 */
export async function cascadeDeleteBookmark(
	ctx: MutationCtx,
	bookmarkId: Id<"bookmarks">
) {
	const bookmarkTags = await ctx.db
		.query("bookmarkTags")
		.withIndex("by_bookmarkId", (q) => q.eq("bookmarkId", bookmarkId))
		.collect();
	for (const bt of bookmarkTags) {
		await ctx.db.delete(bt._id);
	}
	await ctx.db.delete(bookmarkId);
}

/**
 * Soft-delete a comment. The row stays so replies keep their place in the
 * thread, but the text goes: deleting has to mean the words are gone.
 */
export async function softDeleteComment(
	ctx: MutationCtx,
	commentId: Id<"comments">
) {
	await deleteMentions(ctx, commentId);
	await ctx.db.patch(commentId, {
		content: "",
		searchContent: undefined,
		deletedAt: Date.now(),
	});
}

/** Forget who a comment mentions, and who still has to see it. */
export async function deleteMentions(
	ctx: MutationCtx,
	commentId: Id<"comments">
) {
	const mentions = await ctx.db
		.query("commentMentions")
		.withIndex("by_commentId", (q) => q.eq("commentId", commentId))
		.collect();
	for (const mention of mentions) await ctx.db.delete(mention._id);
	await deleteUnreadOf(ctx, commentId);
}
