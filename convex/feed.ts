import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import { query, type QueryCtx } from "./_generated/server";
import { pageTitle, visibleLevels } from "./lib/audience";
import { getAuthenticatedUser } from "./lib/auth";
import {
	loadSeenOnCurius,
	sharedCuriusId,
	withoutCurius,
} from "./lib/curiusCopy";
import { getFriendIds, publicUser } from "./lib/friends";
import { clampLimit } from "./lib/limits";
import {
	mergeNewestFirst,
	parseTimeCursor,
	savedTime,
	type TimeCursor,
} from "./lib/recency";

const EMPTY = { page: [], isDone: true, continueCursor: "" };
const MAX_PAGE = 100;

/** Friends in a stable order, which paging through ties relies on. */
async function loadFriends(ctx: QueryCtx, userId: Id<"users">) {
	const ids = (await getFriendIds(ctx, userId)).toSorted();
	const friends = await Promise.all(ids.map((id) => ctx.db.get(id)));
	return friends.filter((f) => f !== null);
}

/** One range per audience a friend may see, so private rows are never read. */
function highlightSources(
	ctx: QueryCtx,
	friends: Doc<"users">[],
	{ before }: TimeCursor
) {
	return friends.flatMap((friend) =>
		(["friends", "public"] as const).map((visibility) =>
			ctx.db
				.query("highlights")
				.withIndex("by_userId_visibility_savedAt", (q) =>
					q
						.eq("userId", friend._id)
						.eq("visibility", visibility)
						.lte("savedAt", before)
				)
				.order("desc")
		)
	);
}

/** The same for bookmarks, whose audience can follow a setting. */
function bookmarkSources(
	ctx: QueryCtx,
	friends: Doc<"users">[],
	{ before }: TimeCursor
) {
	return friends.flatMap((friend) =>
		visibleLevels(friend, "friend").map((level) =>
			ctx.db
				.query("bookmarks")
				.withIndex("by_userId_visibility_savedAt", (q) =>
					q
						.eq("userId", friend._id)
						.eq("visibility", level)
						.lte("savedAt", before)
				)
				.order("desc")
		)
	);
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
