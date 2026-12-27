import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import { internalQuery, query, type QueryCtx } from "./_generated/server";
import { pageTitle, visibleLevels } from "./lib/audience";
import { getAuthenticatedUser } from "./lib/auth";
import { loadBanned } from "./lib/banned";
import { presentItem } from "./lib/curiusCopy";
import { getFriendIds, publicUser } from "./lib/friends";
import { clampLimit, LIMITS } from "./lib/limits";
import { savedTime } from "./lib/recency";
import { findTag, getBookmarkTags, withTags } from "./lib/tags";
import { extractDomain } from "./lib/url";

interface SearchArgs {
	q: string;
	limit?: number;
	offset?: number;
	types?: string[];
	tagId?: Id<"tags">;
	url?: string;
	domain?: string;
	after?: string;
	before?: string;
	sortBy?: string;
	/** Only what the user saved or wrote. */
	mine?: boolean;
}

export const capabilities = query({
	args: {},
	handler: async () => {
		return {
			semanticAvailable: false,
			modes: ["fts"],
			entityTypes: ["bookmark", "highlight", "comment"],
		};
	},
});

const MAX_LIMIT = 50;
const MAX_OFFSET = 200;
/** Friends whose items get a search of their own. */
const MAX_FRIEND_SEARCHES = 100;

type User = ReturnType<typeof publicUser> | null;

interface SearchResult {
	entityType: "highlight" | "bookmark" | "comment";
	entityId: string;
	content: string;
	/** The page a highlight is on. */
	title?: string;
	/** The passage a comment is about. */
	highlightText?: string;
	url: string | null;
	userId: Id<"users">;
	user: User;
	createdAt: number;
	highlight?: Awaited<ReturnType<typeof presentItem<Doc<"highlights">>>>;
	bookmark?: Awaited<ReturnType<typeof withTags>>;
	comment?: Doc<"comments">;
}

/**
 * Interleave ranked lists: every list's best hit, then every second-best.
 * Convex returns search hits in relevance order but not their scores.
 */
function interleave<T>(lists: T[][]): T[] {
	const longest = Math.max(0, ...lists.map((l) => l.length));
	return Array.from({ length: longest }, (_, rank) =>
		lists.flatMap((l) => l.slice(rank, rank + 1))
	).flat();
}

function parseDate(value: string | undefined, fallback: number): number {
	const time = value ? new Date(value).getTime() : Number.NaN;
	return Number.isNaN(time) ? fallback : time;
}

function matchesDomain(url: string, domain: string): boolean {
	const host = extractDomain(url);
	const wanted = domain.toLowerCase().replace(/^www\./, "");
	return host === wanted || host.endsWith(`.${wanted}`);
}

/** The words of a text, split the way Convex's search index does. */
const wordsOf = (text: string) =>
	text
		.toLowerCase()
		.split(/[^\p{L}\p{N}\p{M}]+/u)
		.filter(Boolean);

/** How many of the words a text has. The last one may be unfinished. */
function countMatches(wanted: string[], texts: (string | undefined)[]): number {
	const found = new Set(texts.flatMap((text) => wordsOf(text ?? "")));
	const last = wanted.at(-1) ?? "";
	return wanted.filter(
		(word, i) =>
			found.has(word) ||
			(i === wanted.length - 1 && [...found].some((w) => w.startsWith(last)))
	).length;
}

/** Bookmarks whose pages' highlights are looked at too. */
const MAX_PAGES_OPENED = 60;
/** Tags matching a word, and pages looked at for each. */
const MAX_TAGS = 20;
const MAX_PER_TAG = 100;

type Viewer = "owner" | "friend" | "stranger";

/**
 * What may match: everything the index finds for any of the words, the pages
 * tagged with one, and the highlights on those pages. Each audience is
 * searched on its own, so other people's private items can't crowd visible
 * ones out of the results. Nothing the user can't see is among them.
 */
