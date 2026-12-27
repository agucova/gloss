import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Counts } from "./stats";

import { internal } from "../_generated/api";
import {
	bookmarkDelta,
	bookmarkVisibility,
	fallbackVisibility,
	followingCount,
	ownCounts,
	type Visibility,
} from "./audience";
import { findConnectionRow, syncBookmark } from "./curiusSync";
import { changeHeld } from "./holds";
import { bumpCounts, getCounts } from "./stats";

/*
 * Changing who sees pages already saved: on the user's request for whole
 * groups at once, or by the backfill, which only writes down what already
 * applies.
 */

const LEVELS = ["private", "friends", "public"] as const;
const BATCH = 100;
/** A change silent for this long has failed and may be started again. */
const STALE_MS = 60 * 60 * 1000;
/** Most copies counted per audience, to stay within what a query may read. */
const MAX_COUNTED = 3000;
/** Most rows of one kind looked through for traces of an old import. */
const MAX_SCANNED = 1000;

type Change = NonNullable<Doc<"users">["audienceChange"]>;

function isChanging(user: Doc<"users">): boolean {
	const { audienceChange } = user;
	return !!audienceChange && Date.now() - audienceChange.stepAt < STALE_MS;
}

/** Add up changes to a user's totals. */
function addTo(total: Partial<Counts>, delta: Partial<Counts>) {
	for (const [key, value] of Object.entries(delta)) {
		const name = key as keyof Counts;
		total[name] = (total[name] ?? 0) + value;
	}
}

/**
 * How many pages each audience has, and how many of those have a copy on
 * Curius, which stays there whatever changes here.
 */
export async function countAudiences(ctx: QueryCtx, user: Doc<"users">) {
	const counts = await getCounts(ctx, user._id);
	const own = ownCounts(counts);
	const fallback = fallbackVisibility(user);
	let isMinimum = false;

	const countCopies = async (level: Visibility | undefined) => {
		const copies = await ctx.db
			.query("bookmarks")
			.withIndex("by_userId_visibility_curiusLinkId", (q) =>
				q.eq("userId", user._id).eq("visibility", level).gt("curiusLinkId", "")
			)
			.take(MAX_COUNTED + 1);
		if (copies.length > MAX_COUNTED) isMinimum = true;
		return Math.min(copies.length, MAX_COUNTED);
	};
	const count = async (level: Visibility) => ({
		pages: own[level] + (level === fallback ? followingCount(counts) : 0),
		onCurius:
			(await countCopies(level)) +
			(level === fallback ? await countCopies(undefined) : 0),
	});
	return {
		private: await count("private"),
		friends: await count("friends"),
		public: await count("public"),
		/** Whether pages may have copies there that `onCurius` doesn't count. */
		mayHaveCopies: await mayHaveCopies(ctx, user._id),
		/** Very large libraries: `onCurius` is then "at least this many". */
		onCuriusIsMinimum: isMinimum,
		changing: isChanging(user),
	};
}

/**
 * Whether some of a user's pages may be on Curius without us knowing which.
 *
 * Imports used to leave no mark on the pages they brought, and disconnecting
 * removes the connection. So this goes by what such an import can't be told
 * apart from, and answers yes when unsure.
 */
async function mayHaveCopies(
	ctx: QueryCtx,
	userId: Id<"users">
): Promise<boolean> {
	if (await findConnectionRow(ctx, userId)) return true;
	const broughtByHighlight = await ctx.db
		.query("curiusPages")
		.withIndex("by_userId_urlHash", (q) => q.eq("userId", userId))
		.first();
	if (broughtByHighlight) return true;

	const imported = ctx.db
		.query("highlights")
		.withIndex("by_userId_importSource_externalId", (q) =>
			q.eq("userId", userId).eq("importSource", "curius")
		);
	if (await mayInclude(imported, (h) => !h.curiusHighlightId)) return true;

	for (const level of [...LEVELS, undefined]) {
		const unlinked = ctx.db
			.query("bookmarks")
			.withIndex("by_userId_visibility_curiusLinkId", (q) =>
				q
					.eq("userId", userId)
					.eq("visibility", level)
					.eq("curiusLinkId", undefined)
			);
		if (await mayInclude(unlinked, mayBeOldImport)) return true;
	}
	return false;
}

