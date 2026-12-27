import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

import { commentsOf } from "./comments";

/*
 * Comments someone hasn't seen yet. A row is written for everyone a new
 * comment concerns and deleted once they answer or have seen it, so a row
 * existing is what makes a comment unread. Whether its reader may still see the
 * highlight is checked when reading.
 */

export const UNREAD_FOR_MS = 14 * 24 * 60 * 60 * 1000;
const BATCH = 500;
/** Comments looked through for people to tell about a new one. */
const MAX_THREAD = 200;

type Kind = Doc<"unreadComments">["kind"];

/** Everyone a comment concerns, each for the most direct reason. */
async function concernedBy(
	ctx: MutationCtx,
	comment: Doc<"comments">,
	highlight: Doc<"highlights">,
	mentioned: Id<"users">[]
): Promise<Map<Id<"users">, Kind>> {
	const concerned = new Map<Id<"users">, Kind>();
	concerned.set(highlight.userId, "comment");
	const thread = await commentsOf(ctx, highlight._id)
		.order("desc")
		.take(MAX_THREAD);
	for (const other of thread) concerned.set(other.authorId, "reply");
	for (const id of mentioned) concerned.set(id, "mention");
	concerned.delete(comment.authorId);
	return concerned;
}

/** Tell people about a new comment. Its author has read the thread. */
export async function addUnread(
	ctx: MutationCtx,
	comment: Doc<"comments">,
	highlight: Doc<"highlights">,
	mentioned: Id<"users">[]
) {
	await markThreadSeen(ctx, comment.authorId, highlight._id);
	const concerned = await concernedBy(ctx, comment, highlight, mentioned);
	for (const [userId, kind] of concerned) {
		await ctx.db.insert("unreadComments", {
			userId,
			commentId: comment._id,
			highlightId: highlight._id,
			kind,
		});
	}
}

/**
 * Follow an edit's mentions. Only people it newly mentions are told: the
 * others were, and may have seen it.
 */
export async function updateUnread(
	ctx: MutationCtx,
	comment: Doc<"comments">,
	highlight: Doc<"highlights">,
	before: Id<"users">[],
	mentioned: Id<"users">[]
) {
	const concerned = await concernedBy(ctx, comment, highlight, mentioned);
	const rows = await unreadOf(ctx, comment._id);
	for (const row of rows) {
		const kind = concerned.get(row.userId);
		if (kind) await ctx.db.patch(row._id, { kind });
		else await ctx.db.delete(row._id);
	}
	const told = new Set([...before, ...rows.map((row) => row.userId)]);
	for (const userId of mentioned) {
		if (told.has(userId) || userId === comment.authorId) continue;
		await ctx.db.insert("unreadComments", {
			userId,
			commentId: comment._id,
			highlightId: highlight._id,
			kind: "mention",
		});
	}
}

function unreadOf(ctx: MutationCtx, commentId: Id<"comments">) {
	return ctx.db
		.query("unreadComments")
		.withIndex("by_commentId", (q) => q.eq("commentId", commentId))
		.collect();
}

export async function deleteUnreadOf(
	ctx: MutationCtx,
	commentId: Id<"comments">
) {
	for (const row of await unreadOf(ctx, commentId)) {
		await ctx.db.delete(row._id);
	}
}

export async function markThreadSeen(
	ctx: MutationCtx,
	userId: Id<"users">,
	highlightId: Id<"highlights">
) {
	const rows = await ctx.db
		.query("unreadComments")
		.withIndex("by_userId_highlightId", (q) =>
			q.eq("userId", userId).eq("highlightId", highlightId)
		)
		.collect();
	for (const row of rows) await ctx.db.delete(row._id);
}

export async function markCommentSeen(
	ctx: MutationCtx,
	userId: Id<"users">,
	commentId: Id<"comments">
) {
	for (const row of await unreadOf(ctx, commentId)) {
		if (row.userId === userId) await ctx.db.delete(row._id);
	}
}

/** Delete a batch of rows too old to show. Returns whether there may be more. */
export async function forgetOldUnread(ctx: MutationCtx): Promise<boolean> {
	const old = await ctx.db
		.query("unreadComments")
		.withIndex("by_creation_time", (q) =>
			q.lt("_creationTime", Date.now() - UNREAD_FOR_MS)
		)
		.take(BATCH);
	for (const row of old) await ctx.db.delete(row._id);
	return old.length === BATCH;
}
