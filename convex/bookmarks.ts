import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import {
	internalMutation,
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from "./_generated/server";
import {
	DEFAULT_AUDIENCE,
	bookmarkDelta,
	intendedVisibility,
	type Visibility,
} from "./lib/audience";
import {
	countAudiences,
	startAudienceChange,
	stepAudienceChange,
} from "./lib/audienceChange";
import { getAuthenticatedUser, requireAuth } from "./lib/auth";
import { listOwnBookmarks } from "./lib/bookmarks";
import { cascadeDeleteBookmark } from "./lib/cascade";
import {
	findLeftover,
	sendsNewSaves,
	syncBookmark,
	withdrawBookmark,
} from "./lib/curiusSync";
import { loadFriendMarks } from "./lib/friendMarks";
import { newHold, release, scheduleRelease } from "./lib/holds";
import { keepBookmark } from "./lib/imports";
import { assertMaxLength, clampLimit, LIMITS, truncate } from "./lib/limits";
import { assertWithinLimit } from "./lib/ratelimit";
import { findCreated, rememberCreated } from "./lib/retries";
import { bumpCounts, isUntouchedImport } from "./lib/stats";
import {
	findTag,
	getBookmarkTags,
	getOrCreateTags,
	listTagsWithCounts,
	type SystemTag,
	withTags,
} from "./lib/tags";
import {
	bookmarkSearchContent,
	bucketEnd,
	hashPage,
	hashUrl,
	parseBucket,
	parseWebUrl,
	safeProfileUrl,
} from "./lib/url";
import { visibilityValidator } from "./lib/validators";

/** Page-supplied image URLs: dropped when they aren't plain web links. */
function safeImage(url: string | undefined): string | undefined {
	if (!url || url.length > LIMITS.url) return undefined;
	return safeProfileUrl(url) ?? undefined;
}

export const create = mutation({
	args: {
		url: v.string(),
		title: v.optional(v.string()),
		description: v.optional(v.string()),
		favicon: v.optional(v.string()),
		ogImage: v.optional(v.string()),
		ogDescription: v.optional(v.string()),
		siteName: v.optional(v.string()),
		tags: v.optional(v.array(v.string())),
		/** Who sees it. The user's default for new pages when absent. */
		visibility: v.optional(visibilityValidator),
		/**
		 * Saved in passing: keep it private for 30 seconds, then give it its
		 * audience and send it to Curius. Meanwhile the owner gets the audience
		 * to come and the time as `held`.
		 */
		hold: v.optional(v.boolean()),
		/** Send it to Curius too. Only an explicit true ever does. */
		toCurius: v.optional(v.boolean()),
		/** A UUID made by the client, reused when it repeats this request. */
		clientId: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const created = await findCreated(ctx, "bookmarks", userId, args.clientId);
		if (created) return hydrateBookmark(ctx, created._id);
		await assertWithinLimit(ctx, "bookmarkCreate", userId);

		const url = parseWebUrl(args.url);
		const urlHash = await hashUrl(url);
		const existing = await ctx.db
			.query("bookmarks")
			.withIndex("by_userId_urlHash", (q) =>
				q.eq("userId", userId).eq("urlHash", urlHash)
			)
			.first();
		if (existing) throw new ConvexError("URL already bookmarked");

		// Stored even when it is the default, which may change later.
		const visibility =
			args.visibility ??
			(await ctx.db.get(userId))?.bookmarksVisibility ??
			DEFAULT_AUDIENCE;
		assertSendable(args.toCurius, visibility);
		const asked = args.toCurius === true && (await sendsNewSaves(ctx, userId));

		const held = args.hold
			? await newHold(ctx, userId, { visibility, toCurius: asked })
			: undefined;
		const visibleNow = held ? "private" : visibility;

		const text = {
			title: truncate(args.title, LIMITS.title),
			description: truncate(args.description, LIMITS.description),
			siteName: truncate(args.siteName, LIMITS.title),
		};
		const bookmarkId = await ctx.db.insert("bookmarks", {
			userId,
			url,
			urlHash,
			...text,
			ogDescription: truncate(args.ogDescription, LIMITS.description),
			favicon: safeImage(args.favicon),
			ogImage: safeImage(args.ogImage),
			searchContent: bookmarkSearchContent({ ...text, url }),
			savedAt: Date.now(),
			visibility: visibleNow,
			held,
			audienceSetAt: Date.now(),
			toCurius: (!held && asked) || undefined,
		});
		await bumpCounts(ctx, userId, {
			bookmarks: 1,
			...bookmarkDelta(visibleNow, 1),
		});
		if (held) await scheduleRelease(ctx, bookmarkId, held);

		for (const tagId of await getOrCreateTags(ctx, userId, args.tags ?? [])) {
			await ctx.db.insert("bookmarkTags", { bookmarkId, tagId });
		}
		await syncBookmark(ctx, bookmarkId, { asked });
		await rememberCreated(ctx, "bookmarks", userId, args.clientId, bookmarkId);
		return hydrateBookmark(ctx, bookmarkId);
	},
});

export const remove = mutation({
	args: { id: v.id("bookmarks") },
	handler: async (ctx, args) => {
		const existing = await requireOwn(ctx, args.id);
		await withdrawBookmark(ctx, args.id);
		await cascadeDeleteBookmark(ctx, args.id);
		await bumpCounts(ctx, existing.userId, {
			bookmarks: -1,
			...bookmarkDelta(existing.visibility, -1),
			importedPages: isUntouchedImport(existing) ? -1 : 0,
		});
		const { userId, urlHash } = existing;
		// It may stay on Curius; `curius.removeCopy` takes this.
		const leftOnCurius = await findLeftover(ctx, userId, urlHash);
		return { success: true, leftOnCurius };
	},
});

export const list = query({
	args: {
		paginationOpts: paginationOptsValidator,
		tagId: v.optional(v.id("tags")),
		search: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return { page: [], isDone: true, continueCursor: "" };
		return listOwnBookmarks(ctx, { ...args, userId: auth.userId });
	},
});

/** Bookmarks tagged `to-read`, most recently queued first. */
export const listReadLater = query({
	args: { limit: v.optional(v.number()) },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		const tag = auth && (await findTag(ctx, auth.userId, "to-read"));
		if (!tag) return { items: [], total: 0 };

		const links = await ctx.db
			.query("bookmarkTags")
			.withIndex("by_tagId", (q) => q.eq("tagId", tag._id))
			.order("desc")
			.collect();
		const bookmarks = await Promise.all(
			links
				.slice(0, clampLimit(args.limit, 20, 500))
				.map((link) => ctx.db.get(link.bookmarkId))
		);
		const items = bookmarks.filter((b) => b !== null);
		const marks = await loadFriendMarks(
			ctx,
			auth.userId,
			items.slice(0, 100).map((b) => b.urlHash),
			{ withSaves: true }
		);
		return {
			items: await Promise.all(
				items.map(async (b) => {
					const found = marks.get(b.urlHash);
					return {
						...(await withTags(ctx, b)),
						// Missing for pages far down, which aren't looked up.
						friends: found?.people,
						passage: found?.passage ?? undefined,
					};
				})
			),
			total: links.length,
		};
	},
});

