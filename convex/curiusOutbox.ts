import { isPaused } from "@gloss/curius/health";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";

import { internal } from "./_generated/api";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "./_generated/server";
import { bookmarkVisibility } from "./lib/audience";
import {
	findCausedPage,
	hasHighlightsThere,
	recordCausedPage,
} from "./lib/curiusPages";
import {
	dropJob,
	enqueue,
	findConnection,
	findLeftover,
	getControl,
	getControlFor,
	getTimings,
	isBlocked,
	isHeld,
	mayPublishBookmark,
	mayPublishHighlight,
	removeHighlightCopy,
	removePage,
	REMOVALS_AT_ONCE,
	SENDS_AT_ONCE,
} from "./lib/curiusSync";

/**
 * The outbox as curiusWorker.drain works through it, and the switches that
 * stop it. What gets queued is decided in lib/curiusSync.ts.
 */

const MINUTE = 60 * 1000;
/** Longer than an attempt can take, so a job is never sent twice at once. */
const LEASE_MS = 5 * MINUTE;
const RETRY_MINUTES = [1, 5, 15, 30];
const MAX_ID = 200;
export const NEVER = Number.MAX_SAFE_INTEGER;

/** How many different people must hit a breakage to stop everyone. */
const BREAKAGE_REPORTERS = 5;
const BREAKAGE_WINDOW_MS = 60 * MINUTE;

/**
 * What may go out for this user right now. Every stop on publishing holds back
 * saves only. A removal needs no more than a way to reach Curius: until it is
 * done, something the user wants gone is public.
 */
export async function permissions(
	ctx: MutationCtx,
	connection: Doc<"curiusCredentials"> | null
): Promise<{ saves: boolean; removals: boolean }> {
	if (!connection || (await isBlocked(ctx, connection))) {
		return { saves: false, removals: false };
	}
	const { writes, writesChangedAt } = await getControlFor(
		ctx,
		connection.userId
	);
	return {
		saves:
			writes === "on" &&
			connection.sendNewSaves === true &&
			(connection.refusedAt ?? 0) <= writesChangedAt,
		removals: writes !== "unavailable",
	};
}

/** What to send, read from the item as it is now, or null to drop the job. */
async function buildPayload(ctx: MutationCtx, job: Doc<"curiusOutbox">) {
	if (job.kind === "deleteHighlight") {
		return job.curiusId
			? { kind: job.kind, curiusHighlightId: job.curiusId, url: job.url }
			: null;
	}
	if (job.kind === "deletePage") {
		const { userId, urlHash } = job;
		const account = (await findConnection(ctx, userId))?.curiusUserId;
		const page = await findCausedPage(ctx, userId, urlHash, account);
		// Something may have been sent to it since.
		if (!page || (await hasHighlightsThere(ctx, userId, urlHash))) return null;
		return { kind: job.kind, url: page.url, savedAt: page.savedAt };
	}
	if (job.kind === "saveBookmark") {
		const b = job.bookmarkId && (await ctx.db.get(job.bookmarkId));
		if (!b || b.curiusLinkId || !(await mayPublishBookmark(ctx, b))) {
			return null;
		}
		return { kind: job.kind, url: b.url, title: b.title ?? b.url };
	}
	const h = job.highlightId && (await ctx.db.get(job.highlightId));
	if (!h || h.curiusHighlightId || !mayPublishHighlight(h)) return null;
	const page = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", h.userId).eq("urlHash", h.urlHash)
		)
		.first();
	// A private bookmark's title may be the user's own words, and this is
	// about to become public.
	const owner = await ctx.db.get(h.userId);
	const isPublic = page && bookmarkVisibility(page, owner) === "public";
	return {
		kind: job.kind,
		url: h.url,
		title: h.title ?? (isPublic ? page.title : undefined) ?? h.url,
		text: h.text,
		contextBefore: h.selector.quote.prefix,
		contextAfter: h.selector.quote.suffix,
	};
}

type Burst = { count: number; lastAt: number };

/** How many went out since the last pause, or null while pausing. */
function countInBurst(
	burst: Burst | undefined,
	limit: number,
	gapMs: number,
	now: number
): number | null {
	if (!burst || burst.lastAt + gapMs <= now) return 0;
	return burst.count < limit ? burst.count : null;
}

/**
 * Take a user's next job, or null if none may go now. Removals go before
 * saves, each with a limit of its own. Jobs for one page go one at a time, and
 * saves to it wait for its removals, so nothing overtakes what it depends on. A
 * job whose lease ran out can be taken again, under the same `operationId`.
 */
