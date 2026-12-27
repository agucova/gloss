import { ConvexError, v } from "convex/values";

import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

import { mutation, query } from "./_generated/server";
import { getAuthenticatedUser, requireAuth } from "./lib/auth";
import { getFriendIds, getFriendshipRows, publicUser } from "./lib/friends";
import { assertWithinLimit } from "./lib/ratelimit";

/** How long a declined requester waits before asking the same person again. */
const REJECTION_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;

/** Keep exactly one row for a pair, marked accepted. */
async function becomeFriends(
	ctx: MutationCtx,
	keep: Doc<"friendships">,
	rows: Doc<"friendships">[]
): Promise<Id<"friendships">> {
	await ctx.db.patch(keep._id, { status: "accepted", updatedAt: Date.now() });
	for (const row of rows) {
		if (row._id !== keep._id) await ctx.db.delete(row._id);
	}
	return keep._id;
}

export const sendRequest = mutation({
	args: { addresseeId: v.id("users") },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		if (userId === args.addresseeId) {
			throw new ConvexError("Cannot friend yourself");
		}

		// Checked after auth so anonymous callers can't use up the limiter, and
		// before any writes.
		await assertWithinLimit(ctx, "friendRequestPerMinute", userId);
		await assertWithinLimit(ctx, "friendRequestPerDay", userId);

		const target = await ctx.db.get(args.addresseeId);
		if (!target) throw new ConvexError("User not found");

		const rows = await getFriendshipRows(ctx, userId, args.addresseeId);
		if (rows.some((r) => r.status === "accepted")) {
			throw new ConvexError("Already friends");
		}

		// They already asked us, so asking back is a yes.
		const incoming = rows.find(
			(r) => r.status === "pending" && r.requesterId === args.addresseeId
		);
		if (incoming) return becomeFriends(ctx, incoming, rows);

		if (rows.some((r) => r.status === "pending")) {
			throw new ConvexError("Friend request already sent");
		}

		const declined = rows.find(
			(r) => r.status === "rejected" && r.requesterId === userId
		);
		const declinedAt = declined?.updatedAt ?? declined?._creationTime ?? 0;
		if (declined && Date.now() - declinedAt < REJECTION_COOLDOWN_MS) {
			throw new ConvexError("You can't send this person a request right now");
		}

		for (const row of rows) await ctx.db.delete(row._id);
		return ctx.db.insert("friendships", {
			requesterId: userId,
			addresseeId: args.addresseeId,
			status: "pending",
		});
	},
});

async function requireIncoming(ctx: MutationCtx, id: Id<"friendships">) {
	const { userId } = await requireAuth(ctx);
	const request = await ctx.db.get(id);
	if (!request || request.addresseeId !== userId) {
		throw new ConvexError("Friend request not found");
	}
	if (request.status !== "pending") {
		throw new ConvexError("Request is not pending");
	}
	return request;
}

export const accept = mutation({
	args: { id: v.id("friendships") },
	handler: async (ctx, args) => {
		const request = await requireIncoming(ctx, args.id);
		const rows = await getFriendshipRows(
			ctx,
			request.requesterId,
			request.addresseeId
		);
		await becomeFriends(ctx, request, rows);
		return { success: true };
	},
});

export const reject = mutation({
	args: { id: v.id("friendships") },
	handler: async (ctx, args) => {
		const request = await requireIncoming(ctx, args.id);
		await ctx.db.patch(request._id, {
			status: "rejected",
			updatedAt: Date.now(),
		});
		return { success: true };
	},
});

/** Withdraw a request the caller sent and nobody has answered. */
export const cancelRequest = mutation({
	args: { id: v.id("friendships") },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const request = await ctx.db.get(args.id);
		// A declined request reads as missing, so cancelling can't be used to
		// find out about a rejection, or to clear one.
		if (
			!request ||
			request.requesterId !== userId ||
			request.status !== "pending"
		) {
			throw new ConvexError("Friend request not found");
		}
		await ctx.db.delete(request._id);
		return { success: true };
	},
});

export const removeFriend = mutation({
	args: { targetUserId: v.id("users") },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const rows = await getFriendshipRows(ctx, userId, args.targetUserId);
		if (!rows.some((r) => r.status === "accepted")) {
			throw new ConvexError("Friendship not found");
		}
		for (const row of rows) await ctx.db.delete(row._id);
		return { success: true };
	},
});

export const listFriends = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];
		const ids = await getFriendIds(ctx, auth.userId);
		const friends = await Promise.all(ids.map((id) => ctx.db.get(id)));
		return friends
			.filter((f) => f !== null)
			.map(publicUser)
			.toSorted((a, b) => a.name.localeCompare(b.name));
	},
});

export const listPending = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];

		const pending = await ctx.db
			.query("friendships")
			.withIndex("by_addresseeId_status", (q) =>
				q.eq("addresseeId", auth.userId).eq("status", "pending")
			)
			.order("desc")
			.take(200);
		const withUsers = await Promise.all(
			pending.map(async (f) => {
				const requester = await ctx.db.get(f.requesterId);
				return { ...f, requester: requester && publicUser(requester) };
			})
		);
		return withUsers.filter((f) => f.requester !== null);
	},
});

export const listSent = query({
	args: {},
	handler: async (ctx) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];

		const sent = await ctx.db
			.query("friendships")
			.withIndex("by_requesterId_status", (q) =>
				q.eq("requesterId", auth.userId).eq("status", "pending")
			)
			.order("desc")
			.take(200);
		const withUsers = await Promise.all(
			sent.map(async (f) => {
				const addressee = await ctx.db.get(f.addresseeId);
				return { ...f, addressee: addressee && publicUser(addressee) };
			})
		);
		return withUsers.filter((f) => f.addressee !== null);
	},
});

/** Autocomplete over the caller's friends, for @mentions. */
export const searchFriends = query({
	args: { q: v.string() },
	handler: async (ctx, args) => {
		const auth = await getAuthenticatedUser(ctx);
		if (!auth) return [];
		const ids = await getFriendIds(ctx, auth.userId);
		const friends = await Promise.all(ids.map((id) => ctx.db.get(id)));
		const needle = args.q.toLowerCase();
		return friends
			.filter((f) => f !== null)
			.filter(
				(f) =>
					f.name.toLowerCase().includes(needle) || f.username?.includes(needle)
			)
			.slice(0, 10)
			.map(publicUser);
	},
});
