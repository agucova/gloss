import type { FunctionReturnType } from "convex/server";

import { chunkLinks } from "@gloss/curius/chunk-links";
import { type CuriusApi } from "@gloss/curius/client";
import { CuriusError, type CuriusFailure } from "@gloss/curius/errors";
import { causeOf } from "@gloss/curius/health";
import { type ImportLink, toImportLink } from "@gloss/curius/library";
import { highlightSchema } from "@gloss/curius/schemas";
import { type Infer, v } from "convex/values";

import type { Id } from "./_generated/dataModel";
import type { missingItemValidator } from "./lib/validators";

import { internal } from "./_generated/api";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
} from "./_generated/server";
import { maySend, NEVER } from "./curiusOutbox";
import {
	findConnection,
	getControl,
	getTimings,
	isBlocked,
	isHeld,
} from "./lib/curiusSync";
import { CuriusBusyError, withCurius } from "./lib/curiusTransport";

/**
 * Everything Gloss does on Curius in the background: importing a library,
 * reading what friends saved, and sending saves. Each job keeps its place in
 * the database, and `sweep` picks it up again if it is interrupted.
 */

const HOUR = 60 * 60 * 1000;
const PAGES_PER_STEP = 10;
/** Stops a server that ignores `page` from being asked forever. */
const MAX_PAGES = 1000;
const FRIEND_HIGHLIGHTS = 100;

type Failure = CuriusFailure | "busy";

/** Why a call failed, or rethrow what isn't about Curius. */
function failureOf(error: unknown): Failure {
	if (!(error instanceof CuriusError)) throw error;
	return error.cause instanceof CuriusBusyError ? "busy" : error.reason;
}

/** Read from Curius as a user, and note how it went. */
async function read<T>(
	ctx: ActionCtx,
	userId: Id<"users">,
	run: (client: CuriusApi, curiusUserId: string) => Promise<T>
): Promise<{ value: T } | { failure: Failure }> {
	try {
		const result = await withCurius(ctx, userId, run);
		if (!result) return { failure: "login_required" };
		await ctx.runMutation(internal.curiusSessions.recordOutcome, {
			userId,
			cause: null,
		});
		return result;
	} catch (error) {
		const failure = failureOf(error);
		if (failure !== "busy") {
			await ctx.runMutation(internal.curiusSessions.recordOutcome, {
				userId,
				cause: causeOf(failure),
			});
		}
		return { failure };
	}
}

/** Ask Curius again whether the user is really logged out. */
export const recheck = internalAction({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		await read(ctx, userId, (client) => client.getAccount());
	},
});

// ─── Import ─────────────────────────────────────────

type Missing = Infer<typeof missingItemValidator>;
type Link = ImportLink & { externalId: string };
interface ImportJob {
	runId: string;
	phase: "saved" | "toRead" | "index";
	page: number;
	lastFirstId?: string;
}
interface ImportContext {
	ctx: ActionCtx;
	client: CuriusApi;
	userId: Id<"users">;
	curiusUserId: string;
}

/** Import the next few pages, then hand over to another step. */
export const importStep = internalAction({
	args: { userId: v.id("users"), runId: v.string() },
	handler: async (ctx, { userId, runId }) => {
		const start: ImportJob | null = await ctx.runQuery(
			internal.curiusImport.currentJob,
			{ userId, runId }
		);
		if (!start) return;
		const result = await read(ctx, userId, async (client, curiusUserId) => {
			const context = { ctx, client, userId, curiusUserId };
			let job: ImportJob | null = start;
			for (let i = 0; job && i < PAGES_PER_STEP; i++) {
				job =
					job.phase === "index"
						? await importIndex(context, job)
						: await importPage(context, job);
			}
			return { isDone: job === null };
		});
		if ("failure" in result) {
			const { failure } = result;
			await ctx.runMutation(internal.curiusImport.interrupt, {
				userId,
				runId,
				cause: failure === "busy" ? "unreachable" : causeOf(failure),
			});
		} else if (!result.value.isDone) {
			await ctx.scheduler.runAfter(0, internal.curiusWorker.importStep, {
				userId,
				runId,
			});
		}
	},
});