async function findCandidates(
	ctx: QueryCtx,
	args: {
		q: string;
		words: string[];
		userId: Id<"users">;
		friends: Doc<"users">[];
		mine: boolean;
		take: number;
	}
) {
	const { q, words, userId, mine, take } = args;
	const friends = mine ? [] : args.friends;
	const friendIds = new Set(args.friends.map((f) => f._id));
	const banned = await loadBanned(ctx);
	const few = Math.min(take, 20);
	const viewerOf = (ownerId: Id<"users">): Viewer => {
		if (ownerId === userId) return "owner";
		return friendIds.has(ownerId) ? "friend" : "stranger";
	};
	const canSee = (h: Doc<"highlights">) =>
		h.userId === userId ||
		(!mine &&
			!banned.has(h.userId) &&
			(h.visibility === "public" ||
				(h.visibility === "friends" && friendIds.has(h.userId))));

	const ownTags = await ctx.db
		.query("tags")
		.withIndex("by_userId", (s) => s.eq("userId", userId))
		.collect();
	const matching = ownTags
		.filter((tag) => !tag.isSystem && countMatches(words, [tag.name]) > 0)
		.slice(0, MAX_TAGS);

	const [highlights, bookmarks, tagged, comments] = await Promise.all([
		Promise.all([
			ctx.db
				.query("highlights")
				.withSearchIndex("search_content", (s) =>
					s.search("searchContent", q).eq("userId", userId)
				)
				.take(take),
			...friends.map(({ _id }) =>
				ctx.db
					.query("highlights")
					.withSearchIndex("search_content", (s) =>
						s
							.search("searchContent", q)
							.eq("userId", _id)
							.eq("visibility", "friends")
					)
					.take(few)
			),
			mine
				? []
				: ctx.db
						.query("highlights")
						.withSearchIndex("search_content", (s) =>
							s.search("searchContent", q).eq("visibility", "public")
						)
						.filter((f) =>
							f.and(...[...banned].map((id) => f.neq(f.field("userId"), id)))
						)
						.take(take),
		]),
		Promise.all([
			ctx.db
				.query("bookmarks")
				.withSearchIndex("search_content", (s) =>
					s.search("searchContent", q).eq("userId", userId)
				)
				.take(take),
			...friends.flatMap((friend) =>
				visibleLevels(friend, "friend").map((level) =>
					ctx.db
						.query("bookmarks")
						.withSearchIndex("search_content", (s) =>
							s
								.search("searchContent", q)
								.eq("userId", friend._id)
								.eq("visibility", level)
						)
						.take(few)
				)
			),
		]),
		Promise.all(
			matching.map(async (tag) => {
				const links = await ctx.db
					.query("bookmarkTags")
					.withIndex("by_tagId", (s) => s.eq("tagId", tag._id))
					.order("desc")
					.take(Math.min(take, MAX_PER_TAG));
				const pages = await Promise.all(
					links.map((link) => ctx.db.get(link.bookmarkId))
				);
				return pages.filter((page) => page !== null);
			})
		),
		Promise.all([
			...[userId, ...friends.map((f) => f._id)].map((id) =>
				ctx.db
					.query("comments")
					.withSearchIndex("search_content", (s) =>
						s.search("searchContent", q).eq("authorId", id)
					)
					.take(few)
			),
			// Strangers' comments count too, on highlights the user can see.
			mine
				? []
				: ctx.db
						.query("comments")
						.withSearchIndex("search_content", (s) =>
							s.search("searchContent", q)
						)
						.filter((f) =>
							f.and(...[...banned].map((id) => f.neq(f.field("authorId"), id)))
						)
						.take(take),
		]),
	]);

	const allBookmarks = unique([...interleave(bookmarks), ...tagged.flat()]);
	const onPages = await Promise.all(
		allBookmarks.slice(0, MAX_PAGES_OPENED).map((b) =>
			ctx.db
				.query("highlights")
				.withIndex("by_userId_urlHash", (s) =>
					s.eq("userId", b.userId).eq("urlHash", b.urlHash)
				)
				.take(20)
		)
	);
	const discussed = await Promise.all(
		unique(interleave(comments))
			.filter((c) => !c.deletedAt)
			.map(async (comment) => {
				const highlight = await ctx.db.get(comment.highlightId);
				return highlight && { comment, highlight };
			})
	);
	const visibleComments = discussed
		.filter((d) => d !== null)
		.filter(({ comment, highlight }) =>
			// One's own comments stay one's own on other people's highlights.
			mine
				? comment.authorId === userId &&
					!banned.has(highlight.userId) &&
					(highlight.userId === userId ||
						highlight.visibility === "public" ||
						(highlight.visibility === "friends" &&
							friendIds.has(highlight.userId)))
				: canSee(highlight)
		);
	return {
		viewerOf,
		bookmarks: allBookmarks,
		comments: visibleComments,
		highlights: unique([
			...interleave(highlights),
			...onPages.flat(),
			...visibleComments.map((c) => c.highlight),
		]).filter(canSee),
	};
}

