import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

import { internal } from "../_generated/api";
import {
	cascadeDeleteBookmark,
	cascadeDeleteHighlight,
	deleteMentions,
} from "./cascade";
import { clearOutbox, deleteSessions, findConnectionRow } from "./curiusSync";

/** Parent rows removed per transaction. Each can take many children with it. */
const BATCH = 50;

/**
 * Close an account: hide it at once, then erase its contents in batches.
 *
 * The first transaction takes away everything that identifies the person or
 * grants anyone access. The JWT outlives the session by a few minutes, so
 * `authId` changes too, which stops every authenticated function resolving it.
 */
export async function closeAccount(
	ctx: MutationCtx,
	user: Doc<"users">
): Promise<void> {
	const friendships = [
		...(await ctx.db
			.query("friendships")
			.withIndex("by_requesterId", (q) => q.eq("requesterId", user._id))
			.collect()),
		...(await ctx.db
			.query("friendships")
			.withIndex("by_addresseeId", (q) => q.eq("addresseeId", user._id))
			.collect()),
	];
	for (const row of friendships) await ctx.db.delete(row._id);

	const apiKeys = await ctx.db
		.query("apiKeys")
		.withIndex("by_userId", (q) => q.eq("userId", user._id))
		.collect();
	for (const key of apiKeys) await ctx.db.delete(key._id);

	await deleteSessions(ctx, user._id);
	const curius = await findConnectionRow(ctx, user._id);
	if (curius) await ctx.db.delete(curius._id);

	await ctx.db.replace(user._id, {
		authId: `deleted:${user._id}`,
		name: "Deleted user",
		email: "",
		emailVerified: false,
		profileVisibility: "private",
		bookmarksVisibility: "private",
	});
	await ctx.scheduler.runAfter(0, internal.account.purge, {
		userId: user._id,
	});
}

/**
 * Erase one batch of a closed account's data. Returns whether any is left.
 * Tables go one at a time, so each call stays far below transaction limits.
 */
export async function purgeBatch(
	ctx: MutationCtx,
	userId: Id<"users">
): Promise<{ done: boolean }> {
	const highlights = await ctx.db
		.query("highlights")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.take(BATCH);
	for (const row of highlights) await cascadeDeleteHighlight(ctx, row._id);
	if (highlights.length > 0) return { done: false };

	const bookmarks = await ctx.db
		.query("bookmarks")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.take(BATCH);
	for (const row of bookmarks) await cascadeDeleteBookmark(ctx, row._id);
	if (bookmarks.length > 0) return { done: false };

	const comments = await ctx.db
		.query("comments")
		.withIndex("by_authorId", (q) => q.eq("authorId", userId))
		.take(BATCH);
	for (const row of comments) {
		await deleteMentions(ctx, row._id);
		await ctx.db.delete(row._id);
	}
	if (comments.length > 0) return { done: false };

	const mentions = await ctx.db
		.query("commentMentions")
		.withIndex("by_mentionedUserId", (q) => q.eq("mentionedUserId", userId))
		.take(BATCH * 10);
	for (const row of mentions) await ctx.db.delete(row._id);
	if (mentions.length > 0) return { done: false };

	const tags = await ctx.db
		.query("tags")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.take(BATCH * 10);
	for (const row of tags) await ctx.db.delete(row._id);
	if (tags.length > 0) return { done: false };

	const unread = await ctx.db
		.query("unreadComments")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.take(BATCH * 10);
	for (const row of unread) await ctx.db.delete(row._id);
	if (unread.length > 0) return { done: false };

	const aliases = await ctx.db
		.query("tagAliases")
		.withIndex("by_userId_name", (q) => q.eq("userId", userId))
		.take(BATCH * 10);
	for (const row of aliases) await ctx.db.delete(row._id);
	if (aliases.length > 0) return { done: false };

	const undos = await ctx.db
		.query("tagUndos")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.take(BATCH);
	for (const row of undos) await ctx.db.delete(row._id);
	if (undos.length > 0) return { done: false };

	if (!(await clearOutbox(ctx, userId, BATCH * 10))) return { done: false };

	const pages = await ctx.db
		.query("curiusPages")
		.withIndex("by_userId_urlHash", (q) => q.eq("userId", userId))
		.take(BATCH * 10);
	for (const row of pages) await ctx.db.delete(row._id);
	if (pages.length > 0) return { done: false };

	const creates = await ctx.db
		.query("clientCreates")
		.withIndex("by_userId_table_clientId", (q) => q.eq("userId", userId))
		.take(BATCH * 10);
	for (const row of creates) await ctx.db.delete(row._id);
	if (creates.length > 0) return { done: false };

	// The rest is a handful of rows per user.
	const remaining = [
		...(await ctx.db
			.query("curiusCredentials")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect()),
		...(await ctx.db
			.query("curiusActivityCache")
			.withIndex("by_userId_kind", (q) => q.eq("userId", userId))
			.collect()),
		...(await ctx.db
			.query("cliAuthPending")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect()),
		...(await ctx.db
			.query("userStats")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect()),
		...(await ctx.db
			.query("curiusFakes")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect()),
		...(await ctx.db
			.query("curiusPersonLinks")
			.withIndex("by_ownerId_curiusPersonId", (q) => q.eq("ownerId", userId))
			.collect()),
		...(await ctx.db
			.query("curiusPersonLinks")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect()),
	];
	for (const row of remaining) await ctx.db.delete(row._id);

	// These describe a Curius account other people may follow; only the claim
	// that it belongs to this user goes.
	const claims = await ctx.db
		.query("curiusUserMappings")
		.withIndex("by_glossUserId", (q) => q.eq("glossUserId", userId))
		.collect();
	for (const row of claims) {
		await ctx.db.patch(row._id, { glossUserId: undefined });
	}

	if (await ctx.db.get(userId)) await ctx.db.delete(userId);
	return { done: true };
}
