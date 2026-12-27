import { isPaused, PAUSE_TIMINGS } from "@gloss/curius/health";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

import { internal } from "../_generated/api";
import { bookmarkVisibility } from "./audience";
import { findTag } from "./tags";
import { isDevDeployment } from "./testUsers";

/**
 * Saving to Curius as well as Gloss. See docs/curius-experience.md.
 *
 * Gloss is the only source of truth. A mutation that saves or deletes
 * something queues a job here in the same transaction, and curiusWorker.drain
 * repeats it on Curius later. Nothing in Gloss waits for Curius or fails with
 * it.
 */

type Ctx = QueryCtx | MutationCtx;
type Job = Doc<"curiusOutbox">;
type Connection = Doc<"curiusCredentials">;

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
/** Answers we couldn't make sense of before a job is given up on. */
export const MAX_REJECTIONS = 5;
/** Sends in a row before a pause, counted per user across all drains. */
export const SENDS_AT_ONCE = 5;

const TIMINGS = {
	...PAUSE_TIMINGS,
	/** Time to change one's mind before a save can leave for Curius. */
	graceMs: 30 * 1000,
	/** The pause after `SENDS_AT_ONCE` sends. */
	gapMs: 5 * MINUTE,
	/** Time to confirm a login before it is forgotten. */
	pendingMs: 15 * MINUTE,
	/**
	 * Saves older than this wait for the user's say-so, since a burst of old
	 * ones would look odd on Curius. They are kept, never dropped.
	 */
	holdMs: 3 * DAY,
	/** A running import silent for this long was interrupted. */
	staleMs: 10 * MINUTE,
};
type Timings = typeof TIMINGS;

// ─── Switches ───────────────────────────────────────

