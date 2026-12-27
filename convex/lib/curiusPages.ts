import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/*
 * Pages that are in a user's Curius account only because of Gloss: it saved
 * them there, or a highlight it sent brought them along. Gloss may delete
 * these and no others. The page outlives a highlight on Curius, so without
 * this record nobody could tell where it came from.
 */

type Ctx = QueryCtx | MutationCtx;

/** The record of a page, if it was made with the account given. */
export async function findCausedPage(
	ctx: Ctx,
	userId: Id<"users">,
	urlHash: string,
	curiusAccount: string | undefined
): Promise<Doc<"curiusPages"> | null> {
	const page = await ctx.db
		.query("curiusPages")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.first();
	return page && page.curiusAccount === curiusAccount ? page : null;
}

export async function recordCausedPage(
	ctx: MutationCtx,
	page: Pick<Doc<"curiusPages">, "userId" | "urlHash" | "url" | "curiusAccount">
) {
	const old = await ctx.db
		.query("curiusPages")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", page.userId).eq("urlHash", page.urlHash)
		)
		.collect();
	for (const row of old) await ctx.db.delete(row._id);
	await ctx.db.insert("curiusPages", { ...page, savedAt: Date.now() });
}

/**
 * Whether the user has highlights on this page that are on Curius, or on
 * their way there. Those being deleted from it don't count.
 */
export async function hasHighlightsThere(
	ctx: Ctx,
	userId: Id<"users">,
	urlHash: string
): Promise<boolean> {
	const highlights = await ctx.db
		.query("highlights")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.collect();
	for (const h of highlights) {
		const jobs = await ctx.db
			.query("curiusOutbox")
			.withIndex("by_highlightId", (q) => q.eq("highlightId", h._id))
			.collect();
		if (jobs.some((job) => job.kind === "saveHighlight")) return true;
		if (h.curiusHighlightId && jobs.length === 0) return true;
	}
	return false;
}