export const claim = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const connection = await findConnection(ctx, userId);
		const may = await permissions(ctx, connection);
		if (!connection || !(may.saves || may.removals)) return null;
		const now = Date.now();
		const timings = await getTimings(ctx, userId);

		const take = async (
			job: Doc<"curiusOutbox">,
			field: "sendBurst" | "removalBurst",
			count: number
		) => {
			const payload = await buildPayload(ctx, job);
			if (!payload) {
				await dropJob(ctx, job);
				return null;
			}
			const [limit, gapMs] =
				field === "sendBurst"
					? [SENDS_AT_ONCE, timings.gapMs]
					: [REMOVALS_AT_ONCE, timings.removalGapMs];
			await ctx.db.patch(connection._id, { [field]: { count, lastAt: now } });
			if (count === limit) {
				await ctx.scheduler.runAfter(gapMs, internal.curiusWorker.drain, {
					userId,
				});
			}
			const lease = crypto.randomUUID();
			await ctx.db.patch(job._id, {
				leaseToken: lease,
				leaseExpiresAt: now + LEASE_MS,
				nextAttemptAt: now + LEASE_MS,
				attempts: job.attempts + 1,
			});
			return { jobId: job._id, lease, operationId: job.operationId, payload };
		};

		const inFlight = await ctx.db
			.query("curiusOutbox")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.filter((q) => q.gt(q.field("leaseExpiresAt"), now))
			.collect();
		const busyPages = new Set(inFlight.map((job) => job.urlHash));

		// Read on their own, so that no number of saves can hide them.
		const byKind = await Promise.all(
			(["deleteHighlight", "deletePage"] as const).map((kind) =>
				ctx.db
					.query("curiusOutbox")
					.withIndex("by_userId_kind", (q) =>
						q.eq("userId", userId).eq("kind", kind)
					)
					.take(500)
			)
		);
		const removals = byKind
			.flat()
			.toSorted((a, b) => a._creationTime - b._creationTime);
		const removed = countInBurst(
			connection.removalBurst,
			REMOVALS_AT_ONCE,
			timings.removalGapMs,
			now
		);
		for (const job of removals) {
			if (busyPages.has(job.urlHash)) continue;
			if (may.removals && removed !== null && job.nextAttemptAt <= now) {
				const taken = await take(job, "removalBurst", removed + 1);
				if (taken) return taken;
				continue;
			}
			busyPages.add(job.urlHash);
		}

		const sent = countInBurst(
			connection.sendBurst,
			SENDS_AT_ONCE,
			timings.gapMs,
			now
		);
		if (!may.saves || sent === null) return null;
		const queue = await ctx.db
			.query("curiusOutbox")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.filter((q) =>
				q.and(
					q.neq(q.field("kind"), "deleteHighlight"),
					q.neq(q.field("kind"), "deletePage")
				)
			)
			.take(500);
		for (const job of queue) {
			if (busyPages.has(job.urlHash)) continue;
			if (isHeld(job, now, timings)) {
				// Out of the way of `sweep`, until the user decides.
				if (job.nextAttemptAt !== NEVER) {
					await ctx.db.patch(job._id, { nextAttemptAt: NEVER });
				}
				continue;
			}
			if (job.nextAttemptAt > now) {
				busyPages.add(job.urlHash);
				continue;
			}
			const taken = await take(job, "sendBurst", sent + 1);
			if (taken) return taken;
		}
		return null;
	},
});

