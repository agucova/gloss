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
	dropJob,
	enqueue,
	findConnection,
	getControl,
	getControlFor,
	getTimings,
	isBlocked,
	isHeld,
	MAX_REJECTIONS,
	mayPublishBookmark,
	mayPublishHighlight,
	removeHighlightCopy,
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

/** Whether anything may be sent for this user right now. */
export async function maySend(
	ctx: MutationCtx,
	connection: Doc<"curiusCredentials"> | null
): Promise<boolean> {
	if (connection?.sendNewSaves !== true) return false;
	const control = await getControlFor(ctx, connection.userId);
	return (
		control.writes === "on" &&
		(connection.refusedAt ?? 0) <= control.writesChangedAt &&
		!(await isBlocked(ctx, connection))
	);
}

/** What to send, read from the item as it is now, or null to drop the job. */
async function buildPayload(ctx: MutationCtx, job: Doc<"curiusOutbox">) {
	if (job.kind === "deleteHighlight") {
		return job.curiusId
			? { kind: job.kind, curiusHighlightId: job.curiusId }
			: null;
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

/**
 * Take a user's next job, or null if none may go now. Jobs for one page go one
 * at a time and in order. A job whose lease ran out can be taken again, under
 * the same `operationId`.
 */
export const claim = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const connection = await findConnection(ctx, userId);
		if (!connection || !(await maySend(ctx, connection))) return null;
		const now = Date.now();
		const timings = await getTimings(ctx, userId);
		// Every save starts a drain, so the count can't be kept by one of them.
		const { sendBurst } = connection;
		const pauseLeft = sendBurst ? sendBurst.lastAt + timings.gapMs - now : 0;
		const sent = pauseLeft > 0 ? (sendBurst?.count ?? 0) : 0;
		if (sent >= SENDS_AT_ONCE) return null;
		const queue = await ctx.db
			.query("curiusOutbox")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.take(500);
		const busyPages = new Set<string>();
		for (const job of queue) {
			if (busyPages.has(job.urlHash)) continue;
			if (isHeld(job, now, timings)) {
				// Out of the way of `sweep`, until the user decides.
				if (job.nextAttemptAt !== NEVER) {
					await ctx.db.patch(job._id, { nextAttemptAt: NEVER });
				}
				continue;
			}
			if (Math.max(job.leaseExpiresAt ?? 0, job.nextAttemptAt) > now) {
				busyPages.add(job.urlHash);
				continue;
			}
			const payload = await buildPayload(ctx, job);
			if (!payload) {
				await dropJob(ctx, job);
				continue;
			}
			const count = sent + 1;
			await ctx.db.patch(connection._id, { sendBurst: { count, lastAt: now } });
			if (count === SENDS_AT_ONCE) {
				await ctx.scheduler.runAfter(
					timings.gapMs,
					internal.curiusWorker.drain,
					{ userId }
				);
			}
			const lease = crypto.randomUUID();
			await ctx.db.patch(job._id, {
				leaseToken: lease,
				leaseExpiresAt: now + LEASE_MS,
				nextAttemptAt: now + LEASE_MS,
				attempts: job.attempts + 1,
			});
			return { jobId: job._id, lease, operationId: job.operationId, payload };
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
	},
	handler: async (ctx, args) => {
		const job = await ctx.db.get(args.jobId);
		if (!job || job.leaseToken !== args.lease) return;
		await ctx.db.delete(job._id);
		const connection = await findConnection(ctx, job.userId);
		if (connection) {
			await ctx.db.patch(connection._id, { lastSentAt: Date.now() });
		}

		const curiusId = args.curiusId?.slice(0, MAX_ID);
		const copy = {
			curiusOrigin: args.alreadyExisted
				? ("curius" as const)
				: ("gloss" as const),
			curiusAccount: args.curiusUserId,
		};
		const h = job.highlightId && (await ctx.db.get(job.highlightId));
		if (job.kind === "saveHighlight" && curiusId) {
			if (h) {
				const sent = { ...copy, curiusHighlightId: curiusId };
				await ctx.db.patch(h._id, sent);
				// Made private while it was being sent, so take the copy back.
				if (!mayPublishHighlight(h)) {
					await removeHighlightCopy(ctx, { ...h, ...sent });
				}
			} else if (!args.alreadyExisted) {
				// Deleted while it was being sent.
				await enqueue(ctx, {
					userId: job.userId,
					urlHash: job.urlHash,
					kind: "deleteHighlight",
					curiusId,
				});
			}
		}
		if (job.kind === "deleteHighlight" && h) {
			await ctx.db.patch(h._id, {
				curiusHighlightId: undefined,
				curiusOrigin: undefined,
				curiusAccount: undefined,
			});
		}
		if (job.kind === "saveBookmark" && job.bookmarkId && curiusId) {
			if (await ctx.db.get(job.bookmarkId)) {
				await ctx.db.patch(job.bookmarkId, { ...copy, curiusLinkId: curiusId });
			}
		}
	},
});

/** Record a failed attempt. The job stays queued unless it can't succeed. */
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
		if (job.kind === "deleteHighlight" && rejections >= MAX_REJECTIONS) {
			// Most likely it is gone from Curius already.
			await ctx.db.delete(jobId);
		} else {
			await ctx.db.patch(jobId, {
				leaseToken: undefined,
				leaseExpiresAt: undefined,
				rejections,
				nextAttemptAt: now + (RETRY_MINUTES[job.attempts - 1] ?? 60) * MINUTE,
			});
		}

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
		sync: { ...describe(), waiting },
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
