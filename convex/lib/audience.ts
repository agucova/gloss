import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Counts } from "./stats";

import { areFriends } from "./friends";

/**
 * Who may see a bookmark.
 *
 * Every bookmark has an audience of its own, given when it is saved. The
 * owner's `bookmarksVisibility` setting is only the default for new ones, so
 * changing it never shows older pages to more people.
 *
 * Rows from before that have no `visibility` until the backfill reaches them,
 * and keep the audience the setting gave them when it was last theirs to
 * decide (`olderBookmarksVisibility`). A profile the viewer can't open hides
 * everything.
 */

type Ctx = QueryCtx | MutationCtx;
export type Visibility = Doc<"highlights">["visibility"];
export type Viewer = "owner" | "friend" | "stranger";
type Owner = Pick<
	Doc<"users">,
	"bookmarksVisibility" | "olderBookmarksVisibility" | "profileVisibility"
>;

const SEEN_BY: Record<Viewer, readonly Visibility[]> = {
	owner: ["private", "friends", "public"],
	friend: ["friends", "public"],
	stranger: ["public"],
};

/** The audience of the user's rows that have none of their own. */
export function fallbackVisibility(owner: Owner): Visibility {
	return (
		owner.olderBookmarksVisibility ?? owner.bookmarksVisibility ?? "public"
	);
}

export function bookmarkVisibility(
	bookmark: Pick<Doc<"bookmarks">, "visibility">,
	owner: Owner | null
): Visibility {
	return bookmark.visibility ?? (owner ? fallbackVisibility(owner) : "private");
}

/**
 * The stored `visibility` values this viewer may see. Undefined stands for
 * rows without one.
 */
export function visibleLevels(
	owner: Owner,
	viewer: Viewer
): (Visibility | undefined)[] {
	const seen = SEEN_BY[viewer];
	if (!seen.includes(owner.profileVisibility ?? "public")) return [];
	return seen.includes(fallbackVisibility(owner))
		? [...seen, undefined]
		: [...seen];
}

export function canSeeBookmark(
	bookmark: Pick<Doc<"bookmarks">, "visibility">,
	owner: Owner,
	viewer: Viewer
): boolean {
	return visibleLevels(owner, viewer).includes(bookmark.visibility);
}

export function ownCounts(counts: Counts): Record<Visibility, number> {
	return {
		private: counts.bookmarksPrivate ?? 0,
		friends: counts.bookmarksFriends ?? 0,
		public: counts.bookmarksPublic ?? 0,
	};
}

/** How many of a user's bookmarks have no audience of their own yet. */
export function followingCount(counts: Counts): number {
	const own = ownCounts(counts);
	return counts.bookmarks - own.private - own.friends - own.public;
}

/** How many of a user's bookmarks this viewer may see. */
export function visibleBookmarkCount(
	counts: Counts,
	owner: Owner,
	viewer: Viewer
): number {
	const own = ownCounts(counts);
	return visibleLevels(owner, viewer).reduce(
		(sum, level) => sum + (level ? own[level] : followingCount(counts)),
		0
	);
}

/** The change in counts from adding or removing a bookmark of this kind. */
export function bookmarkDelta(
	visibility: Visibility | undefined,
	change: 1 | -1
): Partial<Counts> {
	switch (visibility) {
		case "private":
			return { bookmarksPrivate: change };
		case "friends":
			return { bookmarksFriends: change };
		case "public":
			return { bookmarksPublic: change };
		case undefined:
			return {};
	}
}

/**
 * A highlight's page title: its own, or the one on its author's bookmark of
 * the page. A bookmark the viewer can't see stays out of it, since its title
 * may be the author's own words.
 */
export async function pageTitle(
	ctx: Ctx,
	h: Doc<"highlights">,
	viewer: Viewer
): Promise<string | undefined> {
	if (h.title) return h.title;
	const bookmark = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", h.userId).eq("urlHash", h.urlHash)
		)
		.first();
	const owner = bookmark?.title ? await ctx.db.get(h.userId) : null;
	return bookmark && owner && canSeeBookmark(bookmark, owner, viewer)
		? bookmark.title
		: undefined;
}

export async function getViewer(
	ctx: Ctx,
	viewerId: Id<"users"> | null | undefined,
	ownerId: Id<"users">
): Promise<Viewer> {
	if (!viewerId) return "stranger";
	if (viewerId === ownerId) return "owner";
	return (await areFriends(ctx, viewerId, ownerId)) ? "friend" : "stranger";
}