async function importPage(
	context: ImportContext,
	job: ImportJob
): Promise<ImportJob | null> {
	const { ctx, client, userId, curiusUserId } = context;
	const { runId, phase, page } = job;
	const isToRead = phase === "toRead";
	const result = await client.getBookmarks(
		curiusUserId,
		page,
		isToRead ? "toRead" : undefined
	);
	const firstId = result.items[0]?.link.id;
	const isRepeat = firstId !== undefined && firstId === job.lastFirstId;
	if (result.received === 0 || isRepeat || page >= MAX_PAGES) {
		return ctx.runMutation(internal.curiusImport.advance, {
			userId,
			runId,
			phase: isToRead ? "index" : "toRead",
			page: 0,
		});
	}

	let { dropped } = result;
	const missing: Missing[] = [];
	const links = result.items.map((bookmark): Link => {
		const shaped = toImportLink(bookmark, isToRead);
		dropped += shaped.dropped;
		const { url } = bookmark.link;
		for (const highlight of bookmark.highlights) {
			const parsed = highlightSchema.safeParse(highlight);
			if (!parsed.success) missing.push({ url, reason: "empty" });
			else if (parsed.data.comments.length > 0) {
				missing.push({ url, reason: "comment" });
			}
		}
		return { ...shaped.link, externalId: bookmark.link.id };
	});
	const stored = await storeLinks(context, runId, links);
	return ctx.runMutation(internal.curiusImport.advance, {
		userId,
		runId,
		phase,
		page: page + 1,
		lastFirstId: firstId,
		links: links.length,
		highlights: stored.highlights,
		dropped: dropped + stored.missing.length,
		missing: [...missing, ...stored.missing],
	});
}

/** Add links the lists left out, and finish. */
async function importIndex(
	context: ImportContext,
	{ runId }: ImportJob
): Promise<null> {
	const { ctx, client, userId, curiusUserId } = context;
	const index = await client.getSearchIndex(curiusUserId);
	// Those already imported are recognized by their address and left alone.
	await storeLinks(
		context,
		runId,
		index.items.map((entry) => ({
			externalId: entry.id,
			url: entry.url,
			title: entry.title || undefined,
			description: entry.snippet || undefined,
			favorite: false,
			toRead: false,
			highlights: [],
		}))
	);
	await ctx.runMutation(internal.curiusImport.finish, {
		userId,
		runId,
		expectedLinks: index.received,
		dropped: index.dropped,
	});
	return null;
}

async function storeLinks(
	{ ctx, userId }: ImportContext,
	runId: string,
	links: Link[]
) {
	let highlights = 0;
	const missing: Missing[] = [];
	for (const chunk of chunkLinks(links)) {
		const stored: {
			highlights: number;
			badUrls: string[];
			emptyOn: string[];
		} = await ctx.runMutation(internal.curiusImport.storeChunk, {
			userId,
			runId,
			links: chunk,
		});
		highlights += stored.highlights;
		for (const url of stored.badUrls) missing.push({ url, reason: "address" });
		for (const url of stored.emptyOn) missing.push({ url, reason: "empty" });
	}
	return { highlights, missing };
}

// ─── Friends ────────────────────────────────────────

/** Refresh the user's copy of who they follow and what those people saved. */
export const refreshFriends = internalAction({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const result = await read(ctx, userId, async (client, curiusUserId) => ({
			highlights: await client.getFriendHighlights(FRIEND_HIGHLIGHTS),
			following: await client.getFollowing(curiusUserId),
		}));
		if ("failure" in result) return;
		const { highlights, following } = result.value;
		await ctx.runMutation(internal.curius.storeFriends, {
			userId,
			items: highlights.items.map(({ highlight, user, link }) => ({
				kind: "highlight" as const,
				externalId: highlight.id,
				url: link.url,
				title: link.title ?? undefined,
				text: highlight.text,
				contextBefore: highlight.contextBefore ?? undefined,
				authorId: user.id,
				authorHandle: user.handle ?? undefined,
				authorName: user.name,
				createdAt: Date.parse(highlight.createdAt ?? "") || Date.now(),
			})),
			people: following.items.map(({ id, name, handle }) => ({
				id,
				name,
				handle,
			})),
		});
	},
});

// ─── Sending ────────────────────────────────────────

type Claimed = NonNullable<
	FunctionReturnType<typeof internal.curiusOutbox.claim>
>;

