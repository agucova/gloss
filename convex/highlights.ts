import { paginationOptsValidator } from "convex/server";
import { ConvexError, type Infer, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";

import {
	internalQuery,
	mutation,
	type MutationCtx,
	query,
	type QueryCtx,
} from "./_generated/server";
import { pageTitle } from "./lib/audience";
import { getAuthenticatedUser, requireAuth } from "./lib/auth";
import { cascadeDeleteHighlight } from "./lib/cascade";
import { loadCommentsFor } from "./lib/comments";
import {
	loadSeenOnCurius,
	presentItem,
	sharedCuriusId,
} from "./lib/curiusCopy";
import {
	removeHighlightCopy,
	sendsNewSaves,
	syncHighlight,
} from "./lib/curiusSync";
import { publicUser } from "./lib/friends";
import { findInBucket, findOnPage } from "./lib/highlightLookup";
import { keepHighlight, keepPage } from "./lib/imports";
import { assertMaxLength, clampLimit, LIMITS, truncate } from "./lib/limits";
import { assertWithinLimit } from "./lib/ratelimit";
import { savedTime } from "./lib/recency";
import { findCreated, rememberCreated } from "./lib/retries";
import { bumpCounts, isUntouchedImport } from "./lib/stats";
import { extractDomain, hashUrl, parseBucket, parseWebUrl } from "./lib/url";
import { selectorValidator, visibilityValidator } from "./lib/validators";

const newestFirst = (highlights: Doc<"highlights">[]) =>
	highlights.toSorted((a, b) => savedTime(b) - savedTime(a));

/**
 * Highlights where someone is reading, by visibility and the viewer's display
 * preference.
 *
 * With `urlHashPrefix`, everything in that bucket (see `parseBucket`) as
 * `{ items, truncated }`, for the client to match on `urlHash`. Each item has
 * its `comments`, since asking for them by highlight would give the page away;
 * they are null when there are too many to send along. With `url`, as released
 * extensions send it, a plain list for that page.
 */
export const getByUrl = query({
	args: {
		url: v.optional(v.string()),
		urlHashPrefix: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const viewerId = (await getAuthenticatedUser(ctx))?.userId;
		if (args.url !== undefined && args.urlHashPrefix === undefined) {
			const onPage = await findOnPage(ctx, viewerId, args.url);
			return hydrateHighlights(ctx, newestFirst(onPage), viewerId);
		}
		const { found, truncated } = await findInBucket(
			ctx,
			viewerId,
			parseBucket(args.urlHashPrefix)
		);
		const comments = await loadCommentsFor(
			ctx,
			found.map((h) => h._id)
		);
		const items = await hydrateHighlights(ctx, newestFirst(found), viewerId);
		return {
			items: items.map((h) => ({
				...h,
				comments: comments.get(h._id) ?? null,
			})),
			truncated,
		};
	},
});

function assertSelector(selector: Infer<typeof selectorValidator>): void {
	assertMaxLength("Highlight", selector.quote.exact, LIMITS.highlightText);
	for (const context of [selector.quote.prefix, selector.quote.suffix]) {
		assertMaxLength("Highlight context", context, LIMITS.selectorContext);
	}
	for (const path of [
		selector.range?.startContainer,
		selector.range?.endContainer,
	]) {
		assertMaxLength("Highlight position", path, LIMITS.selectorPath);
	}
}

/**
 * Create a new highlight.
 */
export const create = mutation({
	args: {
		url: v.string(),
		selector: selectorValidator,
		text: v.string(),
		/** The page's title. Cut if long. */
		title: v.optional(v.string()),
		visibility: v.optional(visibilityValidator),
		/** Send it to Curius too. Only an explicit true ever does. */
		toCurius: v.optional(v.boolean()),
		/** A UUID made by the client, reused when it repeats this request. */
		clientId: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);

		const created = await findCreated(ctx, "highlights", userId, args.clientId);
		if (created) return loadHydrated(ctx, created._id);
		await assertWithinLimit(ctx, "highlightCreate", userId);

		if (!args.text.trim()) throw new ConvexError("Highlight is empty.");
		assertMaxLength("Highlight", args.text, LIMITS.highlightText);
		assertSelector(args.selector);
		const url = parseWebUrl(args.url);

		// The caller may name an audience explicitly, but when it doesn't the
		// highlight has to land on the user's own `highlightsVisibility`
		// setting — that field is what the settings page tells them their
		// highlights are set to. The extension's CREATE_HIGHLIGHT path sends no
		// visibility at all, so this is the branch that decides the audience
		// for essentially every highlight made while browsing.
		const user = await ctx.db.get(userId);
		const visibility =
			args.visibility ?? user?.highlightsVisibility ?? "friends";
		assertSendable(args.toCurius, visibility);
		const toCurius =
			args.toCurius === true && (await sendsNewSaves(ctx, userId));

		const urlHash = await hashUrl(url);
		const id = await ctx.db.insert("highlights", {
			userId,
			url,
			urlHash,
			selector: args.selector,
			text: args.text,
			title: truncate(args.title?.trim(), LIMITS.title) || undefined,
			visibility,
			searchContent: `${args.text} ${extractDomain(url)}`,
			savedAt: Date.now(),
			toCurius: toCurius || undefined,
		});
		await bumpCounts(ctx, userId, { [visibility]: 1 });
		await keepPage(ctx, userId, urlHash);
		await syncHighlight(ctx, id, { asked: toCurius });
		await rememberCreated(ctx, "highlights", userId, args.clientId, id);
		return loadHydrated(ctx, id);
	},
});

