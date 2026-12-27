import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import { mutation, query, type QueryCtx } from "./_generated/server";
import { pageTitle } from "./lib/audience";
import { getAuthenticatedUser, requireAuth } from "./lib/auth";
import { type Banned, loadBanned, withoutBanned } from "./lib/banned";
import { commentsOf, oldestFirst } from "./lib/comments";
import {
	loadSeenOnCurius,
	sharedCuriusId,
	withoutCurius,
} from "./lib/curiusCopy";
import { bookmarkSources, highlightSources } from "./lib/friendItems";
import { getFriendIds, publicUser } from "./lib/friends";
import { clampLimit } from "./lib/limits";
import { mergeNewestFirst, parseTimeCursor, savedTime } from "./lib/recency";
import { markCommentSeen, markThreadSeen, UNREAD_FOR_MS } from "./lib/unread";

const EMPTY = { page: [], isDone: true, continueCursor: "" };
const MAX_PAGE = 100;

/** Friends in a stable order, which paging through ties relies on. */
async function loadFriends(ctx: QueryCtx, userId: Id<"users">) {
	const ids = (await getFriendIds(ctx, userId)).toSorted();
	const friends = await Promise.all(ids.map((id) => ctx.db.get(id)));
	return friends.filter((f) => f !== null);
}

function attachUser(friends: Doc<"users">[]) {
	const byId = new Map(friends.map((f) => [f._id, publicUser(f)]));
	return <T extends Doc<"highlights"> | Doc<"bookmarks">>(item: T) => ({
		...withoutCurius(item),
		note: undefined,
		audienceSetAt: undefined,
		visibility: "selector" in item ? item.visibility : undefined,
		savedAt: savedTime(item),
		user: byId.get(item.userId) ?? null,
	});
}

/** Comments counted for one highlight; 100 means "100 or more". */
const MAX_COMMENTS = 100;

/** How much was said about a highlight, and what its author said first. */
async function describeComments(
	ctx: QueryCtx,
	h: Doc<"highlights">,
	banned: Banned
) {
	const comments = withoutBanned(
		await commentsOf(ctx, h._id).take(MAX_COMMENTS),
		banned
	);
	const own = oldestFirst(comments).find((c) => c.authorId === h.userId);
	const author = own && (await ctx.db.get(own.authorId));
	return {
		commentCount: comments.length,
		comment: author
			? { content: own.content, author: publicUser(author) }
			: undefined,
	};
}

/**
 * The homepage feed: friends' highlights and bookmarks, newest first.
 * `hasFriends` lets the empty state tell "add someone" from "nothing yet".
 */
export const home = query({
	args: { limit: v.optional(v.number()), cursor: v.optional(v.string()) },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return { items: [], hasFriends: false, nextCursor: null };

		const friends = await loadFriends(ctx, auth.userId);
		const cursor = parseTimeCursor(args.cursor);
		const { page, isDone, continueCursor } = await mergeNewestFirst<
			Doc<"highlights"> | Doc<"bookmarks">
		>(
			[
				...highlightSources(ctx, friends, cursor),
				...bookmarkSources(ctx, friends, cursor),
			],
			clampLimit(args.limit, 20, MAX_PAGE),
			cursor
		);

		const banned = await loadBanned(ctx);
		const seen = await loadSeenOnCurius(ctx, auth.userId);
		const byId = new Map(friends.map((f) => [f._id, publicUser(f)]));
		return {
			items: await Promise.all(
				page.map(async (item) => {
					const base = {
						_id: item._id,
						_creationTime: item._creationTime,
						savedAt: savedTime(item),
						url: item.url,
						user: byId.get(item.userId) ?? null,
					};
					return "selector" in item
						? {
								...base,
								kind: "highlight" as const,
								title: await pageTitle(ctx, item, "friend"),
								text: item.text,
								...(await describeComments(ctx, item, banned)),
								externalId: sharedCuriusId(item, seen),
							}
						: {
								...base,
								kind: "bookmark" as const,
								title: item.title,
								description: item.description,
								favicon: item.favicon,
							};
				})
			),
			hasFriends: friends.length > 0,
			nextCursor: isDone ? null : continueCursor,
		};
	},
});

export const feedHighlights = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return EMPTY;

		const friends = await loadFriends(ctx, auth.userId);
		const cursor = parseTimeCursor(args.paginationOpts.cursor);
		const result = await mergeNewestFirst(
			highlightSources(ctx, friends, cursor),
			clampLimit(args.paginationOpts.numItems, 20, MAX_PAGE),
			cursor
		);
		const present = attachUser(friends);
		return {
			...result,
			page: await Promise.all(
				result.page.map(async (h) => ({
					...present(h),
					title: await pageTitle(ctx, h, "friend"),
				}))
			),
		};
	},
});

export const feedBookmarks = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return EMPTY;

		const friends = await loadFriends(ctx, auth.userId);
		const cursor = parseTimeCursor(args.paginationOpts.cursor);
		const result = await mergeNewestFirst(
			bookmarkSources(ctx, friends, cursor),
			clampLimit(args.paginationOpts.numItems, 20, MAX_PAGE),
			cursor
		);
		return { ...result, page: result.page.map(attachUser(friends)) };
	},
});

const MAX_FOR_YOU = 10;
/** Rows looked through, since some may be about what the reader can't see. */
const MAX_UNREAD_READ = 200;

/** New comments that mention the reader or are where they took part. */
export const forYou = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];
		const { userId } = auth;
		const unread = await ctx.db
			.query("unreadComments")
			.withIndex("by_userId", (q) =>
				q.eq("userId", userId).gt("_creationTime", Date.now() - UNREAD_FOR_MS)
			)
			.order("desc")
			.take(MAX_UNREAD_READ);
		if (unread.length === 0) return [];

		const friendIds = new Set(await getFriendIds(ctx, userId));
		const banned = await loadBanned(ctx);
		const items = [];
		for (const { commentId, highlightId, kind } of unread) {
			if (items.length === MAX_FOR_YOU) break;
			const comment = await ctx.db.get(commentId);
			const highlight = await ctx.db.get(highlightId);
			if (!comment || comment.deletedAt || !highlight) continue;
			if (banned.has(comment.authorId) || banned.has(highlight.userId))
				continue;
			const isOwn = highlight.userId === userId;
			const isFriends = friendIds.has(highlight.userId);
			const canSee =
				isOwn ||
				highlight.visibility === "public" ||
				(highlight.visibility === "friends" && isFriends);
			const author = canSee ? await ctx.db.get(comment.authorId) : null;
			if (!author) continue;
			const viewer = isFriends ? "friend" : "stranger";
			items.push({
				commentId,
				kind,
				content: comment.content,
				savedAt: savedTime(comment),
				author: publicUser(author),
				highlightId,
				highlightText: highlight.text,
				url: highlight.url,
				title: await pageTitle(ctx, highlight, isOwn ? "owner" : viewer),
			});
		}
		return items;
	},
});

/** Take one comment, or everything about one highlight, out of `forYou`. */
export const markSeen = mutation({
	args: {
		commentId: v.optional(v.id("comments")),
		highlightId: v.optional(v.id("highlights")),
	},
	handler: async (ctx, { commentId, highlightId }) => {
		const { userId } = await requireAuth(ctx);
		if (!commentId && !highlightId) {
			throw new ConvexError("Say which comment or highlight was seen.");
		}
		if (commentId) await markCommentSeen(ctx, userId, commentId);
		if (highlightId) await markThreadSeen(ctx, userId, highlightId);
		return { success: true };
	},
});