/** Perform one job. Returns the id of what it saved. */
async function perform(
	client: CuriusApi,
	ownerId: string,
	{ operationId, payload }: Claimed
): Promise<{ curiusId?: string; alreadyExisted?: boolean }> {
	if (payload.kind === "deleteHighlight") {
		await client.deleteHighlight(payload.curiusHighlightId);
		return {};
	}
	const operation = { ownerId, operationId };
	if (payload.kind === "saveBookmark") {
		const { url, title } = payload;
		const saved = await client.saveBookmark({ ...operation, url, title });
		return { curiusId: saved.linkId, alreadyExisted: saved.alreadyExisted };
	}
	const { kind: _, ...highlight } = payload;
	const saved = await client.saveHighlight({ ...operation, ...highlight });
	return { curiusId: saved.highlightId, alreadyExisted: saved.alreadyExisted };
}

/** Send a user's waiting jobs, as many as `claim` hands out. */
export const drain = internalAction({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const claim = (): Promise<Claimed | null> =>
			ctx.runMutation(internal.curiusOutbox.claim, { userId });
		const first = await claim();
		if (!first) return;

		const result = await withCurius(ctx, userId, async (client, ownerId) => {
			let job: Claimed | null = first;
			while (job) {
				const { jobId, lease } = job;
				let failure: Failure | null = null;
				try {
					const done = await perform(client, ownerId, job);
					await ctx.runMutation(internal.curiusOutbox.complete, {
						jobId,
						lease,
						curiusUserId: ownerId,
						...done,
					});
				} catch (error) {
					failure = failureOf(error);
					await ctx.runMutation(internal.curiusOutbox.fail, {
						jobId,
						lease,
						reason: failure,
					});
				}
				// A refusal is about saving only, and `fail` keeps track of it.
				if (failure !== "busy" && failure !== "not_permitted") {
					await ctx.runMutation(internal.curiusSessions.recordOutcome, {
						userId,
						cause: failure && causeOf(failure),
					});
				}
				if (failure) return;
				job = await claim();
			}
		});
		if (!result) {
			await ctx.runMutation(internal.curiusOutbox.fail, {
				jobId: first.jobId,
				lease: first.lease,
				reason: "login_required",
			});
		}
	},
});

// ─── Upkeep ─────────────────────────────────────────

/**
 * Restart whatever is due or was interrupted. Runs every few minutes, and
 * starts only a limited number of jobs each time.
 */
export const sweep = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();

		const due = await ctx.db
			.query("curiusOutbox")
			.withIndex("by_nextAttemptAt", (q) => q.lte("nextAttemptAt", now))
			.take(200);
		for (const userId of new Set(due.map((job) => job.userId))) {
			if (await maySend(ctx, await findConnection(ctx, userId))) {
				await ctx.scheduler.runAfter(0, internal.curiusWorker.drain, {
					userId,
				});
				continue;
			}
			// Step aside, so jobs that can't go don't hide those that can.
			const timings = await getTimings(ctx, userId);
			for (const job of due.filter((j) => j.userId === userId)) {
				await ctx.db.patch(job._id, {
					nextAttemptAt: isHeld(job, now, timings) ? NEVER : now + HOUR,
				});
			}
		}

		if ((await getControl(ctx)).reads === "paused") return;

		const running = await ctx.db
			.query("curiusCredentials")
			.withIndex("by_lastImportStatus", (q) =>
				q.eq("lastImportStatus", "running")
			)
			.take(100);
		for (const { userId, importJob, updatedAt } of running) {
			const { staleMs } = await getTimings(ctx, userId);
			if (importJob && now - (updatedAt ?? 0) > staleMs) {
				await ctx.scheduler.runAfter(0, internal.curiusWorker.importStep, {
					userId,
					runId: importJob.runId,
				});
			}
		}

		// Keep friends' saves fresh for people who used Gloss in the last day.
		const active = await ctx.db
			.query("curiusCredentials")
			.withIndex("by_feedSeenAt", (q) => q.gt("feedSeenAt", now - 24 * HOUR))
			.take(500);
		const stale = active
			.filter((row) => now - (row.feedRequestedAt ?? 0) > HOUR)
			.toSorted((a, b) => (a.feedRequestedAt ?? 0) - (b.feedRequestedAt ?? 0))
			.slice(0, 20);
		for (const row of stale) {
			if (await isBlocked(ctx, row)) continue;
			await ctx.db.patch(row._id, { feedRequestedAt: now });
			await ctx.scheduler.runAfter(0, internal.curiusWorker.refreshFriends, {
				userId: row.userId,
			});
		}
	},
});
