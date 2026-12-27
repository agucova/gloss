/**
 * One-off data migrations. Each walks a table a page at a time and reschedules
 * itself, so it is safe on any size, and repeating one is harmless.
 *
 *   bunx convex run migrations:backfillSavedAt '{"table":"highlights"}'
 *   bunx convex run migrations:backfillSavedAt '{"table":"bookmarks"}'
 *   bunx convex run migrations:backfillBookmarkAudience
 *   bunx convex run migrations:recountUsers
 *   bunx convex run migrations:scrubDeletedComments
 *   bunx convex run migrations:purgeCuriusTokens
 */
import { v } from "convex/values";

import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { stampAudiences } from "./lib/audienceChange";
import { recount } from "./lib/stats";

const cursorArg = { cursor: v.optional(v.union(v.string(), v.null())) };

/** Give rows older than `savedAt` a value, so they sort among newer ones. */
export const backfillSavedAt = internalMutation({
	args: {
		table: v.union(v.literal("highlights"), v.literal("bookmarks")),
		...cursorArg,
	},
	handler: async (ctx, { table, cursor }) => {
		const page = await ctx.db
			.query(table)
			.paginate({ numItems: 200, cursor: cursor ?? null });
		for (const row of page.page) {
			if (row.savedAt === undefined) {
				await ctx.db.patch(row._id, { savedAt: row._creationTime });
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.migrations.backfillSavedAt, {
				table,
				cursor: page.continueCursor,
			});
		}
	},
});

/**
 * Write down the audience of bookmarks that have none: the one they have now.
 * Changes nobody's view, whether or not settings change while it runs.
 */
export const backfillBookmarkAudience = internalMutation({
	args: cursorArg,
	handler: async (ctx, { cursor }) => {
		const page = await ctx.db
			.query("bookmarks")
			.paginate({ numItems: 200, cursor: cursor ?? null });
		await stampAudiences(ctx, page.page);
		if (!page.isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.migrations.backfillBookmarkAudience,
				{ cursor: page.continueCursor }
			);
		}
	},
});

/** Build `userStats` for users who joined before it, or repair a bad count. */
export const recountUsers = internalMutation({
	args: cursorArg,
	handler: async (ctx, { cursor }) => {
		const page = await ctx.db
			.query("users")
			.paginate({ numItems: 1, cursor: cursor ?? null });
		for (const user of page.page) await recount(ctx, user._id);
		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.migrations.recountUsers, {
				cursor: page.continueCursor,
			});
		}
	},
});

/** Drop the text of comments deleted back when deleting only hid them. */
export const scrubDeletedComments = internalMutation({
	args: cursorArg,
	handler: async (ctx, { cursor }) => {
		const page = await ctx.db
			.query("comments")
			.paginate({ numItems: 200, cursor: cursor ?? null });
		for (const row of page.page) {
			if (row.deletedAt && (row.content || row.searchContent)) {
				await ctx.db.patch(row._id, { content: "", searchContent: undefined });
			}
		}
		if (!page.isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.migrations.scrubDeletedComments,
				{ cursor: page.continueCursor }
			);
		}
	},
});

/** Remove what the token-based Curius integration stored. */
export const purgeCuriusTokens = internalMutation({
	args: {},
	handler: async (ctx) => {
		const batch = 200;
		const withToken = await ctx.db
			.query("curiusCredentials")
			.filter((q) => q.neq(q.field("token"), undefined))
			.take(batch);
		for (const row of withToken) {
			await ctx.db.patch(row._id, {
				token: undefined,
				tokenExpiresAt: undefined,
				lastVerifiedAt: undefined,
			});
		}
		const mappings = await ctx.db.query("curiusUserMappings").take(batch);
		const cached = await ctx.db
			.query("curiusActivityCache")
			.filter((q) =>
				q.or(
					q.eq(q.field("kind"), "highlights"),
					q.eq(q.field("kind"), "bookmarks")
				)
			)
			.take(batch);
		for (const row of [...mappings, ...cached]) await ctx.db.delete(row._id);
		if ([withToken, mappings, cached].some((rows) => rows.length === batch)) {
			await ctx.scheduler.runAfter(
				0,
				internal.migrations.purgeCuriusTokens,
				{}
			);
		}
	},
});
