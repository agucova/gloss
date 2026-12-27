import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

import { loadBanned } from "./banned";

export type Relationship =
	| "self"
	| "friends"
	| "incoming"
	| "outgoing"
	| "none";

/**
 * Get all accepted friend IDs for a user, except banned ones.
 */
export async function getFriendIds(
	ctx: QueryCtx | MutationCtx,
	userId: Id<"users">
): Promise<Id<"users">[]> {
	const [asRequester, asAddressee] = await Promise.all([
		ctx.db
			.query("friendships")
			.withIndex("by_requesterId_status", (q) =>
				q.eq("requesterId", userId).eq("status", "accepted")
			)
			.collect(),
		ctx.db
			.query("friendships")
			.withIndex("by_addresseeId_status", (q) =>
				q.eq("addresseeId", userId).eq("status", "accepted")
			)
			.collect(),
	]);

	// A pair can have a row in each direction, so dedupe.
	const ids = new Set([
		...asRequester.map((f) => f.addresseeId),
		...asAddressee.map((f) => f.requesterId),
	]);
	const banned = await loadBanned(ctx);
	return [...ids].filter((id) => !banned.has(id));
}

function rowsFrom(
	ctx: QueryCtx | MutationCtx,
	requesterId: Id<"users">,
	addresseeId: Id<"users">
) {
	return ctx.db
		.query("friendships")
		.withIndex("by_requester_addressee", (q) =>
			q.eq("requesterId", requesterId).eq("addresseeId", addresseeId)
		)
		.collect();
}

/**
 * Every friendship row between two users, in either direction.
 */
export async function getFriendshipRows(
	ctx: QueryCtx | MutationCtx,
	a: Id<"users">,
	b: Id<"users">
): Promise<Doc<"friendships">[]> {
	const [forward, reverse] = await Promise.all([
		rowsFrom(ctx, a, b),
		rowsFrom(ctx, b, a),
	]);
	return [...forward, ...reverse];
}

/**
 * Check if two users are friends, and neither is banned.
 */
export async function areFriends(
	ctx: QueryCtx | MutationCtx,
	userId1: Id<"users">,
	userId2: Id<"users">
): Promise<boolean> {
	const rows = await getFriendshipRows(ctx, userId1, userId2);
	if (!rows.some((f) => f.status === "accepted")) return false;
	const banned = await loadBanned(ctx);
	return !banned.has(userId1) && !banned.has(userId2);
}

/**
 * How the viewer relates to another user, plus the row their next action
 * (accept, decline, cancel) applies to. A declined request reads as "none" so
 * the requester isn't told they were turned down.
 */
export async function getRelationship(
	ctx: QueryCtx | MutationCtx,
	viewerId: Id<"users"> | null,
	targetId: Id<"users">
): Promise<{
	relationship: Relationship;
	friendshipId: Id<"friendships"> | null;
}> {
	if (!viewerId) return { relationship: "none", friendshipId: null };
	if (viewerId === targetId) {
		return { relationship: "self", friendshipId: null };
	}

	const rows = await getFriendshipRows(ctx, viewerId, targetId);
	const accepted = rows.find((f) => f.status === "accepted");
	if (accepted) return { relationship: "friends", friendshipId: accepted._id };

	const pending = rows.filter((f) => f.status === "pending");
	const incoming = pending.find((f) => f.addresseeId === viewerId);
	if (incoming) {
		return { relationship: "incoming", friendshipId: incoming._id };
	}
	const outgoing = pending[0];
	if (outgoing) {
		return { relationship: "outgoing", friendshipId: outgoing._id };
	}
	return { relationship: "none", friendshipId: null };
}

/** The public face of a user, safe to show to anyone who can see them. */
export function publicUser(user: Doc<"users">) {
	return {
		_id: user._id,
		name: user.name,
		image: user.image,
		username: user.username,
	};
}
