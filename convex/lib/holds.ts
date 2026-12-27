import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

import { internal } from "../_generated/api";
import { bookmarkDelta, type Visibility } from "./audience";
import { getTimings, sendsNewSaves, syncBookmark } from "./curiusSync";
import { bumpCounts } from "./stats";

/*
 * Pages saved in passing, such as by opening the popup, stay private for
 * 30 seconds, in case it was an accident. Until then the row is an ordinary
 * private one, so nothing that shows it to others has to know about holds, and
 * it stays private if anything goes wrong. Curius waits for the same moment.
 */

type Held = NonNullable<Doc<"bookmarks">["held"]>;

/** A hold starting now, or none if the page will be private anyway. */
export async function newHold(
	ctx: MutationCtx,
	userId: Id<"users">,
	wish: { visibility: Visibility; toCurius: boolean }
): Promise<Held | undefined> {
	if (wish.visibility === "private") return undefined;
	const { graceMs } = await getTimings(ctx, userId);
	return {
		visibility: wish.visibility,
		until: Date.now() + graceMs,
		toCurius: wish.toCurius || undefined,
	};
}

export async function scheduleRelease(
	ctx: MutationCtx,
	id: Id<"bookmarks">,
	{ until }: Held
) {
	await ctx.scheduler.runAt(until, internal.bookmarks.releaseHold, {
		id,
		until,
	});
}

/** Give a page the audience it was waiting for, unless that was called off. */
export async function release(
	ctx: MutationCtx,
	id: Id<"bookmarks">,
	until: number
) {
	const bookmark = await ctx.db.get(id);
	const held = bookmark?.held;
	if (!bookmark || held?.until !== until) return;
	// They may have turned sending off in the meantime.
	const sends =
		held.toCurius === true && (await sendsNewSaves(ctx, bookmark.userId));
	await ctx.db.patch(id, {
		visibility: held.visibility,
		held: undefined,
		toCurius: sends || undefined,
	});
	await bumpCounts(ctx, bookmark.userId, bookmarkDelta("private", -1));
	await bumpCounts(ctx, bookmark.userId, bookmarkDelta(held.visibility, 1));
	await syncBookmark(ctx, id, { asked: sends, delayMs: 0 });
}

/** Apply a change of all pages with some audience to those about to get it. */
export async function changeHeld(
	ctx: MutationCtx,
	userId: Id<"users">,
	from: Visibility[],
	to: Visibility
) {
	const { graceMs } = await getTimings(ctx, userId);
	const recent = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId", (q) =>
			q.eq("userId", userId).gt("_creationTime", Date.now() - graceMs - 60_000)
		)
		.collect();
	for (const { _id, held } of recent) {
		if (!held || !from.includes(held.visibility)) continue;
		await ctx.db.patch(_id, {
			held: to === "private" ? undefined : { ...held, visibility: to },
		});
	}
}
