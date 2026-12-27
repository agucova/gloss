import { ConvexError, v } from "convex/values";

import type { Doc } from "./_generated/dataModel";

import { components } from "./_generated/api";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { findConnection, withdrawSaves } from "./lib/curiusSync";
import { assertMaxLength, LIMITS } from "./lib/limits";
import { normalizeUsername } from "./lib/username";

/*
 * For whoever runs Gloss, from the command line only: internal functions can't
 * be called by any client. See "Someone is abusing Gloss" in
 * docs/release-runbook.md.
 */

/** Find an account by username, with or without the @, or by email. */
async function findAccount(
	ctx: MutationCtx,
	who: string
): Promise<Doc<"users">> {
	const name = who.trim().replace(/^@/, "");
	const found = name.includes("@")
		? await ctx.db
				.query("users")
				.withIndex("by_email", (q) => q.eq("email", name.toLowerCase()))
				.take(2)
		: await ctx.db
				.query("users")
				.withIndex("by_username", (q) =>
					q.eq("username", normalizeUsername(name))
				)
				.take(2);
	const [user, another] = found;
	if (!name || !user) throw new ConvexError(`No account for "${who}".`);
	if (another) throw new ConvexError("Several accounts match. Use a username.");
	return user;
}

/** Better Auth keeps its own copy, which is the one signing in looks at. */
async function setSignInBan(
	ctx: MutationCtx,
	user: Doc<"users">,
	ban: { banned: boolean; banReason: string | null }
) {
	const updated: unknown = await ctx.runMutation(
		components.betterAuth.adapter.updateOne,
		{
			input: {
				model: "user",
				where: [{ field: "_id", value: user.authId }],
				update: { ...ban, banExpires: null },
			},
		}
	);
	if (!updated) throw new ConvexError("This account has no sign-in record.");
}

async function endSessions(ctx: MutationCtx, authId: string): Promise<number> {
	let ended = 0;
	let cursor: string | null = null;
	for (;;) {
		const result: { count: number; isDone: boolean; continueCursor: string } =
			await ctx.runMutation(components.betterAuth.adapter.deleteMany, {
				input: {
					model: "session",
					where: [{ field: "userId", value: authId }],
				},
				paginationOpts: { numItems: 200, cursor },
			});
		ended += result.count;
		if (result.isDone) return ended;
		cursor = result.continueCursor;
	}
}

/**
 * Lock someone out at once and hide everything of theirs from others. Nothing
 * is deleted. Running it again is harmless, and replaces the reason.
 */
export const ban = internalMutation({
	args: { who: v.string(), reason: v.string() },
	handler: async (ctx, { who, reason }) => {
		if (!reason.trim()) throw new ConvexError("Give a reason.");
		assertMaxLength("Reason", reason, LIMITS.bio);
		const user = await findAccount(ctx, who);
		await setSignInBan(ctx, user, { banned: true, banReason: reason });
		await ctx.db.patch(user._id, {
			banned: true,
			banReason: reason,
			banExpires: undefined,
		});
		const sessionsEnded = await endSessions(ctx, user.authId);

		const keys = await ctx.db
			.query("apiKeys")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.collect();
		const active = keys.filter((key) => !key.revoked);
		for (const key of active) await ctx.db.patch(key._id, { revoked: true });
		// Approved command line logins that would still turn into a key.
		const logins = await ctx.db
			.query("cliAuthPending")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.collect();
		for (const login of logins) await ctx.db.delete(login._id);

		const connection = await findConnection(ctx, user._id);
		if (connection) await ctx.db.patch(connection._id, { sendNewSaves: false });
		await withdrawSaves(ctx, user._id);

		return {
			account: user.username ?? user._id,
			sessionsEnded,
			apiKeysRevoked: active.length,
			curiusSendingStopped: connection?.sendNewSaves === true,
		};
	},
});

/**
 * Let someone sign in again, which also shows their things to others as
 * before. Sessions, API keys and sending to Curius stay off: they sign in, make
 * new keys and turn sending on themselves.
 */
export const unban = internalMutation({
	args: { who: v.string() },
	handler: async (ctx, { who }) => {
		const user = await findAccount(ctx, who);
		await setSignInBan(ctx, user, { banned: false, banReason: null });
		await ctx.db.patch(user._id, {
			banned: undefined,
			banReason: undefined,
			banExpires: undefined,
		});
		return { account: user.username ?? user._id };
	},
});
