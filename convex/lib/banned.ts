import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/*
 * Hiding banned accounts. Nothing of theirs is changed or deleted, so that an
 * unban brings it back as it was. Instead, whatever reads other people's
 * things leaves out those of the ids here (convex/moderation.ts sets them).
 */

export type Banned = ReadonlySet<Id<"users">>;

/** Far more than Gloss has ever needed to ban; read on many queries. */
const MAX_BANNED = 5000;

export async function loadBanned(ctx: QueryCtx | MutationCtx): Promise<Banned> {
	const users = await ctx.db
		.query("users")
		.withIndex("by_banned", (q) => q.eq("banned", true))
		.take(MAX_BANNED);
	return new Set(users.map((user) => user._id));
}

/** Drop comments whose authors are banned. */
export const withoutBanned = (
	comments: Doc<"comments">[],
	banned: Banned
): Doc<"comments">[] => comments.filter((c) => !banned.has(c.authorId));