/** Record a job as done, with the id Curius gave the result. */
export const complete = internalMutation({
	args: {
		jobId: v.id("curiusOutbox"),
		lease: v.string(),
		/** The account it was done as. */
		curiusUserId: v.string(),
		curiusId: v.optional(v.string()),
		/** Curius already had it, so it will never be Gloss's to remove. */
		alreadyExisted: v.optional(v.boolean()),
		/** The page this put in the account, if it wasn't there. */
		createdPage: v.optional(v.string()),
		/** Curius still has the page, as the user has made it their own. */
		keptPage: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const job = await ctx.db.get(args.jobId);
		if (!job || job.leaseToken !== args.lease) return;
		await ctx.db.delete(job._id);
		const connection = await findConnection(ctx, job.userId);
		if (connection) {
			await ctx.db.patch(connection._id, { lastSentAt: Date.now() });
		}

		const { userId, urlHash } = job;
		const curiusId = args.curiusId?.slice(0, MAX_ID);
		const curiusAccount = args.curiusUserId;
		if (args.createdPage !== undefined) {
			const url = args.createdPage;
			await recordCausedPage(ctx, { userId, urlHash, url, curiusAccount });
		}
		const caused = await findCausedPage(ctx, userId, urlHash, curiusAccount);
		const isOurs =
			!args.alreadyExisted || (job.kind === "saveBookmark" && caused);
		const copy = {
			curiusOrigin: isOurs ? ("gloss" as const) : ("curius" as const),
			curiusAccount,
		};
		const h = job.highlightId && (await ctx.db.get(job.highlightId));
		if (job.kind === "saveHighlight" && curiusId) {
			if (h) {
				const sent = { ...copy, curiusHighlightId: curiusId };
				await ctx.db.patch(h._id, sent);
				// Made private while it was being sent, so take the copy back.
				if (!mayPublishHighlight(h)) {
					await removeHighlightCopy(ctx, { ...h, ...sent });
					if (args.createdPage !== undefined) await takeBackPage(ctx, job);
				}
			} else if (!args.alreadyExisted) {
				// Deleted while it was being sent.
				await enqueue(ctx, {
					userId: job.userId,
					urlHash: job.urlHash,
					kind: "deleteHighlight",
					curiusId,
					url: args.createdPage,
				});
				if (args.createdPage !== undefined) await takeBackPage(ctx, job);
			}
		}
		if (job.kind === "deleteHighlight" && h) {
			await ctx.db.patch(h._id, {
				curiusHighlightId: undefined,
				curiusOrigin: undefined,
				curiusAccount: undefined,
			});
		}
		if (job.kind === "deletePage") await finishPage(ctx, job, args.keptPage);
		if (job.kind === "saveBookmark" && job.bookmarkId && curiusId) {
			const b = await ctx.db.get(job.bookmarkId);
			if (b) {
				await ctx.db.patch(b._id, { ...copy, curiusLinkId: curiusId });
			}
			// Deleted or made private while it was being sent.
			const isWanted = b && (await mayPublishBookmark(ctx, b));
			if (!isWanted && args.createdPage !== undefined) {
				await removePage(ctx, userId, urlHash);
			}
		}
	},
});

/**
 * A highlight that shouldn't have gone out brought its page along, so take
 * that back too, unless the page was meant to be there itself.
 */
async function takeBackPage(
	ctx: MutationCtx,
	{ userId, urlHash }: Doc<"curiusOutbox">
) {
	if (await findLeftover(ctx, userId, urlHash)) {
		await removePage(ctx, userId, urlHash);
	}
}

/** The page is gone from Curius, or not ours to delete after all. */
async function finishPage(
	ctx: MutationCtx,
	{ userId, urlHash }: Doc<"curiusOutbox">,
	wasKept = false
) {
	const pages = await ctx.db
		.query("curiusPages")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.collect();
	for (const page of pages) await ctx.db.delete(page._id);
	const b = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.first();
	if (!b || b.curiusOrigin === "curius") return;
	await ctx.db.patch(
		b._id,
		wasKept
			? { curiusOrigin: "curius" }
			: {
					curiusLinkId: undefined,
					curiusOrigin: undefined,
					curiusAccount: undefined,
				}
	);
}

/** Record a failed attempt. The job stays queued for another. */
export const fail = internalMutation({
	args: {
		jobId: v.id("curiusOutbox"),
		lease: v.string(),
		reason: v.union(
			v.literal("busy"),
			v.literal("login_required"),
			v.literal("unreachable"),
			v.literal("unexpected_response"),
			v.literal("not_permitted")
		),
	},
	handler: async (ctx, { jobId, lease, reason }) => {
		const job = await ctx.db.get(jobId);
		if (!job || job.leaseToken !== lease) return;
		const now = Date.now();
		// Only an answer we couldn't read may be this job's own fault.
		const rejections =
			job.rejections + (reason === "unexpected_response" ? 1 : 0);
		// However often it failed, a removal is never given up on: until it is
		// done, something is still public. Saves stop by themselves (`isHeld`).
		await ctx.db.patch(jobId, {
			leaseToken: undefined,
			leaseExpiresAt: undefined,
			rejections,
			nextAttemptAt: now + (RETRY_MINUTES[job.attempts - 1] ?? 60) * MINUTE,
		});

		const connection = await findConnection(ctx, job.userId);
		if (!connection) return;
		if (reason === "not_permitted") {
			await ctx.db.patch(connection._id, { refusedAt: now });
		}
		if (reason === "not_permitted" || reason === "unexpected_response") {
			await noteBreakage(ctx, connection);
		}
	},
});