function unique<T extends { _id: string }>(items: T[]): T[] {
	return [...new Map(items.map((item) => [item._id, item])).values()];
}

/**
 * Search what the user can see. An item matches when it has every word, in any
 * order, across its text, page title, comments and the user's tags. If none does,
 * `complete` is false and the results are those with the most words.
 */
async function searchImpl(
	ctx: QueryCtx,
	args: SearchArgs,
	userId: Id<"users">
): Promise<{ results: SearchResult[]; total: number; complete: boolean }> {
	const q = args.q.trim().slice(0, LIMITS.searchQuery);
	const words = wordsOf(q);
	if (words.length === 0) return { results: [], total: 0, complete: true };

	const limit = clampLimit(args.limit, 20, MAX_LIMIT);
	const offset = Math.min(
		Math.max(Math.floor(args.offset ?? 0), 0),
		MAX_OFFSET
	);
	const after = parseDate(args.after, Number.NEGATIVE_INFINITY);
	const before = parseDate(args.before, Number.POSITIVE_INFINITY);
	// The index finds items with any of the words, and some filters are applied
	// afterwards, so read further ahead then.
	const narrowed = Boolean(
		words.length > 1 ||
		args.domain ||
		args.url ||
		args.after ||
		args.before ||
		args.tagId
	);
	const take = Math.min((offset + limit) * (narrowed ? 4 : 1), 200);

	const keeps = (url: string, time: number) =>
		(!args.domain || matchesDomain(url, args.domain)) &&
		(!args.url || url.includes(args.url)) &&
		time >= after &&
		time <= before;

	const friendIds = (await getFriendIds(ctx, userId)).slice(
		0,
		MAX_FRIEND_SEARCHES
	);
	const friends = (
		await Promise.all(friendIds.map((id) => ctx.db.get(id)))
	).filter((f) => f !== null);
	const found = await findCandidates(ctx, {
		q,
		words,
		userId,
		friends,
		mine: args.mine ?? false,
		take,
	});
	// Only bookmarks carry tags, so a tag filter leaves nothing else to show.
	const types = args.tagId
		? ["bookmark"]
		: (args.types ?? ["highlight", "bookmark", "comment"]);

	const users = new Map<string, Promise<User>>();
	const loadUser = (id: Id<"users">): Promise<User> => {
		const user =
			users.get(id) ?? ctx.db.get(id).then((doc) => doc && publicUser(doc));
		users.set(id, user);
		return user;
	};
	// The user's own tags for a page describe whatever is on it.
	const pageTags = new Map<string, Promise<string[]>>();
	const tagsFor = (urlHash: string): Promise<string[]> => {
		const names = pageTags.get(urlHash) ?? loadOwnTags(ctx, userId, urlHash);
		pageTags.set(urlHash, names);
		return names;
	};

	const rows: { matched: number; load: () => Promise<SearchResult> }[][] = [];

	if (types.includes("highlight")) {
		const said = new Map<string, string[]>();
		// A comment's own row shows its passage, so only without those do
		// comments count towards the highlight.
		for (const { comment, highlight } of types.includes("comment")
			? []
			: found.comments) {
			const others = said.get(highlight._id) ?? [];
			said.set(highlight._id, [...others, comment.content]);
		}
		const kept = found.highlights.filter((h) => keeps(h.url, savedTime(h)));
		rows.push(
			await Promise.all(
				kept.map(async (h) => {
					const title = await pageTitle(ctx, h, found.viewerOf(h.userId));
					return {
						matched: countMatches(words, [
							h.text,
							title,
							extractDomain(h.url),
							...(said.get(h._id) ?? []),
							...(await tagsFor(h.urlHash)),
						]),
						load: async () => ({
							entityType: "highlight" as const,
							entityId: h._id,
							content: h.text,
							url: h.url,
							userId: h.userId,
							user: await loadUser(h.userId),
							createdAt: savedTime(h),
							title,
							highlight: await presentItem(ctx, h, h.userId === userId),
						}),
					};
				})
			)
		);
	}

	if (types.includes("bookmark")) {
		const kept = found.bookmarks.filter((b) => keeps(b.url, savedTime(b)));
		const tagged = await Promise.all(
			kept.map(async (b) => ({
				b,
				bookmark: await withTags(ctx, b, { isOwner: b.userId === userId }),
			}))
		);
		rows.push(
			await Promise.all(
				tagged
					.filter(
						({ bookmark }) =>
							!args.tagId || bookmark.tags.some((t) => t._id === args.tagId)
					)
					.map(async ({ b, bookmark }) => ({
						matched: countMatches(words, [
							b.title,
							b.description,
							b.siteName,
							extractDomain(b.url),
							...bookmark.tags.filter((t) => !t.isSystem).map((t) => t.name),
							...(b.userId === userId ? [] : await tagsFor(b.urlHash)),
						]),
						load: async () => ({
							entityType: "bookmark" as const,
							entityId: b._id,
							content: b.title ?? b.url,
							url: b.url,
							userId: b.userId,
							user: await loadUser(b.userId),
							createdAt: savedTime(b),
							bookmark,
						}),
					}))
			)
		);
	}

	if (types.includes("comment")) {
		const kept = found.comments.filter(({ comment, highlight }) =>
			keeps(highlight.url, savedTime(comment))
		);
		rows.push(
			await Promise.all(
				kept.map(async ({ comment: c, highlight: h }) => ({
					matched: countMatches(words, [
						c.content,
						h.text,
						await pageTitle(ctx, h, found.viewerOf(h.userId)),
						extractDomain(h.url),
						...(await tagsFor(h.urlHash)),
					]),
					load: async () => ({
						entityType: "comment" as const,
						entityId: c._id,
						content: c.content,
						highlightText: h.text,
						url: h.url,
						userId: c.authorId,
						user: await loadUser(c.authorId),
						createdAt: savedTime(c),
						comment: { ...c, importSource: undefined, externalId: undefined },
					}),
				}))
			)
		);
	}

	const best = Math.max(0, ...rows.flat().map((row) => row.matched));
	// Without scores, mix the types by rank rather than list one type first.
	const matches = interleave(
		rows.map((list) => list.filter((row) => best > 0 && row.matched === best))
	);
	const isByDate = args.sortBy === "created";
	const loaded = await Promise.all(
		(isByDate ? matches : matches.slice(offset, offset + limit)).map((row) =>
			row.load()
		)
	);
	return {
		results: isByDate
			? loaded
					.toSorted((a, b) => b.createdAt - a.createdAt)
					.slice(offset, offset + limit)
			: loaded,
		total: matches.length,
		complete: best === words.length,
	};
}

