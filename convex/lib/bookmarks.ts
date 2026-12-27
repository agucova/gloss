import type { PaginationOptions } from "convex/server";

import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

import { canSeeBookmark, type Viewer, visibleLevels } from "./audience";
import { clampLimit, LIMITS } from "./limits";
import { mergeNewestFirst, parseTimeCursor, savedTime } from "./recency";
import { withTags } from "./tags";

const EMPTY = { page: [], isDone: true, continueCursor: "" };

interface ListArgs {
	paginationOpts: PaginationOptions;
	tagId?: Id<"tags">;
	search?: string;
}

/** One page of a user's own bookmarks, each with its tags. */
export async function listOwnBookmarks(
	ctx: QueryCtx,
	args: ListArgs & { userId: Id<"users"> }
) {
	const { userId, tagId } = args;
	if (tagId && (await ctx.db.get(tagId))?.userId !== userId) return EMPTY;

	const search = args.search?.trim().slice(0, LIMITS.searchQuery);
	if (search) {
		const hits = await ctx.db
			.query("bookmarks")
			.withSearchIndex("search_content", (q) =>
				q.search("searchContent", search).eq("userId", userId)
			)
			.take(tagId ? 200 : 50);
		return searchPage(ctx, hits, tagId, true);
	}
	if (tagId) return listTagged(ctx, tagId, args.paginationOpts, true);

	const result = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_savedAt", (q) => q.eq("userId", userId))
		.order("desc")
		.paginate(args.paginationOpts);
	return {
		...result,
		page: await Promise.all(result.page.map((b) => withTags(ctx, b))),
	};
}

/**
 * One page of the bookmarks someone else may see, without system tags or
 * notes. Each audience is read on its own, so hidden rows never use up a page
 * or show in its size.
 */
export async function listVisibleBookmarks(
	ctx: QueryCtx,
	args: ListArgs & { owner: Doc<"users">; viewer: Exclude<Viewer, "owner"> }
) {
	const { owner, viewer, tagId } = args;
	const levels = visibleLevels(owner, viewer);
	if (tagId) {
		const tag = await ctx.db.get(tagId);
		if (!tag || tag.userId !== owner._id || tag.isSystem) return EMPTY;
	}

	const search = args.search?.trim().slice(0, LIMITS.searchQuery);
	if (search) {
		const hits = await Promise.all(
			levels.map((level) =>
				ctx.db
					.query("bookmarks")
					.withSearchIndex("search_content", (q) =>
						q
							.search("searchContent", search)
							.eq("userId", owner._id)
							.eq("visibility", level)
					)
					.take(tagId ? 200 : 50)
			)
		);
		const newest = hits.flat().toSorted((a, b) => savedTime(b) - savedTime(a));
		return searchPage(ctx, newest, tagId, false);
	}
	if (tagId) {
		return listTagged(ctx, tagId, args.paginationOpts, false, (b) =>
			canSeeBookmark(b, owner, viewer)
		);
	}

	const cursor = parseTimeCursor(args.paginationOpts.cursor);
	const result = await mergeNewestFirst(
		levels.map((level) =>
			ctx.db
				.query("bookmarks")
				.withIndex("by_userId_visibility_savedAt", (q) =>
					q
						.eq("userId", owner._id)
						.eq("visibility", level)
						.lte("savedAt", cursor.before)
				)
				.order("desc")
		),
		clampLimit(args.paginationOpts.numItems, 20, 100),
		cursor
	);
	return {
		...result,
		page: await Promise.all(
			result.page.map((b) => withTags(ctx, b, { isOwner: false }))
		),
	};
}

async function searchPage(
	ctx: QueryCtx,
	hits: Doc<"bookmarks">[],
	tagId: Id<"tags"> | undefined,
	isOwner: boolean
) {
	const tagged = await Promise.all(
		hits.map((b) => withTags(ctx, b, { isOwner }))
	);
	const page = tagged
		.filter((b) => !tagId || b.tags.some((t) => t._id === tagId))
		.slice(0, 50);
	return { page, isDone: true, continueCursor: "" };
}

async function listTagged(
	ctx: QueryCtx,
	tagId: Id<"tags">,
	paginationOpts: PaginationOptions,
	isOwner: boolean,
	isVisible: (b: Doc<"bookmarks">) => boolean = () => true
) {
	const links = await ctx.db
		.query("bookmarkTags")
		.withIndex("by_tagId", (q) => q.eq("tagId", tagId))
		.order("desc")
		.paginate(paginationOpts);
	const bookmarks = await Promise.all(
		links.page.map((l) => ctx.db.get(l.bookmarkId))
	);
	return {
		...links,
		page: await Promise.all(
			bookmarks
				.filter((b) => b !== null)
				.filter(isVisible)
				.map((b) => withTags(ctx, b, { isOwner }))
		),
	};
}