/** Most of someone's bookmarks returned for a bucket. */
const MAX_PER_BUCKET = 100;

/**
 * The user's own bookmarks in a bucket (see `parseBucket`), for the client to
 * match on `urlHash`.
 */
export const getByUrl = query({
	args: { urlHashPrefix: v.string() },
	handler: async (ctx, args) => {
		const prefix = parseBucket(args.urlHashPrefix);
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return { items: [], truncated: false };
		const found = await ctx.db
			.query("bookmarks")
			.withIndex("by_userId_urlHash", (q) =>
				q
					.eq("userId", auth.userId)
					.gte("urlHash", prefix)
					.lt("urlHash", bucketEnd(prefix))
			)
			.take(MAX_PER_BUCKET + 1);
		return {
			items: await Promise.all(
				found.slice(0, MAX_PER_BUCKET).map((b) => withTags(ctx, b))
			),
			truncated: found.length > MAX_PER_BUCKET,
		};
	},
});

/** The user's own bookmark of a page, by address, for released extensions. */
export const checkUrl = query({
	args: { url: v.string() },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return null;

		const urlHash = await hashPage(args.url);
		const existing = await ctx.db
			.query("bookmarks")
			.withIndex("by_userId_urlHash", (q) =>
				q.eq("userId", auth.userId).eq("urlHash", urlHash)
			)
			.first();
		return existing ? withTags(ctx, existing) : null;
	},
});