/** Per-user test settings. Never read where development helpers are off. */
async function findOverrides(ctx: Ctx, userId: Id<"users">) {
	if (!isDevDeployment()) return null;
	return ctx.db
		.query("curiusFakes")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

export async function getTimings(
	ctx: Ctx,
	userId: Id<"users">
): Promise<Timings> {
	return { ...TIMINGS, ...(await findOverrides(ctx, userId))?.timings };
}

/** The deployment's switches. One nobody configured never writes to Curius. */
export async function getControl(ctx: Ctx) {
	const row = await ctx.db.query("curiusControl").first();
	return {
		/**
		 * - `unavailable`: not offered. Clients don't mention it, nothing queues.
		 * - `paused`: a temporary stop. Jobs keep queuing and wait.
		 */
		writes: row?.writes ?? ("unavailable" as const),
		writesChangedAt: row?.writesChangedAt ?? 0,
		reads: row?.reads ?? ("on" as const),
		readsChangedAt: row?.readsChangedAt ?? 0,
	};
}

/** The switches as they apply to one user. */
export async function getControlFor(ctx: Ctx, userId: Id<"users">) {
	const control = await getControl(ctx);
	const override = (await findOverrides(ctx, userId))?.savingToCurius;
	if (override === undefined) return control;
	return {
		...control,
		writes: override ? ("on" as const) : ("unavailable" as const),
	};
}

// ─── Connection ─────────────────────────────────────

/** The user's connection row, even one left over from the old integration. */
export function findConnectionRow(ctx: Ctx, userId: Id<"users">) {
	return ctx.db
		.query("curiusCredentials")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

/** The user's Curius connection, once verified and confirmed. */
export async function findConnection(
	ctx: Ctx,
	userId: Id<"users">
): Promise<Connection | null> {
	const row = await findConnectionRow(ctx, userId);
	return row?.connectedAt ? row : null;
}

/** The Gloss user a verified Curius account belongs to, if any. */
export async function findCuriusOwner(ctx: Ctx, curiusUserId: string) {
	const rows = await ctx.db
		.query("curiusCredentials")
		.withIndex("by_curiusUserId", (q) => q.eq("curiusUserId", curiusUserId))
		.collect();
	return rows.find((row) => row.connectedAt)?.userId ?? null;
}

/** Whether requests to Curius should hold off because of recent failures. */
export async function isBlocked(
	ctx: Ctx,
	{ userId, trouble }: Connection
): Promise<boolean> {
	if (!trouble || trouble.cause === "unreachable") return false;
	const now = Date.now();
	if (!isPaused(trouble, 0, now, await getTimings(ctx, userId))) return false;
	// Only logging in again helps with the first. The second might fix itself,
	// so look once a day.
	return trouble.cause === "login" || now - trouble.lastAt < DAY;
}

/** Whether this user's new saves may go to Curius: open, and they said yes. */
export async function sendsNewSaves(
	ctx: Ctx,
	userId: Id<"users">
): Promise<boolean> {
	const connection = await findConnection(ctx, userId);
	if (connection?.sendNewSaves !== true) return false;
	return (await getControlFor(ctx, userId)).writes !== "unavailable";
}

// ─── Eligibility ────────────────────────────────────

/*
 * Checked when a job is queued and again just before it is sent, since the
 * item can change while it waits.
 */

export function mayPublishHighlight(h: Doc<"highlights">): boolean {
	return (
		h.toCurius === true &&
		h.visibility !== "private" &&
		h.importSource !== "curius"
	);
}

export async function mayPublishBookmark(
	ctx: Ctx,
	b: Doc<"bookmarks">
): Promise<boolean> {
	if (b.toCurius !== true || b.importSource === "curius") return false;
	const owner = await ctx.db.get(b.userId);
	if (bookmarkVisibility(b, owner) === "private") return false;
	return !(await isReadLater(ctx, b));
}

async function isReadLater(ctx: Ctx, b: Doc<"bookmarks">): Promise<boolean> {
	const tag = await findTag(ctx, b.userId, "to-read");
	if (!tag) return false;
	const link = await ctx.db
		.query("bookmarkTags")
		.withIndex("by_bookmark_tag", (q) =>
			q.eq("bookmarkId", b._id).eq("tagId", tag._id)
		)
		.first();
	return link !== null;
}

// ─── Queue ──────────────────────────────────────────

/** Whether a save waits for the user's word. Deletions never do. */
export function isHeld(job: Job, now: number, { holdMs }: Timings): boolean {
	if (job.kind === "deleteHighlight") return false;
	return job.rejections >= MAX_REJECTIONS || now - job.queuedAt > holdMs;
}

type NewJob = Pick<
	Job,
	"userId" | "urlHash" | "kind" | "highlightId" | "bookmarkId" | "curiusId"
>;

export async function enqueue(ctx: MutationCtx, job: NewJob) {
	const now = Date.now();
	const { graceMs } = await getTimings(ctx, job.userId);
	const delay = job.kind === "deleteHighlight" ? 0 : graceMs;
	await ctx.db.insert("curiusOutbox", {
		...job,
		operationId: crypto.randomUUID(),
		attempts: 0,
		rejections: 0,
		queuedAt: now,
		nextAttemptAt: now + delay,
	});
	await ctx.scheduler.runAfter(delay, internal.curiusWorker.drain, {
		userId: job.userId,
	});
}

const highlightJobs = (ctx: MutationCtx, id: Id<"highlights">) =>
	ctx.db
		.query("curiusOutbox")
		.withIndex("by_highlightId", (q) => q.eq("highlightId", id))
		.collect();

const bookmarkJobs = (ctx: MutationCtx, id: Id<"bookmarks">) =>
	ctx.db
		.query("curiusOutbox")
		.withIndex("by_bookmarkId", (q) => q.eq("bookmarkId", id))
		.collect();

/**
 * Drop a job for good. A save that never happened also takes back the item's
 * `toCurius`, so nothing later mistakes it for a standing wish.
 */
export async function dropJob(ctx: MutationCtx, job: Job) {
	await ctx.db.delete(job._id);
	if (job.kind === "saveHighlight" && job.highlightId) {
		if (await ctx.db.get(job.highlightId)) {
			await ctx.db.patch(job.highlightId, { toCurius: undefined });
		}
	}
	if (job.kind === "saveBookmark" && job.bookmarkId) {
		if (await ctx.db.get(job.bookmarkId)) {
			await ctx.db.patch(job.bookmarkId, { toCurius: undefined });
		}
	}
}

/** Withdraw jobs, except any that may be on its way right now. */
async function withdraw(ctx: MutationCtx, jobs: Job[]) {
	for (const job of jobs) {
		if ((job.leaseExpiresAt ?? 0) <= Date.now()) await dropJob(ctx, job);
	}
}

/**
 * Bring the queue in line with a highlight after a change. Saves are queued
 * only when the user asked for it in this very change; any other change can
 * only withdraw one.
 */
export async function syncHighlight(
	ctx: MutationCtx,
	id: Id<"highlights">,
	{ asked }: { asked: boolean }
) {
	const h = await ctx.db.get(id);
	if (!h) return;
	const jobs = await highlightJobs(ctx, id);
	const saves = jobs.filter((j) => j.kind === "saveHighlight");
	if (!mayPublishHighlight(h)) return withdraw(ctx, saves);
	if (!asked || saves.length > 0 || h.curiusHighlightId) return;
	if (!(await sendsNewSaves(ctx, h.userId))) return;
	await enqueue(ctx, {
		userId: h.userId,
		urlHash: h.urlHash,
		kind: "saveHighlight",
		highlightId: id,
	});
}

/** The same for a bookmark. */
export async function syncBookmark(
	ctx: MutationCtx,
	id: Id<"bookmarks">,
	{ asked }: { asked: boolean }
) {
	const b = await ctx.db.get(id);
	if (!b) return;
	const jobs = await bookmarkJobs(ctx, id);
	if (!(await mayPublishBookmark(ctx, b))) {
		if (b.toCurius) await ctx.db.patch(id, { toCurius: undefined });
		return withdraw(ctx, jobs);
	}
	if (!asked || jobs.length > 0 || b.curiusLinkId) return;
	if (!(await sendsNewSaves(ctx, b.userId))) return;
	await enqueue(ctx, {
		userId: b.userId,
		urlHash: b.urlHash,
		kind: "saveBookmark",
		bookmarkId: id,
	});
}

export async function withdrawBookmark(ctx: MutationCtx, id: Id<"bookmarks">) {
	await withdraw(ctx, await bookmarkJobs(ctx, id));
}

/**
 * Queue removing a highlight's copy on Curius, if Gloss put it there from the
 * account connected now. Used when the highlight is deleted from Gloss, or the
 * user wants just the copy gone. Anything imported, or on Curius before, is
 * never touched. Returns whether it queued.
 */
export async function removeHighlightCopy(
	ctx: MutationCtx,
	h: Doc<"highlights">
): Promise<boolean> {
	await withdraw(ctx, await highlightJobs(ctx, h._id));
	if (h.curiusOrigin !== "gloss" || !h.curiusHighlightId) return false;
	const connection = await findConnection(ctx, h.userId);
	if (connection?.curiusUserId !== h.curiusAccount) return false;
	if (!(await sendsNewSaves(ctx, h.userId))) return false;
	await enqueue(ctx, {
		userId: h.userId,
		urlHash: h.urlHash,
		kind: "deleteHighlight",
		highlightId: h._id,
		curiusId: h.curiusHighlightId,
	});
	return true;
}

/** Forget what is waiting for a user. Returns false if some is left. */
export async function clearOutbox(
	ctx: MutationCtx,
	userId: Id<"users">,
	limit = 1000
): Promise<boolean> {
	const jobs = await ctx.db
		.query("curiusOutbox")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.take(limit);
	for (const job of jobs) await dropJob(ctx, job);
	return jobs.length < limit;
}

/** Make a user's waiting jobs due, once whatever held them up is over. */
export async function resumeOutbox(ctx: MutationCtx, userId: Id<"users">) {
	const now = Date.now();
	const { graceMs } = await getTimings(ctx, userId);
	const jobs = await ctx.db
		.query("curiusOutbox")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.take(500);
	for (const job of jobs) {
		if ((job.leaseExpiresAt ?? 0) > now) continue;
		if (now - job.queuedAt < graceMs) continue;
		await ctx.db.patch(job._id, { nextAttemptAt: now });
	}
	if (jobs.length > 0) {
		await ctx.scheduler.runAfter(0, internal.curiusWorker.drain, { userId });
	}
}

// ─── Forgetting ─────────────────────────────────────

/** Delete a user's stored sessions: all of them, or only an unconfirmed one. */
export async function deleteSessions(
	ctx: MutationCtx,
	userId: Id<"users">,
	{ onlyPending = false } = {}
) {
	const sessions = await ctx.db
		.query("curiusSessions")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();
	for (const session of sessions) {
		if (session.pending || !onlyPending) await ctx.db.delete(session._id);
	}
}

/** Drop what only makes sense for the Curius account that was connected. */
export async function forgetAccount(ctx: MutationCtx, userId: Id<"users">) {
	await clearOutbox(ctx, userId);
	const cached = await ctx.db
		.query("curiusActivityCache")
		.withIndex("by_userId_kind", (q) => q.eq("userId", userId))
		.collect();
	for (const row of cached) await ctx.db.delete(row._id);
	const links = await ctx.db
		.query("curiusPersonLinks")
		.withIndex("by_ownerId_curiusPersonId", (q) => q.eq("ownerId", userId))
		.collect();
	for (const row of links) await ctx.db.delete(row._id);
}