/**
 * List public highlights for the landing gallery. No auth required.
 * Returns the most recent `limit` highlights with visibility === "public",
 * hydrated with author name + image, enriched with the page domain.
 */
export const listPublic = query({
	args: { limit: v.optional(v.number()) },
	handler: async (ctx, args) => {
		const rows = await ctx.db
			.query("highlights")
			.withIndex("by_visibility_savedAt", (q) => q.eq("visibility", "public"))
			.order("desc")
			.take(clampLimit(args.limit, 12, 50));
		const hydrated = await hydrateHighlights(ctx, rows);
		return Promise.all(
			hydrated.map(async (h, i) => {
				const row = rows[i];
				return {
					...h,
					title: row && (await pageTitle(ctx, row, "stranger")),
					domain: extractDomain(h.url),
				};
			})
		);
	},
});

/**
 * List own highlights (paginated).
 */
export const listMine = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return { page: [], isDone: true, continueCursor: "" };

		const result = await ctx.db
			.query("highlights")
			.withIndex("by_userId_savedAt", (q) => q.eq("userId", auth.userId))
			.order("desc")
			.paginate(args.paginationOpts);
		return {
			...result,
			page: await Promise.all(
				result.page.map(async (h) => ({
					...(await presentItem(ctx, h, true)),
					title: await pageTitle(ctx, h, "owner"),
				}))
			),
		};
	},
});

// Internal variant for API-key-authenticated HTTP actions. Caller must have
// already validated the bearer token and resolved the userId.
export const listByUserInternal = internalQuery({
	args: { userId: v.id("users"), paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const result = await ctx.db
			.query("highlights")
			.withIndex("by_userId_savedAt", (q) => q.eq("userId", args.userId))
			.order("desc")
			.paginate(args.paginationOpts);
		return {
			...result,
			page: await Promise.all(
				result.page.map(async (h) => ({
					...h,
					title: await pageTitle(ctx, h, "owner"),
				}))
			),
		};
	},
});

/**
 * Update own highlight. Narrowing the audience stops a copy that hasn't left
 * for Curius yet; one already there stays until `curius.removeCopy`.
 */
export const update = mutation({
	args: {
		id: v.id("highlights"),
		visibility: v.optional(visibilityValidator),
		toCurius: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const existing = await requireOwn(ctx, args.id);
		const visibility = args.visibility ?? existing.visibility;
		assertSendable(args.toCurius, visibility);
		await keepHighlight(ctx, existing);
		const asked =
			args.toCurius === true &&
			existing.importSource !== "curius" &&
			(await sendsNewSaves(ctx, existing.userId));
		if (asked) await ctx.db.patch(args.id, { toCurius: true });
		else if (args.toCurius !== undefined || visibility === "private") {
			await ctx.db.patch(args.id, { toCurius: undefined });
		}
		if (args.visibility && args.visibility !== existing.visibility) {
			await ctx.db.patch(args.id, {
				visibility: args.visibility,
				updatedAt: Date.now(),
			});
			await bumpCounts(ctx, existing.userId, {
				[existing.visibility]: -1,
				[args.visibility]: 1,
			});
		}
		await syncHighlight(ctx, args.id, { asked });
		return loadHydrated(ctx, args.id);
	},
});

/**
 * Delete own highlight (cascades to comments + mentions).
 */
export const remove = mutation({
	args: { id: v.id("highlights") },
	handler: async (ctx, args) => {
		const existing = await requireOwn(ctx, args.id);
		await removeHighlightCopy(ctx, existing);
		await cascadeDeleteHighlight(ctx, args.id);
		await bumpCounts(ctx, existing.userId, {
			[existing.visibility]: -1,
			importedHighlights: isUntouchedImport(existing) ? -1 : 0,
		});
		return { success: true };
	},
});

/** Anyone can see what is on Curius, so a private highlight can't go there. */
function assertSendable(
	toCurius: boolean | undefined,
	visibility: Doc<"highlights">["visibility"]
) {
	if (toCurius && visibility === "private") {
		throw new ConvexError("A private highlight can't be saved to Curius.");
	}
}

/** Another user's highlight reads as missing, so ids can't be probed. */
async function requireOwn(ctx: MutationCtx, id: Id<"highlights">) {
	const { userId } = await requireAuth(ctx);
	const highlight = await ctx.db.get(id);
	if (!highlight || highlight.userId !== userId) {
		throw new ConvexError("Highlight not found");
	}
	return highlight;
}

async function loadHydrated(ctx: MutationCtx, id: Id<"highlights">) {
	const doc = await ctx.db.get(id);
	const [hydrated] = doc ? await hydrateHighlights(ctx, [doc], doc.userId) : [];
	if (!hydrated) throw new Error("Failed to load highlight");
	return hydrated;
}

async function hydrateHighlights(
	ctx: QueryCtx | MutationCtx,
	highlights: Doc<"highlights">[],
	viewerId?: Id<"users">
) {
	const userIds = [...new Set(highlights.map((h) => h.userId))];
	const users = await Promise.all(userIds.map((id) => ctx.db.get(id)));
	const byId = new Map(
		users.filter((u) => u !== null).map((u) => [u._id, publicUser(u)])
	);
	const seen = viewerId
		? await loadSeenOnCurius(ctx, viewerId)
		: new Set<string>();
	return Promise.all(
		highlights.map(async (h) => {
			const isOwner = h.userId === viewerId;
			const item = await presentItem(ctx, h, isOwner);
			return {
				...item,
				externalId: isOwner ? item.externalId : sharedCuriusId(h, seen),
				user: byId.get(h.userId) ?? null,
			};
		})
	);
}
