import { v } from "convex/values";

import type { Id } from "./_generated/dataModel";

import { internal } from "./_generated/api";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "./_generated/server";
import { bookmarkDelta } from "./lib/audience";
import { cascadeDeleteBookmark, cascadeDeleteHighlight } from "./lib/cascade";
import { findConnection } from "./lib/curiusSync";
import { keepHighlight } from "./lib/imports";
import { LIMITS, truncate } from "./lib/limits";
import { importedDate } from "./lib/recency";
import { bumpCounts, type Counts, isUntouchedImport } from "./lib/stats";
import { getOrCreateTags } from "./lib/tags";
import {
	bookmarkSearchContent,
	extractDomain,
	hashUrl,
	normalizeUrl,
	safeProfileUrl,
} from "./lib/url";
import { curiusTroubleValidator, missingItemValidator } from "./lib/validators";

/**
 * The database half of importing from Curius: storing what
 * curiusWorker.importStep reads, keeping its place, and undoing it.
 */

const MINUTE = 60 * 1000;
const MAX_LABEL = 200;
const MAX_MISSING = 200;
const UNDO_BATCH = 100;
const RETRY_MINUTES = [1, 5, 15, 30, 60];

// ─── Progress ───────────────────────────────────────

/** The connection, while this run is still the current one. */
async function findRun(
	ctx: QueryCtx | MutationCtx,
	userId: Id<"users">,
	runId: string
) {
	const row = await findConnection(ctx, userId);
	return row?.importJob?.runId === runId ? row : null;
}

export const currentJob = internalQuery({
	args: { userId: v.id("users"), runId: v.string() },
	handler: async (ctx, { userId, runId }) =>
		(await findRun(ctx, userId, runId))?.importJob ?? null,
});

/** Move a run on. Returns its new place, or null if it was called off. */
export const advance = internalMutation({
	args: {
		userId: v.id("users"),
		runId: v.string(),
		phase: v.union(v.literal("saved"), v.literal("toRead"), v.literal("index")),
		page: v.number(),
		lastFirstId: v.optional(v.string()),
		links: v.optional(v.number()),
		highlights: v.optional(v.number()),
		dropped: v.optional(v.number()),
		missing: v.optional(v.array(missingItemValidator)),
	},
	handler: async (ctx, args) => {
		const { userId, runId, phase, page, lastFirstId } = args;
		const row = await findRun(ctx, userId, runId);
		if (!row) return null;
		const importJob = { runId, phase, page, lastFirstId, attempts: 0 };
		await ctx.db.patch(row._id, {
			importJob,
			linksProcessed: (row.linksProcessed ?? 0) + (args.links ?? 0),
			highlightsImported:
				(row.highlightsImported ?? 0) + (args.highlights ?? 0),
			dropped: (row.dropped ?? 0) + (args.dropped ?? 0),
			missing: [...(row.missing ?? []), ...(args.missing ?? [])]
				.slice(0, MAX_MISSING)
				.map((item) => ({ ...item, url: item.url.slice(0, 1000) })),
			updatedAt: Date.now(),
		});
		return importJob;
	},
});

export const finish = internalMutation({
	args: {
		userId: v.id("users"),
		runId: v.string(),
		expectedLinks: v.number(),
		dropped: v.number(),
	},
	handler: async (ctx, { userId, runId, expectedLinks, dropped }) => {
		const row = await findRun(ctx, userId, runId);
		if (!row) return;
		const now = Date.now();
		await ctx.db.patch(row._id, {
			importJob: undefined,
			lastImportStatus: "completed",
			lastImportFinishedAt: now,
			expectedLinks,
			dropped: (row.dropped ?? 0) + dropped,
			updatedAt: now,
		});
	},
});

/** Try an interrupted run again later, or give up on it. */
export const interrupt = internalMutation({
	args: {
		userId: v.id("users"),
		runId: v.string(),
		cause: curiusTroubleValidator.fields.cause,
	},
	handler: async (ctx, { userId, runId, cause }) => {
		const row = await findRun(ctx, userId, runId);
		if (!row?.importJob) return;
		const now = Date.now();
		const { attempts } = row.importJob;
		const delay = cause === "unreachable" ? RETRY_MINUTES[attempts] : undefined;
		if (delay === undefined) {
			await ctx.db.patch(row._id, {
				importJob: undefined,
				lastImportStatus: "failed",
				lastImportFinishedAt: now,
				lastImportError: cause,
				updatedAt: now,
			});
			return;
		}
		await ctx.db.patch(row._id, {
			importJob: { ...row.importJob, attempts: attempts + 1 },
			// Later than now, so `sweep` leaves it alone until this retry.
			updatedAt: now + delay * MINUTE,
		});
		await ctx.scheduler.runAfter(
			delay * MINUTE,
			internal.curiusWorker.importStep,
			{ userId, runId }
		);
	},
});

// ─── Storing ────────────────────────────────────────

