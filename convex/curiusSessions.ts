import { addFailure, isPaused } from "@gloss/curius/health";
import { v } from "convex/values";

import type { Doc } from "./_generated/dataModel";

import { internal } from "./_generated/api";
import {
	internalAction,
	internalMutation,
	internalQuery,
} from "./_generated/server";
import {
	currentKeyVersion,
	openSession,
	sealSession,
} from "./lib/curiusSession";
import {
	deleteSessions,
	findConnection,
	findCuriusOwner,
	getControlFor,
	getTimings,
	resumeOutbox,
} from "./lib/curiusSync";
import { assertWithinLimit, rateLimiter } from "./lib/ratelimit";
import { curiusTroubleValidator } from "./lib/validators";

/**
 * Storage of Curius sessions, and how requests made with them are going.
 *
 * Everything here is internal. Sessions pass through sealed: only
 * lib/curiusTransport.ts, inside an action, holds one in the clear.
 */

const sealedValidator = v.object({
	keyVersion: v.string(),
	iv: v.bytes(),
	ciphertext: v.bytes(),
});

/** Who is connecting, if they may do so now. Any earlier attempt is dropped. */
export const begin = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		await assertWithinLimit(ctx, "curiusConnect", userId);
		await deleteSessions(ctx, userId, { onlyPending: true });
		const user = await ctx.db.get(userId);
		if (!user || (await getControlFor(ctx, userId)).reads === "paused") {
			return null;
		}
		return { email: user.email };
	},
});

/**
 * Store a session Curius has vouched for. The account already connected just
 * gets the new session. Any other waits for the user to confirm it.
 */
export const store = internalMutation({
	args: {
		userId: v.id("users"),
		sealed: sealedValidator,
		account: v.object({
			curiusUserId: v.string(),
			legacyUserId: v.optional(v.string()),
			handle: v.string(),
			name: v.string(),
			counts: v.object({
				pages: v.number(),
				toRead: v.number(),
				highlights: v.union(v.number(), v.null()),
			}),
		}),
	},
	handler: async (ctx, { userId, sealed, account }) => {
		const owner = await findCuriusOwner(ctx, account.curiusUserId);
		if (owner && owner !== userId) return "taken" as const;
		const { pendingMs } = await getTimings(ctx, userId);

		const connection = await findConnection(ctx, userId);
		if (connection?.curiusUserId === account.curiusUserId) {
			await deleteSessions(ctx, userId);
			await ctx.db.insert("curiusSessions", { userId, sealed });
			await ctx.db.patch(connection._id, {
				curiusUsername: account.handle,
				displayName: account.name,
				trouble: undefined,
			});
			await resumeOutbox(ctx, userId);
			return "reconnected" as const;
		}

		await deleteSessions(ctx, userId, { onlyPending: true });
		const sessionId = await ctx.db.insert("curiusSessions", {
			userId,
			sealed,
			pending: { ...account, expiresAt: Date.now() + pendingMs },
		});
		await ctx.scheduler.runAfter(pendingMs, internal.curiusSessions.expire, {
			sessionId,
		});
		return "pending" as const;
	},
});

/** Delete a login nobody confirmed. */
export const expire = internalMutation({
	args: { sessionId: v.id("curiusSessions") },
	handler: async (ctx, { sessionId }) => {
		const session = await ctx.db.get(sessionId);
		if (session?.pending) await ctx.db.delete(sessionId);
	},
});

/** A user's confirmed session, still sealed. */
export const load = internalQuery({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const user = await ctx.db.get(userId);
		const connection = await findConnection(ctx, userId);
		const sessions = await ctx.db
			.query("curiusSessions")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect();
		const session = sessions.find((s) => !s.pending);
		if (!user || !session || !connection?.curiusUserId) return null;
		return {
			sessionId: session._id,
			sealed: session.sealed,
			email: user.email,
			curiusUserId: connection.curiusUserId,
		};
	},
});