export const update = mutation({
	args: {
		id: v.id("bookmarks"),
		title: v.optional(v.string()),
		description: v.optional(v.string()),
		tags: v.optional(v.array(v.string())),
		visibility: v.optional(visibilityValidator),
		toCurius: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const existing = await requireOwn(ctx, args.id);
		const { userId } = existing;
		const visibility =
			args.visibility ?? intendedVisibility(existing, await ctx.db.get(userId));
		assertSendable(args.toCurius, visibility);
		const asked =
			args.toCurius === true &&
			existing.importSource !== "curius" &&
			(await sendsNewSaves(ctx, userId));
		await keepBookmark(ctx, existing);
		assertMaxLength("Title", args.title, LIMITS.title);
		assertMaxLength("Description", args.description, LIMITS.description);

		const title = args.title ?? existing.title;
		const description = args.description ?? existing.description;
		// During a hold this only changes what happens at its end. One that has
		// run out without taking effect gives way to a new choice.
		const { held } = existing;
		const staysHeld =
			held &&
			visibility !== "private" &&
			(held.until > Date.now() || !args.visibility);
		const visibleNow = staysHeld ? "private" : visibility;
		const toCurius =
			asked ||
			(args.toCurius === undefined &&
				(held ? held.toCurius : existing.toCurius)) ||
			undefined;
		await ctx.db.patch(args.id, {
			title,
			description,
			visibility: visibleNow,
			held: staysHeld ? { ...held, visibility, toCurius } : undefined,
			audienceSetAt: args.visibility ? Date.now() : existing.audienceSetAt,
			toCurius: staysHeld ? undefined : toCurius,
			searchContent: bookmarkSearchContent({
				title,
				description,
				siteName: existing.siteName,
				url: existing.url,
			}),
		});

		if (visibleNow !== existing.visibility) {
			await bumpCounts(ctx, userId, bookmarkDelta(existing.visibility, -1));
			await bumpCounts(ctx, userId, bookmarkDelta(visibleNow, 1));
		}
		if (args.tags !== undefined) {
			await syncTags(
				ctx,
				args.id,
				await getOrCreateTags(ctx, existing.userId, args.tags)
			);
		}
		await syncBookmark(ctx, args.id, { asked });
		return hydrateBookmark(ctx, args.id);
	},
});

// Internal variant for API-key-authenticated HTTP actions.
export const listByUserInternal = internalQuery({
	args: { userId: v.id("users"), paginationOpts: paginationOptsValidator },
	handler: (ctx, args) => listOwnBookmarks(ctx, args),
});

export const listTags = query({
	args: { limit: v.optional(v.number()) },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];
		return (await listTagsWithCounts(ctx, auth.userId)).slice(0, args.limit);
	},
});

// Internal variant for API-key-authenticated HTTP actions.
export const listTagsByUserInternal = internalQuery({
	args: { userId: v.id("users"), limit: v.optional(v.number()) },
	handler: async (ctx, args) =>
		(await listTagsWithCounts(ctx, args.userId)).slice(0, args.limit),
});

export const toggleFavorite = mutation({
	args: { id: v.id("bookmarks") },
	handler: async (ctx, args) => ({
		favorited: await toggleSystemTag(ctx, args.id, "favorites"),
		bookmark: await hydrateBookmark(ctx, args.id),
	}),
});

export const toggleReadLater = mutation({
	args: { id: v.id("bookmarks") },
	handler: async (ctx, args) => ({
		toRead: await toggleSystemTag(ctx, args.id, "to-read"),
		bookmark: await hydrateBookmark(ctx, args.id),
	}),
});

// ─── Changing saved pages ───────────────────────────

/**
 * How many saved pages each audience has, and how many have a copy on Curius.
 * Those copies stay there: Gloss can't remove saved pages from Curius yet.
 */
