import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Get the authenticated user from a query/mutation context.
 *
 * Uses Convex's JWT identity (populated by the Better-Auth Convex plugin),
 * whose `subject` is the Better-Auth user id, and looks up the matching
 * app-side `users` row by the `authId` field. `users` rows are created by
 * the `onCreate` trigger in `convex/auth.ts`, so this returns null for
 * identities that pre-date the trigger or whose row was deleted.
 *
 * Returns null if not authenticated, or banned.
 */
export async function getAuthenticatedUser(
	ctx: QueryCtx | MutationCtx
): Promise<{ userId: Id<"users">; authId: string } | null> {
	const identity = await ctx.auth.getUserIdentity();
	if (!identity?.subject) return null;

	const user = await ctx.db
		.query("users")
		.withIndex("by_authId", (q) => q.eq("authId", identity.subject))
		.first();
	// Their token outlives the sessions a ban ends by a few minutes.
	if (!user || user.banned) return null;
	return { userId: user._id, authId: identity.subject };
}

/**
 * Require authentication. Throws if not authenticated.
 */
export async function requireAuth(
	ctx: QueryCtx | MutationCtx
): Promise<{ userId: Id<"users">; authId: string }> {
	const user = await getAuthenticatedUser(ctx);
	if (!user) {
		throw new Error("Authentication required");
	}
	return user;
}
