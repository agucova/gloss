import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import type { ImportedComment } from "./lib/curiusExtras";

import { internal } from "./_generated/api";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "./_generated/server";
import {
	DEFAULT_AUDIENCE,
	bookmarkDelta,
	intendedVisibility,
	isWider,
} from "./lib/audience";
import { cascadeDeleteBookmark, cascadeDeleteHighlight } from "./lib/cascade";
import { findCausedPage } from "./lib/curiusPages";
import { findConnection } from "./lib/curiusSync";
import { keepHighlight } from "./lib/imports";
import { LIMITS, truncate } from "./lib/limits";
import { importedDate } from "./lib/recency";
import { bumpCounts, type Counts, isUntouchedImport } from "./lib/stats";
import { currentTagNames, getBookmarkTags, getOrCreateTags } from "./lib/tags";
import {
	bookmarkSearchContent,
	highlightSearchContent,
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
 * Give a page already in Gloss the Curius tags and note it hasn't had before.
 * Pages from imports that left them behind get theirs this way. Returns
 * whether tags had to be left out because `mayAddTags` is false. The note
 * always comes along: only the owner ever sees it.
 */
async function addToPage(
	ctx: MutationCtx,
	bookmark: Doc<"bookmarks">,
	link: { tags?: string[]; note?: string },
	mayAddTags: boolean
): Promise<boolean> {
	const note = truncate(link.note, LIMITS.description);
	if (note && !bookmark.note) await ctx.db.patch(bookmark._id, { note });

	const known = bookmark.importedTags ?? [];
	const current = await getBookmarkTags(ctx, bookmark._id);
	const has = new Set(current.map((tag) => tag.name));
	// Favorites and to-read are Gloss's own business once a page is here.
	const own = importedTags({ tags: link.tags });
	const names = own.filter((name) => !known.includes(name));
	const added = (await currentTagNames(ctx, bookmark.userId, names)).filter(
		(name) => !has.has(name)
	);
	if (!mayAddTags) return added.length > 0;

	const room = Math.max(0, LIMITS.tagsPerBookmark - current.length);
	for (const tagId of await getOrCreateTags(
		ctx,
		bookmark.userId,
		added.slice(0, room)
	)) {
		await ctx.db.insert("bookmarkTags", { bookmarkId: bookmark._id, tagId });
	}
	if (names.length > 0) {
		const all = [...known, ...names];
		await ctx.db.patch(bookmark._id, { importedTags: all });
	}
	return false;
}

/**
 * Add the user's own Curius comments to a highlight. Whoever sees the
 * highlight sees them, as with any comment. Nobody is notified: mentions are
 * left out. With `isAllowed` false, only say whether any would have come.
 */
async function storeComments(
	ctx: MutationCtx,
	{ _id: highlightId, userId }: Doc<"highlights">,
	comments: ImportedComment[],
	isAllowed = true
): Promise<boolean> {
	const now = Date.now();
	const find = (externalId: string) =>
		ctx.db
			.query("comments")
			.withIndex("by_authorId_externalId", (q) =>
				q.eq("authorId", userId).eq("externalId", externalId)
			)
			.first();
	for (const comment of comments) {
		const externalId = comment.externalId.slice(0, MAX_LABEL);
		// Also there if it was deleted in Gloss, which is respected.
		if (await find(externalId)) continue;
		if (!isAllowed) return true;
		const parent = comment.replyTo ? await find(comment.replyTo) : null;
		const content = comment.text.slice(0, LIMITS.comment);
		await ctx.db.insert("comments", {
			highlightId,
			authorId: userId,
			parentId:
				parent && !parent.deletedAt && parent.highlightId === highlightId
					? parent._id
					: undefined,
			content,
			searchContent: content,
			savedAt: importedDate(comment.createdAt, now),
			importSource: "curius",
			externalId,
		});
	}
	return false;
}

/**
 * The highlight the user already has from Gloss, if one coming from Curius is
 * the same: either Gloss sent it there, or they marked the same words in both.
 */
async function matchOwnHighlight(
	ctx: MutationCtx,
	from: {
		userId: Id<"users">;
		urlHash: string;
		text: string;
		externalId: string;
	}
): Promise<Doc<"highlights"> | null> {
	const sent = await ctx.db
		.query("highlights")
		.withIndex("by_userId_curiusHighlightId", (q) =>
			q.eq("userId", from.userId).eq("curiusHighlightId", from.externalId)
		)
		.first();
	if (sent) return sent;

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
	if (!twin) return null;
	await ctx.db.patch(twin._id, {
		curiusHighlightId: from.externalId,
		curiusOrigin: "curius",
	});
	return twin;
}

/**
 * Store a batch of Curius links and highlights.
 *
 * Safe to repeat: bookmarks are matched by URL and highlights by Curius id,
 * both within the user's own rows. An existing bookmark only gains tags and a
 * note it hasn't had, so edits made in Gloss win. Bad URLs are skipped and long text is cut rather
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
						comments: v.optional(
							v.array(
								v.object({
									externalId: v.string(),
									text: v.string(),
									createdAt: v.optional(v.number()),
									replyTo: v.optional(v.string()),
								})
							)
						),
					})
				),
			})
		),
	},
	handler: async (ctx, { userId, runId, links }) => {
		const connection = await findRun(ctx, userId, runId);
		if (!connection)
			return {
				bookmarks: 0,
				highlights: 0,
				badUrls: [],
				emptyOn: [],
				withheldOn: [],
			};

		// The audience chosen for this import, else the one the user chose for
		// their highlights in general.
		const user = await ctx.db.get(userId);
		const visibility =
			connection.importVisibility ?? user?.highlightsVisibility ?? "friends";
		const now = Date.now();
		// Pages get that audience too, so that "Only me" covers everything.
		const pageVisibility =
			connection.importVisibility ??
			user?.bookmarksVisibility ??
			DEFAULT_AUDIENCE;
		const added = { private: 0, friends: 0, public: 0, bookmarks: 0 };
		const badUrls: string[] = [];
		const emptyOn: string[] = [];
		const withheldOn: string[] = [];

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
			const { curiusUserId } = connection;
			const caused = await findCausedPage(ctx, userId, urlHash, curiusUserId);
			// Usually saved separately in both places, so there is nothing to send.
			const copy = curiusLinkId
				? {
						curiusLinkId,
						curiusOrigin: caused ? ("gloss" as const) : ("curius" as const),
						curiusAccount: caused ? curiusUserId : undefined,
					}
				: {};
			if (existing && !existing.curiusLinkId) {
				await ctx.db.patch(existing._id, copy);
			}
			if (existing) {
				// The user may have since chosen a wider audience for it than for
				// this import, and an import never shows more than that.
				const seenBy = intendedVisibility(existing, user);
				const mayAddTags = !isWider(seenBy, pageVisibility);
				const leftOut = await addToPage(ctx, existing, link, mayAddTags);
				if (leftOut) withheldOn.push(url);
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
					...copy,
					importedTags: importedTags({ tags: link.tags }),
				});
				added.bookmarks++;
				const tagIds = await getOrCreateTags(
					ctx,
					userId,
					await currentTagNames(ctx, userId, importedTags(link))
				);
				for (const tagId of tagIds) {
					await ctx.db.insert("bookmarkTags", { bookmarkId, tagId });
				}
			}

			for (const highlight of link.highlights) {
				const { comments = [] } = highlight;
				const text = highlight.rawHighlight.slice(0, LIMITS.highlightText);
				if (!text.trim()) {
					emptyOn.push(url);
					continue;
				}
				// Same as for the page: not onto one that more people see.
				const addComments = async (to: Doc<"highlights">) => {
					const isAllowed = !isWider(to.visibility, visibility);
					if (await storeComments(ctx, to, comments, isAllowed)) {
						withheldOn.push(url);
					}
				};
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
					await addComments(imported);
					continue;
				}
				const match = { userId, urlHash, text, externalId };
				const own = await matchOwnHighlight(ctx, match);
				if (own) {
					await addComments(own);
					continue;
				}

				const highlightId = await ctx.db.insert("highlights", {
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
					searchContent: highlightSearchContent({
						text,
						title: link.title,
						url,
					}),
					importSource: "curius",
					externalId,
					curiusHighlightId: externalId,
					curiusOrigin: "curius",
					importedAt: now,
					savedAt: importedDate(highlight.createdAt ?? link.savedAt, now),
					updatedAt: now,
				});
				const created = await ctx.db.get(highlightId);
				if (created) await storeComments(ctx, created, comments);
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
		return {
			bookmarks: added.bookmarks,
			highlights,
			badUrls,
			emptyOn,
			withheldOn,
		};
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
		table: v.union(
			v.literal("comments"),
			v.literal("highlights"),
			v.literal("bookmarks")
		),
		cursor: v.union(v.string(), v.null()),
	},
	handler: async (ctx, { userId, table, cursor }) => {
		const undo = {
			comments: undoComments,
			highlights: undoHighlights,
			bookmarks: undoBookmarks,
		}[table];
		const batch = { numItems: UNDO_BATCH, cursor };
		const result = await undo(ctx, userId, batch);

		// What stays keeps what it is on, so the order matters.
		const next = { comments: "highlights", highlights: "bookmarks" } as const;
		if (result.isDone && table === "bookmarks") {
			const row = await findConnection(ctx, userId);
			if (row) await ctx.db.patch(row._id, { undoing: undefined });
			return;
		}
		await ctx.scheduler.runAfter(0, internal.curiusImport.undoBatch, {
			userId,
			table: result.isDone && table !== "bookmarks" ? next[table] : table,
			cursor: result.isDone ? null : result.continueCursor,
		});
	},
});

type Batch = { numItems: number; cursor: string | null };

/** Whether a comment, or any answer to it, is more than an import left. */
async function isStillWanted(
	ctx: MutationCtx,
	comment: Doc<"comments">
): Promise<boolean> {
	const isUntouched = comment.importSource === "curius" && !comment.updatedAt;
	if (!isUntouched && !comment.deletedAt) return true;
	const answers = await ctx.db
		.query("comments")
		.withIndex("by_parentId", (q) => q.eq("parentId", comment._id))
		.collect();
	for (const answer of answers) {
		if (await isStillWanted(ctx, answer)) return true;
	}
	return false;
}

/** Imported comments go, unless the user edited them or someone answered. */
async function undoComments(
	ctx: MutationCtx,
	userId: Id<"users">,
	batch: Batch
) {
	const result = await ctx.db
		.query("comments")
		.withIndex("by_authorId_externalId", (q) =>
			q.eq("authorId", userId).gt("externalId", "")
		)
		.paginate(batch);
	for (const c of result.page) {
		if (!(await isStillWanted(ctx, c))) await ctx.db.delete(c._id);
	}
	return result;
}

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
