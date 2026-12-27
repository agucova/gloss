import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";

import { internal } from "./_generated/api";
import {
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "./_generated/server";
import { purgeBatch } from "./lib/account";
import { bookmarkVisibility } from "./lib/audience";
import { assertWithinLimit } from "./lib/ratelimit";
import { savedTime } from "./lib/recency";
import { forgetOldCreates } from "./lib/retries";
import { forgetOldUndos } from "./lib/tagEdits";
import { getBookmarkTags } from "./lib/tags";
import { forgetOldUnread } from "./lib/unread";

/** Erase a closed account, rescheduling itself until nothing is left. */
export const purge = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		const { done } = await purgeBatch(ctx, args.userId);
		if (!done) {
			await ctx.scheduler.runAfter(0, internal.account.purge, args);
		}
	},
});

/** Forget what has served its purpose. Runs daily. */
export const forgetOldCreateIds = internalMutation({
	args: {},
	handler: async (ctx) => {
		const more = [
			await forgetOldCreates(ctx),
			await forgetOldUnread(ctx),
			await forgetOldUndos(ctx),
		];
		if (more.includes(true)) {
			await ctx.scheduler.runAfter(0, internal.account.forgetOldCreateIds, {});
		}
	},
});

// ─── Data export ────────────────────────────────────

const EXPORT_PAGE = 200;
const iso = (ms: number) => new Date(ms).toISOString();

export const consumeExportBudget = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, args) => {
		await assertWithinLimit(ctx, "accountExport", args.userId);
	},
});

/** The parts of an export small enough to read at once. */
export const exportProfile = internalQuery({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const user = await ctx.db.get(userId);
		if (!user) return null;
		const [tags, sent, received, apiKeys] = await Promise.all([
			ctx.db
				.query("tags")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.collect(),
			ctx.db
				.query("friendships")
				.withIndex("by_requesterId", (q) => q.eq("requesterId", userId))
				.collect(),
			ctx.db
				.query("friendships")
				.withIndex("by_addresseeId", (q) => q.eq("addresseeId", userId))
				.collect(),
			ctx.db
				.query("apiKeys")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.collect(),
		]);
		return {
			profile: {
				name: user.name,
				email: user.email,
				username: user.username,
				bio: user.bio,
				website: user.website,
				twitterHandle: user.twitterHandle,
				githubHandle: user.githubHandle,
				image: user.image,
				joinedAt: iso(user._creationTime),
			},
			settings: {
				profileVisibility: user.profileVisibility,
				highlightsVisibility: user.highlightsVisibility,
				bookmarksVisibility: user.bookmarksVisibility,
				highlightDisplayFilter: user.highlightDisplayFilter,
				commentDisplayMode: user.commentDisplayMode,
				themePreference: user.themePreference,
			},
			tags: tags.map((t) => ({ name: t.name, color: t.color })),
			friends: await Promise.all(
				[...sent, ...received]
					// Declines are hidden from the requester everywhere else too.
					.filter((f) => f.status !== "rejected")
					.map((f) => describeFriendship(ctx, f, userId))
			),
			apiKeys: apiKeys.map((k) => ({
				name: k.name,
				prefix: k.keyPrefix,
				scope: k.scope,
				revoked: k.revoked,
				createdAt: iso(k._creationTime),
			})),
		};
	},
});

async function describeFriendship(
	ctx: QueryCtx,
	row: Doc<"friendships">,
	userId: Doc<"users">["_id"]
) {
	const sentByMe = row.requesterId === userId;
	const other = await ctx.db.get(sentByMe ? row.addresseeId : row.requesterId);
	return {
		name: other?.name,
		username: other?.username,
		status: row.status,
		sentByMe,
	};
}

/** Where an item also lives on Curius, if it does. */
function exportCopy(
	id: string | undefined,
	{ curiusOrigin }: Pick<Doc<"highlights">, "curiusOrigin">
) {
	return id ? { id, createdByGloss: curiusOrigin === "gloss" } : undefined;
}

/** One page of a large table, already in its exported shape. */
export const exportPage = internalQuery({
	args: {
		userId: v.id("users"),
		kind: v.union(
			v.literal("highlights"),
			v.literal("bookmarks"),
			v.literal("comments")
		),
		cursor: v.union(v.string(), v.null()),
	},
	handler: async (
		ctx,
		{ userId, kind, cursor }
	): Promise<{ rows: object[]; cursor: string | null }> => {
		const paginationOpts = { numItems: EXPORT_PAGE, cursor };
		const next = (p: { isDone: boolean; continueCursor: string }) =>
			p.isDone ? null : p.continueCursor;

		if (kind === "highlights") {
			const result = await ctx.db
				.query("highlights")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.paginate(paginationOpts);
			return {
				rows: result.page.map((h) => ({
					id: h._id,
					url: h.url,
					text: h.text,
					title: h.title,
					before: h.selector.quote.prefix,
					after: h.selector.quote.suffix,
					visibility: h.visibility,
					curius: exportCopy(h.curiusHighlightId, h),
					savedAt: iso(savedTime(h)),
				})),
				cursor: next(result),
			};
		}

		if (kind === "bookmarks") {
			const result = await ctx.db
				.query("bookmarks")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.paginate(paginationOpts);
			const user = await ctx.db.get(userId);
			const page = await Promise.all(
				result.page.map(async (b) => ({
					...b,
					tags: await getBookmarkTags(ctx, b._id),
				}))
			);
			return {
				rows: page.map((b) => ({
					id: b._id,
					url: b.url,
					title: b.title,
					description: b.description,
					note: b.note,
					visibility: bookmarkVisibility(b, user),
					tags: b.tags.map((t) => t.name),
					curius: exportCopy(b.curiusLinkId, b),
					savedAt: iso(savedTime(b)),
				})),
				cursor: next(result),
			};
		}

		const result = await ctx.db
			.query("comments")
			.withIndex("by_authorId", (q) => q.eq("authorId", userId))
			.paginate(paginationOpts);
		return {
			rows: result.page
				.filter((c) => !c.deletedAt)
				.map((c) => ({
					id: c._id,
					highlightId: c.highlightId,
					replyTo: c.parentId,
					content: c.content,
					createdAt: iso(savedTime(c)),
				})),
			cursor: next(result),
		};
	},
});
