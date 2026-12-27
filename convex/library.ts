import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import { query, type QueryCtx } from "./_generated/server";
import { pageTitle } from "./lib/audience";
import { getAuthenticatedUser } from "./lib/auth";
import { presentItem } from "./lib/curiusCopy";
import { loadFriendMarks } from "./lib/friendMarks";
import { clampLimit } from "./lib/limits";
import { mergeNewestFirst, parseTimeCursor, savedTime } from "./lib/recency";
import { withTags } from "./lib/tags";

const EMPTY = { page: [], isDone: true, continueCursor: "" };
const MAX_ROWS = 50;
const MAX_PASSAGES = 10;
const MAX_ON_PAGE = 500;
/** Bookmarks and highlights looked through for one page of rows. */
const MAX_SCANNED = 1000;

type Item = Doc<"bookmarks"> | Doc<"highlights">;

interface LibraryPage {
	urlHash: string;
	url: string;
	bookmark: Doc<"bookmarks"> | null;
	highlights: Doc<"highlights">[];
	newest: Item;
}

/** Where a passage is on its page. Imported ones don't say. */
const position = (h: Doc<"highlights">) =>
	h.selector.position?.start ?? Number.MAX_SAFE_INTEGER;

const inPageOrder = (highlights: Doc<"highlights">[]) =>
	highlights.toSorted(
		(a, b) => position(a) - position(b) || savedTime(a) - savedTime(b)
	);

const isNewer = (a: Item, b: Item) =>
	savedTime(a) === savedTime(b) ? a._id > b._id : savedTime(a) > savedTime(b);

function highlightsOn(ctx: QueryCtx, userId: Id<"users">, urlHash: string) {
	return ctx.db
		.query("highlights")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.order("desc")
		.take(MAX_ON_PAGE);
}

async function loadPage(
	ctx: QueryCtx,
	userId: Id<"users">,
	urlHash: string
): Promise<LibraryPage | null> {
	const [bookmark, highlights] = await Promise.all([
		ctx.db
			.query("bookmarks")
			.withIndex("by_userId_urlHash", (q) =>
				q.eq("userId", userId).eq("urlHash", urlHash)
			)
			.first(),
		highlightsOn(ctx, userId, urlHash),
	]);
	const items = bookmark ? [bookmark, ...highlights] : highlights;
	const [first, ...rest] = items;
	if (!first) return null;
	const newest = rest.reduce<Item>((a, b) => (isNewer(b, a) ? b : a), first);
	return { urlHash, url: first.url, bookmark, highlights, newest };
}

/**
 * Pages by their newest bookmark or highlight. All of them are read in order,
 * and a page is listed where its newest one is.
 */
async function listAll(
	ctx: QueryCtx,
	userId: Id<"users">,
	limit: number,
	start: string | null
) {
	const loaded = new Map<string, Promise<LibraryPage | null>>();
	const page: LibraryPage[] = [];
	let continueCursor = start ?? "";
	let isDone = false;
	let scanned = 0;
	while (!isDone && page.length < limit && scanned < MAX_SCANNED) {
		const cursor = parseTimeCursor(continueCursor);
		const batch = await mergeNewestFirst<Item>(
			[
				ctx.db
					.query("bookmarks")
					.withIndex("by_userId_savedAt", (q) =>
						q.eq("userId", userId).lte("savedAt", cursor.before)
					)
					.order("desc"),
				ctx.db
					.query("highlights")
					.withIndex("by_userId_savedAt", (q) =>
						q.eq("userId", userId).lte("savedAt", cursor.before)
					)
					.order("desc"),
			],
			limit - page.length,
			cursor
		);
		({ isDone, continueCursor } = batch);
		scanned += batch.page.length;
		for (const item of batch.page) {
			const found =
				loaded.get(item.urlHash) ?? loadPage(ctx, userId, item.urlHash);
			loaded.set(item.urlHash, found);
			const row = await found;
			if (row?.newest._id === item._id) page.push(row);
		}
	}
	return { page, isDone, continueCursor };
}

/** Most pages with a tag that are sorted by date, given Convex's read limit. */
const MAX_SORTED = 1000;

