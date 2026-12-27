import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/*
 * Creating something at most once, however often it is asked for.
 *
 * A client that doesn't hear back can't know whether its save arrived. It
 * gives each new item a random id of its own and repeats the request with the
 * same one. The ids are kept apart from the items, so that a late repeat can't
 * bring back something deleted in the meantime. Two requests at once are safe
 * too: Convex runs the second again when the first has changed what it read.
 */

type Table = "highlights" | "comments" | "bookmarks";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Far longer than any client keeps trying. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const BATCH = 500;

/**
 * What this user already created with this id, or null if nothing yet. Only
 * their own ids are looked at, so another person's can't be found or taken.
 */
export async function findCreated<T extends Table>(
	ctx: MutationCtx,
	table: T,
	userId: Id<"users">,
	clientId: string | undefined
): Promise<Doc<T> | null> {
	if (clientId === undefined) return null;
	if (!UUID.test(clientId)) throw new ConvexError("clientId must be a UUID.");
	const row = await ctx.db
		.query("clientCreates")
		.withIndex("by_userId_table_clientId", (q) =>
			q
				.eq("userId", userId)
				.eq("table", table)
				.eq("clientId", clientId.toLowerCase())
		)
		.first();
	if (!row) return null;
	const id = ctx.db.normalizeId(table, row.itemId);
	const item = id && (await ctx.db.get(id));
	if (!item || ("deletedAt" in item && item.deletedAt)) {
		throw new ConvexError({
			kind: "Deleted",
			message: "This was saved and has been deleted since.",
		});
	}
	return item;
}

export async function rememberCreated(
	ctx: MutationCtx,
	table: Table,
	userId: Id<"users">,
	clientId: string | undefined,
	itemId: Id<Table>
): Promise<void> {
	if (clientId === undefined) return;
	await ctx.db.insert("clientCreates", {
		userId,
		table,
		clientId: clientId.toLowerCase(),
		itemId,
	});
}

/** Forget a batch of old ids. Returns whether there may be more. */
export async function forgetOldCreates(ctx: MutationCtx): Promise<boolean> {
	const old = await ctx.db
		.query("clientCreates")
		.withIndex("by_creation_time", (q) =>
			q.lt("_creationTime", Date.now() - KEEP_MS)
		)
		.take(BATCH);
	for (const row of old) await ctx.db.delete(row._id);
	return old.length === BATCH;
}
