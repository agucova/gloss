import { ConvexError, v } from "convex/values";

import { mutation } from "./_generated/server";
import { requireAuth } from "./lib/auth";
import { assertMaxLength, LIMITS } from "./lib/limits";
import {
	deleteTags,
	requireOwnTag,
	restoreTags,
	setAlias,
} from "./lib/tagEdits";
import { clearAlias, findTag, isSystemTag } from "./lib/tags";

/** Rename a tag. If the name is taken, nothing changes and that tag's id is
 * returned, so the client can offer to merge the two. */
export const rename = mutation({
	args: { id: v.id("tags"), name: v.string() },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const tag = await requireOwnTag(ctx, userId, args.id);
		const name = args.name.trim().toLowerCase();
		if (!name) throw new ConvexError("A tag needs a name.");
		assertMaxLength("Tag", name, LIMITS.tagName);
		if (isSystemTag(name)) throw new ConvexError("This name is reserved.");
		if (name === tag.name) return { conflict: null };

		const taken = await findTag(ctx, userId, name);
		if (taken) return { conflict: taken._id };
		await ctx.db.patch(tag._id, { name });
		await clearAlias(ctx, userId, name);
		await setAlias(ctx, userId, tag.name, name);
		return { conflict: null };
	},
});

/** Replace some tags with another one, on every page that has them. */
export const merge = mutation({
	args: { from: v.array(v.id("tags")), into: v.id("tags") },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const into = await requireOwnTag(ctx, userId, args.into);
		const ids = [...new Set(args.from)].filter((id) => id !== into._id);
		if (ids.length === 0) throw new ConvexError("Choose a tag to merge.");
		const tags = await Promise.all(
			ids.map((id) => requireOwnTag(ctx, userId, id))
		);
		return deleteTags(ctx, userId, tags, into);
	},
});

/** Delete a tag. The pages that had it stay. */
export const remove = mutation({
	args: { id: v.id("tags") },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const tag = await requireOwnTag(ctx, userId, args.id);
		return deleteTags(ctx, userId, [tag]);
	},
});

/** Take back a merge or a removal. The tags come back under new ids. */
export const undo = mutation({
	args: { undoId: v.id("tagUndos") },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		const row = await ctx.db.get(args.undoId);
		if (!row || row.userId !== userId || row.expiresAt < Date.now()) {
			throw new ConvexError("This can't be undone anymore.");
		}
		return { tagIds: await restoreTags(ctx, row) };
	},
});