/**
 * Pages with a tag, by when they were saved, or by when they were tagged if
 * there are too many to sort. Only bookmarks have tags.
 */
async function listTagged(
	ctx: QueryCtx,
	userId: Id<"users">,
	tagId: Id<"tags">,
	limit: number,
	start: string | null
) {
	const tagged = () =>
		ctx.db
			.query("bookmarkTags")
			.withIndex("by_tagId", (q) => q.eq("tagId", tagId))
			.order("desc");
	const load = async (links: Doc<"bookmarkTags">[]) =>
		(
			await Promise.all(links.map((link) => ctx.db.get(link.bookmarkId)))
		).filter((b) => b !== null);
	const withPassages = (found: Doc<"bookmarks">[]) =>
		Promise.all(
			found.map(async (bookmark) => ({
				urlHash: bookmark.urlHash,
				url: bookmark.url,
				bookmark,
				highlights: await highlightsOn(ctx, userId, bookmark.urlHash),
			}))
		);

	const links = await tagged().take(MAX_SORTED + 1);
	if (links.length > MAX_SORTED) {
		const result = await tagged().paginate({ numItems: limit, cursor: start });
		return { ...result, page: await withPassages(await load(result.page)) };
	}
	const bookmarks = (await load(links)).toSorted((a, b) =>
		isNewer(a, b) ? -1 : 1
	);
	const cursor = parseTimeCursor(start);
	async function* fromCursor() {
		for (const b of bookmarks) if (savedTime(b) <= cursor.before) yield b;
	}
	const result = await mergeNewestFirst([fromCursor()], limit, cursor);
	return { ...result, page: await withPassages(result.page) };
}

const presentHighlights = (ctx: QueryCtx, highlights: Doc<"highlights">[]) =>
	Promise.all(
		highlights.map(async (h) => ({
			...(await presentItem(ctx, h, true)),
			title: await pageTitle(ctx, h, "owner"),
		}))
	);

/**
 * The reader's own library: one row for each page they saved or highlighted.
 * A page of rows can come back short, with more to load.
 */
export const pages = query({
	args: {
		paginationOpts: paginationOptsValidator,
		tagId: v.optional(v.id("tags")),
		/** Also find what friends marked on each page. */
		withFriends: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return EMPTY;
		const { userId } = auth;
		const { numItems, cursor } = args.paginationOpts;
		const limit = clampLimit(numItems, 20, MAX_ROWS);

		const tag = args.tagId && (await ctx.db.get(args.tagId));
		if (args.tagId && tag?.userId !== userId) return EMPTY;
		const result = tag
			? await listTagged(ctx, userId, tag._id, limit, cursor)
			: await listAll(ctx, userId, limit, cursor);

		const hashes = result.page.map((row) => row.urlHash);
		const marks = args.withFriends
			? await loadFriendMarks(ctx, userId, hashes, { withSaves: false })
			: null;
		const page = await Promise.all(
			result.page.map(async ({ urlHash, url, bookmark, highlights }) => {
				const items = bookmark ? [bookmark, ...highlights] : highlights;
				const passages = await presentHighlights(
					ctx,
					inPageOrder(highlights).slice(0, MAX_PASSAGES)
				);
				const found = marks?.get(urlHash);
				return {
					urlHash,
					url,
					title: bookmark?.title ?? highlights.find((h) => h.title)?.title,
					favicon: bookmark?.favicon,
					savedAt: Math.max(...items.map(savedTime)),
					bookmark: bookmark && (await withTags(ctx, bookmark)),
					highlights: { items: passages, total: highlights.length },
					// Missing when it wasn't looked up, null when there is none.
					...(found && {
						friends: found.passage && {
							text: found.passage.text,
							person: found.passage.user,
							total: found.total,
						},
					}),
				};
			})
		);
		return {
			page,
			isDone: result.isDone,
			continueCursor: result.continueCursor,
		};
	},
});

/** All of the reader's own highlights on one page, in page order. */
export const pageHighlights = query({
	args: { urlHash: v.string() },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];
		const found = await highlightsOn(ctx, auth.userId, args.urlHash);
		return presentHighlights(ctx, inPageOrder(found));
	},
});
