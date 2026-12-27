import { v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import { internalQuery, query, type QueryCtx } from "./_generated/server";
import { pageTitle } from "./lib/audience";
import { getAuthenticatedUser } from "./lib/auth";
import { presentItem } from "./lib/curiusCopy";
import { getFriendIds, publicUser } from "./lib/friends";
import { clampLimit, LIMITS } from "./lib/limits";
import { savedTime } from "./lib/recency";
import { findTag, withTags } from "./lib/tags";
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
	bookmark?: Doc<"bookmarks"> & { tags: Doc<"tags">[] };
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

/**
 * Search what the user can see. Each audience is searched on its own, so
 * other people's private items can't crowd visible ones out of the results.
 */
async function searchImpl(
	ctx: QueryCtx,
	args: SearchArgs,
	userId: Id<"users">
): Promise<{ results: SearchResult[]; total: number }> {
	const q = args.q.trim().slice(0, LIMITS.searchQuery);
	if (!q) return { results: [], total: 0 };

	const limit = clampLimit(args.limit, 20, MAX_LIMIT);
	const offset = Math.min(
		Math.max(Math.floor(args.offset ?? 0), 0),
		MAX_OFFSET
	);
	const after = parseDate(args.after, Number.NEGATIVE_INFINITY);
	const before = parseDate(args.before, Number.POSITIVE_INFINITY);
	// Filters no index covers are applied afterwards, so read further ahead.
	const narrowed = Boolean(
		args.domain || args.url || args.after || args.before || args.tagId
	);
	const take = Math.min((offset + limit) * (narrowed ? 4 : 1), 250);

	const keeps = (url: string, time: number) =>
		(!args.domain || matchesDomain(url, args.domain)) &&
		(!args.url || url.includes(args.url)) &&
		time >= after &&
		time <= before;

	const allFriendIds = await getFriendIds(ctx, userId);
	const friendIdSet = new Set<string>(allFriendIds);
	const friendIds = allFriendIds.slice(0, MAX_FRIEND_SEARCHES);
	// Only bookmarks carry tags, so a tag filter leaves nothing else to show.
	const types = args.tagId
		? ["bookmark"]
		: (args.types ?? ["highlight", "bookmark", "comment"]);

	const users = new Map<string, User>();
	const loadUser = async (id: Id<"users">): Promise<User> => {
		const known = users.get(id);
		if (known !== undefined) return known;
		const doc = await ctx.db.get(id);
		const user = doc && publicUser(doc);
		users.set(id, user);
		return user;
	};

	const viewerOf = (ownerId: Id<"users">) => {
		if (ownerId === userId) return "owner";
		return friendIdSet.has(ownerId) ? "friend" : "stranger";
	};

	const results: SearchResult[] = [];

	if (types.includes("highlight")) {
		const lists = await Promise.all([
			ctx.db
				.query("highlights")
				.withSearchIndex("search_content", (s) =>
					s.search("searchContent", q).eq("userId", userId)
				)
				.take(take),
			...friendIds.map((id) =>
				ctx.db
					.query("highlights")
					.withSearchIndex("search_content", (s) =>
						s
							.search("searchContent", q)
							.eq("userId", id)
							.eq("visibility", "friends")
					)
					.take(Math.min(take, 20))
			),
			ctx.db
				.query("highlights")
				.withSearchIndex("search_content", (s) =>
					s.search("searchContent", q).eq("visibility", "public")
				)
				.take(take),
		]);
		const seen = new Set<string>();
		for (const h of interleave(lists)) {
			if (seen.has(h._id) || !keeps(h.url, savedTime(h))) continue;
			seen.add(h._id);
			results.push({
				entityType: "highlight",
				entityId: h._id,
				content: h.text,
				url: h.url,
				userId: h.userId,
				user: await loadUser(h.userId),
				createdAt: savedTime(h),
				title: await pageTitle(ctx, h, viewerOf(h.userId)),
				highlight: await presentItem(ctx, h, h.userId === userId),
			});
		}
	}

	if (types.includes("bookmark")) {
		const hits = await ctx.db
			.query("bookmarks")
			.withSearchIndex("search_content", (s) =>
				s.search("searchContent", q).eq("userId", userId)
			)
			.take(take);
		for (const b of hits) {
			if (!keeps(b.url, savedTime(b))) continue;
			const bookmark = await withTags(ctx, b);
			if (args.tagId && !bookmark.tags.some((t) => t._id === args.tagId)) {
				continue;
			}
			results.push({
				entityType: "bookmark",
				entityId: b._id,
				content: b.title ?? b.url,
				url: b.url,
				userId: b.userId,
				user: await loadUser(b.userId),
				createdAt: savedTime(b),
				bookmark,
			});
		}
	}

	if (types.includes("comment")) {
		const lists = await Promise.all([
			...[userId, ...friendIds].map((id) =>
				ctx.db
					.query("comments")
					.withSearchIndex("search_content", (s) =>
						s.search("searchContent", q).eq("authorId", id)
					)
					.take(Math.min(take, 20))
			),
			// Strangers' comments count too, on highlights the user can see.
			ctx.db
				.query("comments")
				.withSearchIndex("search_content", (s) => s.search("searchContent", q))
				.take(take),
		]);
		const seen = new Set<string>();
		for (const c of interleave(lists)) {
			if (seen.has(c._id) || c.deletedAt) continue;
			seen.add(c._id);
			const highlight = await ctx.db.get(c.highlightId);
			if (!highlight || !keeps(highlight.url, c._creationTime)) continue;
			const { userId: owner, visibility } = highlight;
			if (!isVisible(owner, visibility, userId, friendIdSet)) continue;
			results.push({
				entityType: "comment",
				entityId: c._id,
				content: c.content,
				highlightText: highlight.text,
				url: highlight.url,
				userId: c.authorId,
				user: await loadUser(c.authorId),
				createdAt: c._creationTime,
				comment: c,
			});
		}
	}

	// Without scores, mix the types by rank rather than list one type first.
	const ordered =
		args.sortBy === "created"
			? results.toSorted((a, b) => b.createdAt - a.createdAt)
			: interleave(
					["highlight", "bookmark", "comment"].map((type) =>
						results.filter((r) => r.entityType === type)
					)
				);
	return {
		results: ordered.slice(offset, offset + limit),
		total: ordered.length,
	};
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
	},
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return { results: [], total: 0 };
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
		if (!tag || tag.userId !== userId) return { results: [], total: 0 };
		return searchImpl(ctx, { ...rest, tagId: tag._id }, userId);
	},
});

function isVisible(
	ownerId: string,
	visibility: string,
	viewerId: string,
	friendIdSet: Set<string>
): boolean {
	if (ownerId === viewerId) return true;
	if (visibility === "public") return true;
	if (visibility === "friends" && friendIdSet.has(ownerId)) return true;
	return false;
}