/** The user's own tags for a page, without the built-in ones. */
async function loadOwnTags(
	ctx: QueryCtx,
	userId: Id<"users">,
	urlHash: string
): Promise<string[]> {
	const bookmark = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId_urlHash", (q) =>
			q.eq("userId", userId).eq("urlHash", urlHash)
		)
		.first();
	if (!bookmark) return [];
	const tags = await getBookmarkTags(ctx, bookmark._id);
	return tags.filter((tag) => !tag.isSystem).map((tag) => tag.name);
}

export const search = query({
	args: {
		q: v.string(),
		limit: v.optional(v.number()),
		offset: v.optional(v.number()),
		types: v.optional(v.array(v.string())),
		tagId: v.optional(v.id("tags")),
		url: v.optional(v.string()),
		domain: v.optional(v.string()),
		after: v.optional(v.string()),
		before: v.optional(v.string()),
		sortBy: v.optional(v.string()),
		mine: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return { results: [], total: 0, complete: true };
		return searchImpl(ctx, args, auth.userId);
	},
});

// Internal variant for API-key-authenticated HTTP actions.
export const searchByUserInternal = internalQuery({
	args: {
		userId: v.id("users"),
		q: v.string(),
		limit: v.optional(v.number()),
		offset: v.optional(v.number()),
		types: v.optional(v.array(v.string())),
		// From a URL, so not necessarily a well-formed id.
		tagId: v.optional(v.string()),
		tagName: v.optional(v.string()),
		url: v.optional(v.string()),
		domain: v.optional(v.string()),
		after: v.optional(v.string()),
		before: v.optional(v.string()),
		sortBy: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { userId, tagId: rawTagId, tagName, ...rest } = args;
		if (!rawTagId && !tagName) return searchImpl(ctx, rest, userId);

		const id = rawTagId ? ctx.db.normalizeId("tags", rawTagId) : null;
		const tag = rawTagId
			? id && (await ctx.db.get(id))
			: await findTag(ctx, userId, tagName ?? "");
		if (!tag || tag.userId !== userId)
			return { results: [], total: 0, complete: true };
		return searchImpl(ctx, { ...rest, tagId: tag._id }, userId);
	},
});