/** Curius tags cut to fit; the two flags become Gloss's system tags. */
function importedTags(link: {
	tags?: string[];
	favorite?: boolean;
	toRead?: boolean;
}): string[] {
	const own = (link.tags ?? [])
		.map((t) => t.trim().slice(0, LIMITS.tagName))
		.filter((t) => t && t !== "favorites" && t !== "to-read")
		.slice(0, LIMITS.tagsPerBookmark - 2);
	if (link.favorite) own.push("favorites");
	if (link.toRead) own.push("to-read");
	return own;
}

/**
 * Whether a highlight coming from Curius is one the user already has from
 * Gloss: either Gloss sent it there, or they marked the same words in both.
 */
async function matchOwnHighlight(
	ctx: MutationCtx,
	from: {
		userId: Id<"users">;
		urlHash: string;
		text: string;
		externalId: string;
	}
): Promise<boolean> {
	const sent = await ctx.db
		.query("highlights")
		.withIndex("by_userId_curiusHighlightId", (q) =>
			q.eq("userId", from.userId).eq("curiusHighlightId", from.externalId)
		)
		.first();
	if (sent) return true;

	const onPage = await ctx.db
		.query("highlights")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", from.userId).eq("urlHash", from.urlHash)
		)
		.collect();
	const twin = onPage.find(
		(h) =>
			h.text === from.text &&
			!h.curiusHighlightId &&
			h.importSource !== "curius"
	);
	if (!twin) return false;
	await ctx.db.patch(twin._id, {
		curiusHighlightId: from.externalId,
		curiusOrigin: "curius",
	});
	return true;
}

/**
 * Store a batch of Curius links and highlights.
 *
 * Safe to repeat: bookmarks are matched by URL and highlights by Curius id,
 * both within the user's own rows. An existing bookmark is left alone, so
 * edits made in Gloss win. Bad URLs are skipped and long text is cut rather
 * than failing a whole library.
 */
export const storeChunk = internalMutation({
	args: {
		userId: v.id("users"),
		runId: v.string(),
		links: v.array(
			v.object({
				/** Curius's id for the link. */
				externalId: v.optional(v.string()),
				url: v.string(),
				title: v.optional(v.string()),
				description: v.optional(v.string()),
				note: v.optional(v.string()),
				tags: v.optional(v.array(v.string())),
				favorite: v.optional(v.boolean()),
				toRead: v.optional(v.boolean()),
				savedAt: v.optional(v.number()),
				highlights: v.array(
					v.object({
						externalId: v.string(),
						rawHighlight: v.string(),
						leftContext: v.string(),
						rightContext: v.string(),
						createdAt: v.optional(v.number()),
					})
				),
			})
		),
	},
	handler: async (ctx, { userId, runId, links }) => {
		const connection = await findRun(ctx, userId, runId);
		if (!connection)
			return { bookmarks: 0, highlights: 0, badUrls: [], emptyOn: [] };

		// The audience chosen for this import, else the one the user chose for
		// their highlights in general.
		const user = await ctx.db.get(userId);
		const visibility =
			connection.importVisibility ?? user?.highlightsVisibility ?? "friends";
		const now = Date.now();
		// Pages get that audience too, so that "Only me" covers everything.
		const pageVisibility =
			connection.importVisibility ?? user?.bookmarksVisibility ?? "public";
		const added = { private: 0, friends: 0, public: 0, bookmarks: 0 };
		const badUrls: string[] = [];
		const emptyOn: string[] = [];

		for (const link of links) {
			if (link.url.length > LIMITS.url || !safeProfileUrl(link.url)) {
				badUrls.push(link.url.slice(0, 1000));
				continue;
			}
			const url = normalizeUrl(link.url);
			const urlHash = await hashUrl(url);
			const curiusLinkId = truncate(link.externalId, MAX_LABEL);

			const existing = await ctx.db
				.query("bookmarks")
				.withIndex("by_userId_urlHash", (q) =>
					q.eq("userId", userId).eq("urlHash", urlHash)
				)
				.first();
			if (existing && curiusLinkId && !existing.curiusLinkId) {
				// Saved separately in both places, so there is nothing to send.
				await ctx.db.patch(existing._id, {
					curiusLinkId,
					curiusOrigin: "curius",
				});
			}
			if (!existing) {
				const text = {
					title: truncate(link.title, LIMITS.title),
					description: truncate(link.description, LIMITS.description),
				};
				const bookmarkId = await ctx.db.insert("bookmarks", {
					userId,
					url,
					urlHash,
					...text,
					note: truncate(link.note, LIMITS.description) || undefined,
					searchContent: bookmarkSearchContent({ ...text, url }),
					visibility: pageVisibility,
					savedAt: importedDate(link.savedAt, now),
					importSource: "curius",
					importedAt: now,
					curiusLinkId,
					curiusOrigin: "curius",
				});
				added.bookmarks++;
				const tagIds = await getOrCreateTags(ctx, userId, importedTags(link));
				for (const tagId of tagIds) {
					await ctx.db.insert("bookmarkTags", { bookmarkId, tagId });
				}
			}

			for (const highlight of link.highlights) {
				const text = highlight.rawHighlight.slice(0, LIMITS.highlightText);
				if (!text.trim()) {
					emptyOn.push(url);
					continue;
				}
				const externalId = highlight.externalId.slice(0, MAX_LABEL);
				const imported = await ctx.db
					.query("highlights")
					.withIndex("by_userId_importSource_externalId", (q) =>
						q
							.eq("userId", userId)
							.eq("importSource", "curius")
							.eq("externalId", externalId)
					)
					.first();
				if (imported) {
					// Rows imported before dates came across pick theirs up here.
					if (highlight.createdAt !== undefined) {
						const savedAt = importedDate(highlight.createdAt, now);
						if (savedAt !== now && savedAt !== imported.savedAt) {
							await ctx.db.patch(imported._id, { savedAt });
						}
					}
					continue;
				}
				const match = { userId, urlHash, text, externalId };
				if (await matchOwnHighlight(ctx, match)) continue;

				await ctx.db.insert("highlights", {
					userId,
					url,
					urlHash,
					// Curius stores no position, so these re-anchor by text.
					selector: {
						quote: {
							type: "TextQuoteSelector",
							exact: text,
							prefix: highlight.leftContext.slice(-LIMITS.selectorContext),
							suffix: highlight.rightContext.slice(0, LIMITS.selectorContext),
						},
					},
					text,
					title: truncate(link.title, LIMITS.title) || undefined,
					visibility,
					searchContent: `${text} ${extractDomain(url)}`,
					importSource: "curius",
					externalId,
					curiusHighlightId: externalId,
					curiusOrigin: "curius",
					importedAt: now,
					savedAt: importedDate(highlight.createdAt ?? link.savedAt, now),
					updatedAt: now,
				});
				added[visibility]++;
			}
		}

		const highlights = added[visibility];
		await bumpCounts(ctx, userId, {
			...added,
			...times(bookmarkDelta(pageVisibility, 1), added.bookmarks),
			importedPages: added.bookmarks,
			importedHighlights: highlights,
		});
		return { bookmarks: added.bookmarks, highlights, badUrls, emptyOn };
	},
});

