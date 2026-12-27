import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Per-user totals, kept in step by every write. Counting by reading the rows
 * would hit Convex's per-query read limit for anyone with a large library, and
 * `getMe` runs on every page.
 */
export interface Counts {
	private: number;
	friends: number;
	public: number;
	bookmarks: number;
	/** The same bookmarks by audience, but for rows that have none yet. */
	bookmarksPrivate?: number;
	bookmarksFriends?: number;
	bookmarksPublic?: number;
	/** Imported and untouched since. Rows from before imports counted lack it. */
	importedPages?: number;
	importedHighlights?: number;
}

type Ctx = QueryCtx | MutationCtx;

function findStats(ctx: Ctx, userId: Id<"users">) {
	return ctx.db
		.query("userStats")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

/** Whether an imported item is still just as the import left it. */
export function isUntouchedImport(item: {
	importSource?: string;
	importedAt?: number;
	updatedAt?: number;
}): boolean {
	// An import may stamp both times at once; a later update is the user's.
	return (
		item.importSource === "curius" &&
		(item.updatedAt ?? 0) <= (item.importedAt ?? 0)
	);
}

async function countRows(ctx: Ctx, userId: Id<"users">) {
	const counts = {
		private: 0,
		friends: 0,
		public: 0,
		bookmarks: 0,
		bookmarksPrivate: 0,
		bookmarksFriends: 0,
		bookmarksPublic: 0,
		importedPages: 0,
		importedHighlights: 0,
	};
	for await (const h of ctx.db
		.query("highlights")
		.withIndex("by_userId", (q) => q.eq("userId", userId))) {
		counts[h.visibility]++;
		if (isUntouchedImport(h)) counts.importedHighlights++;
	}
	for await (const b of ctx.db
		.query("bookmarks")
		.withIndex("by_userId", (q) => q.eq("userId", userId))) {
		counts.bookmarks++;
		if (b.visibility === "private") counts.bookmarksPrivate++;
		if (b.visibility === "friends") counts.bookmarksFriends++;
		if (b.visibility === "public") counts.bookmarksPublic++;
		if (isUntouchedImport(b)) counts.importedPages++;
	}
	return counts;
}

/** Totals for a user, counted directly if the user predates `userStats`. */
export async function getCounts(
	ctx: Ctx,
	userId: Id<"users">
): Promise<Counts> {
	return (await findStats(ctx, userId)) ?? (await countRows(ctx, userId));
}

/**
 * Apply a change to a user's totals. Users without a row are left alone: a
 * partial count would be wrong, and `getCounts` still counts them directly.
 */
export async function bumpCounts(
	ctx: MutationCtx,
	userId: Id<"users">,
	delta: Partial<Counts>
): Promise<void> {
	const stats = await findStats(ctx, userId);
	if (!stats) return;
	const apply = (key: keyof Counts) =>
		Math.max(0, (stats[key] ?? 0) + (delta[key] ?? 0));
	await ctx.db.patch(stats._id, {
		private: apply("private"),
		friends: apply("friends"),
		public: apply("public"),
		bookmarks: apply("bookmarks"),
		bookmarksPrivate: apply("bookmarksPrivate"),
		bookmarksFriends: apply("bookmarksFriends"),
		bookmarksPublic: apply("bookmarksPublic"),
		importedPages: apply("importedPages"),
		importedHighlights: apply("importedHighlights"),
	});
}

/** Recount a user's rows and store the result. */
export async function recount(
	ctx: MutationCtx,
	userId: Id<"users">
): Promise<void> {
	const counts = await countRows(ctx, userId);
	const stats = await findStats(ctx, userId);
	if (stats) await ctx.db.patch(stats._id, counts);
	else await ctx.db.insert("userStats", { userId, ...counts });
}

export function visibleHighlightCount(
	counts: Counts,
	isOwn: boolean,
	isFriend: boolean
): number {
	if (isOwn) return counts.private + counts.friends + counts.public;
	return counts.public + (isFriend ? counts.friends : 0);
}