/**
 * Stop sending for everyone when several people hit the same wall at once,
 * which means Curius changed. Only people whose saves worked before count, and
 * each counts once.
 */
async function noteBreakage(
	ctx: MutationCtx,
	connection: Doc<"curiusCredentials">
) {
	if (!connection.lastSentAt) return;
	const now = Date.now();
	await ctx.db.patch(connection._id, { brokeAt: now });
	const recent = await ctx.db
		.query("curiusCredentials")
		.withIndex("by_brokeAt", (q) => q.gt("brokeAt", now - BREAKAGE_WINDOW_MS))
		.take(BREAKAGE_REPORTERS);
	if (recent.length < BREAKAGE_REPORTERS) return;
	if ((await getControl(ctx)).writes !== "on") return;
	console.error("[curius] several users can't save; pausing writes for all");
	await setControl(ctx, { writes: "paused" });
}

/** How things stand with Curius, for the user. */
export async function describeSync(
	ctx: QueryCtx,
	row: Doc<"curiusCredentials">
) {
	const now = Date.now();
	const control = await getControlFor(ctx, row.userId);
	const timings = await getTimings(ctx, row.userId);
	const queue = await ctx.db
		.query("curiusOutbox")
		.withIndex("by_userId", (q) => q.eq("userId", row.userId))
		.take(1000);
	// Including what is gone from Gloss, which nothing else can mention. Read
	// on its own, so that no number of saves can hide it.
	const removals = await Promise.all(
		(["deleteHighlight", "deletePage"] as const).map((kind) =>
			ctx.db
				.query("curiusOutbox")
				.withIndex("by_userId_kind", (q) =>
					q.eq("userId", row.userId).eq("kind", kind)
				)
				.take(1000)
		)
	);
	const removing = removals.flat().length;
	const heldSaves = queue.filter((job) => isHeld(job, now, timings)).length;
	const waiting = queue.length - heldSaves;
	const sends = row.sendNewSaves === true && control.writes !== "unavailable";

	const describe = () => {
		// Connections from the old integration have no login to use.
		if (!row.connectedAt) {
			return { state: "login" as const, since: row._creationTime };
		}
		if (row.trouble && isPaused(row.trouble, waiting, now, timings)) {
			return { state: row.trouble.cause, since: row.trouble.since };
		}
		// Our own pause passes by itself, just as an outage does.
		if (control.reads === "paused") {
			return { state: "unreachable" as const, since: control.readsChangedAt };
		}
		if (sends && control.writes === "paused") {
			return { state: "unreachable" as const, since: control.writesChangedAt };
		}
		if (sends && (row.refusedAt ?? 0) > control.writesChangedAt) {
			return { state: "not_permitted" as const, since: row.refusedAt ?? 0 };
		}
		return { state: "ok" as const, since: row.connectedAt };
	};
	return {
		sync: {
			...describe(),
			waiting,
			/** How many of these are removals: still public until they are done. */
			removing,
		},
		/** Saves too old to send without asking. See `curius.resolveHeld`. */
		heldSaves,
	};
}

// ─── Operator controls ──────────────────────────────

async function setControl(
	ctx: MutationCtx,
	change: {
		writes?: "unavailable" | "paused" | "on";
		reads?: "paused" | "on";
	}
) {
	const now = Date.now();
	const current = await getControl(ctx);
	const next = { ...current };
	if (change.writes && change.writes !== current.writes) {
		next.writes = change.writes;
		next.writesChangedAt = now;
	}
	if (change.reads && change.reads !== current.reads) {
		next.reads = change.reads;
		next.readsChangedAt = now;
	}
	const row = await ctx.db.query("curiusControl").first();
	if (row) await ctx.db.replace(row._id, next);
	else await ctx.db.insert("curiusControl", next);
	return next;
}

/**
 * Switch Curius access for the whole deployment, without a release.
 *
 *   bunx convex run curiusOutbox:control '{"writes":"on"}'
 *   bunx convex run curiusOutbox:control '{"writes":"paused","reads":"paused"}'
 *
 * Writes start "unavailable": the product doesn't mention them and nothing
 * queues. "paused" is the emergency stop, during which jobs keep queuing.
 */
export const control = internalMutation({
	args: {
		writes: v.optional(
			v.union(v.literal("unavailable"), v.literal("paused"), v.literal("on"))
		),
		reads: v.optional(v.union(v.literal("paused"), v.literal("on"))),
	},
	handler: (ctx, args) => setControl(ctx, args),
});

export const controlStatus = internalQuery({
	args: {},
	handler: (ctx) => getControl(ctx),
});