const sameBytes = (a: ArrayBuffer, b: ArrayBuffer) => {
	const right = new Uint8Array(b);
	return new Uint8Array(a).every((byte, i) => byte === right[i]);
};

/**
 * Store the session Curius issued in place of another, or delete it if Curius
 * ended it. Does nothing if the user has logged in again meanwhile.
 */
export const replace = internalMutation({
	args: {
		sessionId: v.id("curiusSessions"),
		replaces: v.bytes(),
		sealed: v.union(sealedValidator, v.null()),
	},
	handler: async (ctx, { sessionId, replaces, sealed }) => {
		const session = await ctx.db.get(sessionId);
		if (!session || !sameBytes(session.sealed.iv, replaces)) return;
		if (sealed) await ctx.db.patch(sessionId, { sealed });
		else await ctx.db.delete(sessionId);
	},
});

/**
 * Reserve a request to Curius. Returns how long to wait before making it, or
 * null if too many are waiting already.
 */
export const takeTurn = internalMutation({
	args: { userId: v.id("users") },
	handler: async (ctx, { userId }) => {
		const own = await rateLimiter.limit(ctx, "curiusRequestPerUser", {
			key: userId,
			reserve: true,
		});
		if (!own.ok) return null;
		const all = await rateLimiter.limit(ctx, "curiusRequestGlobal", {
			reserve: true,
		});
		if (!all.ok) return null;
		return Math.max(own.retryAfter ?? 0, all.retryAfter ?? 0);
	},
});

/** Note how a request went; a null cause means it worked. */
export const recordOutcome = internalMutation({
	args: {
		userId: v.id("users"),
		cause: v.union(v.null(), curiusTroubleValidator.fields.cause),
	},
	handler: async (ctx, { userId, cause }) => {
		const connection = await findConnection(ctx, userId);
		if (!connection) return;
		if (!cause) {
			if (!connection.trouble) return;
			await ctx.db.patch(connection._id, { trouble: undefined });
			await resumeOutbox(ctx, userId);
			return;
		}
		const now = Date.now();
		const timings = await getTimings(ctx, userId);
		const trouble = addFailure(connection.trouble ?? null, cause, now);
		await ctx.db.patch(connection._id, { trouble });
		if (cause !== "login") return;
		if (isPaused(trouble, 0, now, timings)) {
			// The login has ended for good, so the session is no use to anyone.
			await deleteSessions(ctx, userId);
		} else if (trouble.failures === 1) {
			// Make sure before telling someone they were logged out.
			await ctx.scheduler.runAfter(
				timings.loginRecheckMs,
				internal.curiusWorker.recheck,
				{ userId }
			);
		}
	},
});

/**
 * Seal every session again with the newest key. Run after adding one and
 * before removing the old: bunx convex run curiusSessions:resealAll
 */
export const resealAll = internalAction({
	args: { cursor: v.optional(v.string()) },
	handler: async (ctx, args): Promise<void> => {
		const result: {
			page: Doc<"curiusSessions">[];
			isDone: boolean;
			continueCursor: string;
		} = await ctx.runQuery(internal.curiusSessions.listSealed, {
			cursor: args.cursor ?? null,
		});
		for (const { _id, userId, sealed } of result.page) {
			if (sealed.keyVersion === currentKeyVersion()) continue;
			await ctx.runMutation(internal.curiusSessions.replace, {
				sessionId: _id,
				replaces: sealed.iv,
				sealed: await sealSession(userId, await openSession(userId, sealed)),
			});
		}
		if (!result.isDone) {
			await ctx.scheduler.runAfter(0, internal.curiusSessions.resealAll, {
				cursor: result.continueCursor,
			});
		}
	},
});

export const listSealed = internalQuery({
	args: { cursor: v.union(v.string(), v.null()) },
	handler: (ctx, { cursor }) =>
		ctx.db.query("curiusSessions").paginate({ numItems: 100, cursor }),
});