/** Pages saved since have `audienceSetAt`; old imports had no preview. */
function mayBeOldImport(b: Doc<"bookmarks">): boolean {
	if (b.importSource === "curius") return true;
	return !(b.audienceSetAt || b.favicon || b.ogImage || b.ogDescription);
}

/** Whether any row matches, or there are too many to tell. */
async function mayInclude<T>(
	rows: AsyncIterable<T>,
	matches: (row: T) => boolean
): Promise<boolean> {
	let read = 0;
	for await (const row of rows) {
		if (matches(row) || ++read === MAX_SCANNED) return true;
	}
	return false;
}

/** Start moving every page whose audience is one of `from` to `to`. */
export async function startAudienceChange(
	ctx: MutationCtx,
	user: Doc<"users">,
	{ from, to }: { from: Visibility[]; to: Visibility }
) {
	if (isChanging(user)) {
		throw new ConvexError("Your saved pages are still being changed.");
	}
	const groups = LEVELS.filter((level) => level !== to && from.includes(level));
	if (groups.length === 0) return;
	await changeHeld(ctx, user._id, groups, to);
	const now = Date.now();
	const change: Change = {
		from: groups,
		to,
		startedAt: now,
		stepAt: now,
		cursor: null,
	};
	await ctx.db.patch(user._id, { audienceChange: change });
	await stepAudienceChange(ctx, user._id, now);
}

/** Change one batch, and schedule the next until all groups are done. */
export async function stepAudienceChange(
	ctx: MutationCtx,
	userId: Id<"users">,
	startedAt: number
) {
	const user = await ctx.db.get(userId);
	const change = user?.audienceChange;
	// The account was closed, or this change was given up and begun anew.
	if (!user || !change || change.startedAt !== startedAt) return;

	const [level] = change.from;
	const result = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_visibility_savedAt", (q) =>
			// Rows without an audience are read alongside the group they fall in.
			q.eq("userId", userId).eq("visibility", change.stored ? level : undefined)
		)
		.paginate({ numItems: BATCH, cursor: change.cursor });

	const delta: Partial<Counts> = {};
	for (const b of result.page) {
		// Pages on hold were seen to when the change began.
		if (b.held || bookmarkVisibility(b, user) !== level) continue;
		// Saved, or given an audience, since the user asked. Their latest word
		// on that page counts, so leave it.
		if (Math.max(b._creationTime, b.audienceSetAt ?? 0) > startedAt + 1) {
			continue;
		}
		await ctx.db.patch(b._id, { visibility: change.to });
		addTo(delta, bookmarkDelta(b.visibility, -1));
		addTo(delta, bookmarkDelta(change.to, 1));
		// This can call off a save on its way to Curius, never start one.
		if (b.toCurius) await syncBookmark(ctx, b._id, { asked: false });
	}
	await bumpCounts(ctx, userId, delta);

	const next = nextStep(change, result.isDone ? null : result.continueCursor);
	await ctx.db.patch(userId, { audienceChange: next });
	if (next) {
		await ctx.scheduler.runAfter(0, internal.bookmarks.continueAudienceChange, {
			userId,
			startedAt,
		});
	}
}

/** Each group is read twice: rows without an audience, then those with it. */
function nextStep(change: Change, cursor: string | null): Change | undefined {
	const stepAt = Date.now();
	if (cursor !== null) return { ...change, cursor, stepAt };
	if (!change.stored) return { ...change, stored: true, cursor, stepAt };
	const from = change.from.slice(1);
	return from.length > 0
		? { ...change, from, stored: undefined, cursor, stepAt }
		: undefined;
}

/** Write down the audience of rows that lack one: the one they have now. */
export async function stampAudiences(
	ctx: MutationCtx,
	bookmarks: Doc<"bookmarks">[]
) {
	const deltas = new Map<Id<"users">, Partial<Counts>>();
	for (const b of bookmarks) {
		if (b.visibility) continue;
		const owner = await ctx.db.get(b.userId);
		const visibility = owner ? fallbackVisibility(owner) : "private";
		await ctx.db.patch(b._id, { visibility });
		const delta = deltas.get(b.userId) ?? {};
		addTo(delta, bookmarkDelta(visibility, 1));
		deltas.set(b.userId, delta);
	}
	for (const [userId, delta] of deltas) await bumpCounts(ctx, userId, delta);
}