export const audienceCounts = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		const user = auth && (await ctx.db.get(auth.userId));
		return user ? countAudiences(ctx, user) : null;
	},
});

/**
 * Give every saved page whose audience is in `from` the audience `to`. Other
 * pages are left alone, as are any saved or changed one by one meanwhile.
 * Large libraries take a moment; `audienceCounts.changing` tells when it's done.
 */
export const changeAudience = mutation({
	args: { from: v.array(visibilityValidator), to: visibilityValidator },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const user = await ctx.db.get(userId);
		if (!user) throw new ConvexError("User not found");
		await startAudienceChange(ctx, user, args);
		return { success: true };
	},
});

export const continueAudienceChange = internalMutation({
	args: { userId: v.id("users"), startedAt: v.number() },
	handler: (ctx, { userId, startedAt }) =>
		stepAudienceChange(ctx, userId, startedAt),
});

/** End of a hold set by `create`. */
export const releaseHold = internalMutation({
	args: { id: v.id("bookmarks"), until: v.number() },
	handler: (ctx, { id, until }) => release(ctx, id, until),
});

// ─── Helper functions ───────────────────────────────

/** Anyone can see what is on Curius, so private bookmarks can't go there. */
function assertSendable(toCurius: boolean | undefined, visibility: Visibility) {
	if (toCurius && visibility === "private") {
		throw new ConvexError("Private bookmarks can't be saved to Curius.");
	}
}

/** Another user's bookmark reads as missing, so ids can't be probed. */
async function requireOwn(
	ctx: MutationCtx,
	id: Id<"bookmarks">
): Promise<Doc<"bookmarks">> {
	const { userId } = await requireAuth(ctx);
	const bookmark = await ctx.db.get(id);
	if (!bookmark || bookmark.userId !== userId) {
		throw new ConvexError("Bookmark not found");
	}
	return bookmark;
}

async function hydrateBookmark(
	ctx: QueryCtx | MutationCtx,
	id: Id<"bookmarks">
) {
	const bookmark = await ctx.db.get(id);
	if (!bookmark) throw new ConvexError("Bookmark not found");
	return withTags(ctx, bookmark);
}

/**
 * Replace a bookmark's own tags. System tags are left as they are: an editor
 * that hides them would otherwise un-favorite a bookmark by saving it. They
 * change through the toggles instead.
 */
async function syncTags(
	ctx: MutationCtx,
	bookmarkId: Id<"bookmarks">,
	tagIds: Id<"tags">[]
) {
	const current = await getBookmarkTags(ctx, bookmarkId);
	const wanted = new Set(tagIds);
	for (const tag of current) {
		if (wanted.delete(tag._id) || tag.isSystem) continue;
		const link = await findLink(ctx, bookmarkId, tag._id);
		if (link) await ctx.db.delete(link._id);
	}
	for (const tagId of wanted) {
		await ctx.db.insert("bookmarkTags", { bookmarkId, tagId });
	}
}

function findLink(
	ctx: MutationCtx,
	bookmarkId: Id<"bookmarks">,
	tagId: Id<"tags">
) {
	return ctx.db
		.query("bookmarkTags")
		.withIndex("by_bookmark_tag", (q) =>
			q.eq("bookmarkId", bookmarkId).eq("tagId", tagId)
		)
		.first();
}

/** Returns whether the bookmark has the tag afterwards. */
async function toggleSystemTag(
	ctx: MutationCtx,
	bookmarkId: Id<"bookmarks">,
	name: SystemTag
): Promise<boolean> {
	const bookmark = await requireOwn(ctx, bookmarkId);
	await keepBookmark(ctx, bookmark);
	const [tagId] = await getOrCreateTags(ctx, bookmark.userId, [name]);
	if (!tagId) throw new Error("Failed to create tag");
	const link = await findLink(ctx, bookmarkId, tagId);
	if (link) {
		await ctx.db.delete(link._id);
		return false;
	}
	await ctx.db.insert("bookmarkTags", { bookmarkId, tagId });
	// Something to read later isn't a recommendation yet, so it never goes to
	// Curius, not even once it has been read. `syncBookmark` sees to that.
	if (name === "to-read") {
		await syncBookmark(ctx, bookmarkId, { asked: false });
	}
	return true;
}