const times = (delta: Partial<Counts>, count: number): Partial<Counts> =>
	Object.fromEntries(
		Object.entries(delta).map(([key, value]) => [key, value * count])
	);

// ─── Undoing ────────────────────────────────────────

/** One batch of `curius.undoImport`, scheduling the next until it is done. */
export const undoBatch = internalMutation({
	args: {
		userId: v.id("users"),
		table: v.union(v.literal("highlights"), v.literal("bookmarks")),
		cursor: v.union(v.string(), v.null()),
	},
	handler: async (ctx, { userId, table, cursor }) => {
		const batch = { numItems: UNDO_BATCH, cursor };
		const result =
			table === "highlights"
				? await undoHighlights(ctx, userId, batch)
				: await undoBookmarks(ctx, userId, batch);

		// Highlights go first: one that stays keeps its page too.
		if (result.isDone && table === "bookmarks") {
			const row = await findConnection(ctx, userId);
			if (row) await ctx.db.patch(row._id, { undoing: undefined });
			return;
		}
		await ctx.scheduler.runAfter(0, internal.curiusImport.undoBatch, {
			userId,
			table: result.isDone ? "bookmarks" : table,
			cursor: result.isDone ? null : result.continueCursor,
		});
	},
});

type Batch = { numItems: number; cursor: string | null };

async function undoHighlights(
	ctx: MutationCtx,
	userId: Id<"users">,
	batch: Batch
) {
	const result = await ctx.db
		.query("highlights")
		.withIndex("by_userId_importSource_externalId", (q) =>
			q.eq("userId", userId).eq("importSource", "curius")
		)
		.paginate(batch);
	const removed: Counts = { private: 0, friends: 0, public: 0, bookmarks: 0 };
	let count = 0;
	for (const h of result.page.filter(isUntouchedImport)) {
		// A comment marks its highlight as kept, but older ones didn't.
		const comments = await ctx.db
			.query("comments")
			.withIndex("by_highlightId", (q) => q.eq("highlightId", h._id))
			.collect();
		if (comments.some((c) => !c.deletedAt)) {
			await keepHighlight(ctx, h);
			continue;
		}
		await cascadeDeleteHighlight(ctx, h._id);
		removed[h.visibility]--;
		count++;
	}
	await bumpCounts(ctx, userId, { ...removed, importedHighlights: -count });
	return result;
}

async function undoBookmarks(
	ctx: MutationCtx,
	userId: Id<"users">,
	batch: Batch
) {
	const result = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_importSource", (q) =>
			q.eq("userId", userId).eq("importSource", "curius")
		)
		.paginate(batch);
	const untouched = result.page.filter(isUntouchedImport);
	for (const b of untouched) {
		await cascadeDeleteBookmark(ctx, b._id);
		await bumpCounts(ctx, userId, bookmarkDelta(b.visibility, -1));
	}
	await bumpCounts(ctx, userId, {
		bookmarks: -untouched.length,
		importedPages: -untouched.length,
	});
	return result;
}
