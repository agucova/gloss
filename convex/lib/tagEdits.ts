import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

import { clearAlias, findTag } from "./tags";

/*
 * Merging and removing tags, and taking that back. Bookmarks themselves aren't
 * touched, so nothing is sent to Curius and an import can still be undone.
 */

export const UNDO_FOR_MS = 60 * 60 * 1000;
/** Undoing looks up every page again, and Convex allows about 4,000 reads. */
const MAX_LINKS = 2000;
const MAX_TAGS = 100;

export async function requireOwnTag(
	ctx: MutationCtx,
	userId: Id<"users">,
	id: Id<"tags">
): Promise<Doc<"tags">> {
	const tag = await ctx.db.get(id);
	if (!tag || tag.userId !== userId) throw new ConvexError("Tag not found.");
	if (tag.isSystem) throw new ConvexError("This tag can't be changed.");
	return tag;
}

function linksOf(ctx: MutationCtx, tagId: Id<"tags">) {
	return ctx.db
		.query("bookmarkTags")
		.withIndex("by_tagId", (q) => q.eq("tagId", tagId));
}

/** Later imports use `to` for this name, or leave it out if undefined. */
export async function setAlias(
	ctx: MutationCtx,
	userId: Id<"users">,
	name: string,
	to: string | undefined
) {
	await clearAlias(ctx, userId, name);
	await ctx.db.insert("tagAliases", { userId, name, to });
}

/** Delete tags, moving their pages to `into` if given. */
export async function deleteTags(
	ctx: MutationCtx,
	userId: Id<"users">,
	tags: Doc<"tags">[],
	into?: Doc<"tags">
): Promise<{ undoId: Id<"tagUndos">; pages: number }> {
	if (tags.length > MAX_TAGS) {
		throw new ConvexError(`Choose at most ${MAX_TAGS} tags at once.`);
	}
	const links: Doc<"bookmarkTags">[] = [];
	for (const tag of tags) {
		const room = MAX_LINKS - links.length;
		const found = await linksOf(ctx, tag._id).take(room + 1);
		if (found.length > room) {
			throw new ConvexError(
				`That's more than ${MAX_LINKS.toLocaleString("en-US")} pages, too many to change at once.`
			);
		}
		links.push(...found);
	}

	const has = new Set<Id<"bookmarks">>();
	if (into) {
		for await (const link of linksOf(ctx, into._id)) has.add(link.bookmarkId);
	}
	const added: Id<"bookmarks">[] = [];
	for (const link of links) {
		await ctx.db.delete(link._id);
		if (!into || has.has(link.bookmarkId)) continue;
		has.add(link.bookmarkId);
		added.push(link.bookmarkId);
		await ctx.db.insert("bookmarkTags", {
			bookmarkId: link.bookmarkId,
			tagId: into._id,
		});
	}
	for (const tag of tags) {
		await ctx.db.delete(tag._id);
		await setAlias(ctx, userId, tag.name, into?.name);
	}

	const undoId = await ctx.db.insert("tagUndos", {
		userId,
		expiresAt: Date.now() + UNDO_FOR_MS,
		tags: tags.map((tag) => ({
			name: tag.name,
			color: tag.color,
			bookmarkIds: links
				.filter((link) => link.tagId === tag._id)
				.map((link) => link.bookmarkId),
		})),
		into: into && { tagId: into._id, added },
	});
	return { undoId, pages: new Set(links.map((l) => l.bookmarkId)).size };
}

/** Put deleted tags back on the pages they were on, as far as those exist. */
export async function restoreTags(
	ctx: MutationCtx,
	undo: Doc<"tagUndos">
): Promise<Id<"tags">[]> {
	const { userId, into } = undo;
	if (into) {
		const added = new Set(into.added);
		for await (const link of linksOf(ctx, into.tagId)) {
			if (added.has(link.bookmarkId)) await ctx.db.delete(link._id);
		}
	}
	const restored: Id<"tags">[] = [];
	for (const { name, color, bookmarkIds } of undo.tags) {
		await clearAlias(ctx, userId, name);
		// The name may have been used for a new tag in the meantime.
		const tagId =
			(await findTag(ctx, userId, name))?._id ??
			(await ctx.db.insert("tags", { userId, name, color, isSystem: false }));
		restored.push(tagId);
		const has = new Set<Id<"bookmarks">>();
		for await (const link of linksOf(ctx, tagId)) has.add(link.bookmarkId);
		for (const bookmarkId of bookmarkIds) {
			if (has.has(bookmarkId) || !(await ctx.db.get(bookmarkId))) continue;
			await ctx.db.insert("bookmarkTags", { bookmarkId, tagId });
		}
	}
	await ctx.db.delete(undo._id);
	return restored;
}

/** Delete a batch of expired undos. Returns whether there may be more. */
export async function forgetOldUndos(ctx: MutationCtx): Promise<boolean> {
	const old = await ctx.db
		.query("tagUndos")
		.withIndex("by_expiresAt", (q) => q.lt("expiresAt", Date.now()))
		.take(20);
	for (const row of old) await ctx.db.delete(row._id);
	return old.length === 20;
}
