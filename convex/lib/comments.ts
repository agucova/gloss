import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

import { loadBanned, withoutBanned } from "./banned";
import { savedTime } from "./recency";

type Ctx = QueryCtx | MutationCtx;

export async function hydrateComment(ctx: Ctx, comment: Doc<"comments">) {
	const author = await ctx.db.get(comment.authorId);
	const mentions = await ctx.db
		.query("commentMentions")
		.withIndex("by_commentId", (q) => q.eq("commentId", comment._id))
		.collect();
	const mentionedUsers = await Promise.all(
		mentions.map(async (m) => {
			const user = await ctx.db.get(m.mentionedUserId);
			return user && !user.banned
				? { _id: user._id, name: user.name, username: user.username }
				: null;
		})
	);

	return {
		...comment,
		savedAt: savedTime(comment),
		importSource: undefined,
		externalId: undefined,
		author: author
			? {
					_id: author._id,
					name: author.name,
					image: author.image,
					username: author.username,
				}
			: null,
		mentions: mentionedUsers.filter((m) => m !== null),
	};
}

/** Imported comments are newer rows than their dates say. */
export const oldestFirst = (comments: Doc<"comments">[]) =>
	comments.toSorted((a, b) => savedTime(a) - savedTime(b));

/**
 * A highlight's comments, in no useful order: see `oldestFirst`. Whoever may see a highlight may see
 * these; callers have checked that, and leave out banned authors.
 */
export function commentsOf(ctx: Ctx, highlightId: Id<"highlights">) {
	return ctx.db
		.query("comments")
		.withIndex("by_highlightId", (q) => q.eq("highlightId", highlightId))
		.filter((q) => q.eq(q.field("deletedAt"), undefined));
}

/** Most comments sent along for one highlight, and for a whole lookup. */
const MAX_PER_HIGHLIGHT = 50;
const MAX_TOTAL = 500;
const BATCH = 25;

type HydratedComment = Awaited<ReturnType<typeof hydrateComment>>;

/**
 * The comments of several highlights, most important first. Highlights with
 * too many, or that come after the total is used up, are left out: their
 * comments are to be asked for when someone opens them.
 */
export async function loadCommentsFor(
	ctx: Ctx,
	highlightIds: Id<"highlights">[]
): Promise<Map<Id<"highlights">, HydratedComment[]>> {
	const banned = await loadBanned(ctx);
	const loaded = new Map<Id<"highlights">, HydratedComment[]>();
	let room = MAX_TOTAL;
	for (let i = 0; i < highlightIds.length && room > 0; i += BATCH) {
		const threads = await Promise.all(
			highlightIds.slice(i, i + BATCH).map(async (id) => ({
				id,
				comments: await commentsOf(ctx, id).take(MAX_PER_HIGHLIGHT + 1),
			}))
		);
		for (const { id, comments } of threads) {
			if (comments.length > Math.min(room, MAX_PER_HIGHLIGHT)) continue;
			room -= comments.length;
			loaded.set(
				id,
				await Promise.all(
					oldestFirst(withoutBanned(comments, banned)).map((c) =>
						hydrateComment(ctx, c)
					)
				)
			);
		}
	}
	return loaded;
}
