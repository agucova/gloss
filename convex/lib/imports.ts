import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

import { bumpCounts, isUntouchedImport } from "./stats";

/*
 * Undoing an import removes what it brought in, except anything the user has
 * made their own since. Marking an item kept is what records that.
 */

/** A time that reads as later than the import, even within the same moment. */
const afterImport = (item: { importedAt?: number }) =>
	Math.max(Date.now(), (item.importedAt ?? 0) + 1);

export async function keepBookmark(ctx: MutationCtx, b: Doc<"bookmarks">) {
	if (!isUntouchedImport(b)) return;
	await ctx.db.patch(b._id, { updatedAt: afterImport(b) });
	await bumpCounts(ctx, b.userId, { importedPages: -1 });
}

/** Keep the user's bookmark of a page, because something on it matters. */
export async function keepPage(
	ctx: MutationCtx,
	userId: Id<"users">,
	urlHash: string
) {
	const bookmark = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.first();
	if (bookmark) await keepBookmark(ctx, bookmark);
}

export async function keepHighlight(ctx: MutationCtx, h: Doc<"highlights">) {
	if (!isUntouchedImport(h)) return;
	await ctx.db.patch(h._id, { updatedAt: afterImport(h) });
	await bumpCounts(ctx, h.userId, { importedHighlights: -1 });
	await keepPage(ctx, h.userId, h.urlHash);
}
