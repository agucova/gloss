import { ConvexError } from "convex/values";

import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

import {
	bookmarkVisibility,
	type Viewer,
	visibleBookmarkCount,
	visibleLevels,
} from "./audience";
import { presentItem } from "./curiusCopy";
import { assertMaxLength, LIMITS } from "./limits";
import { getCounts } from "./stats";

type Ctx = QueryCtx | MutationCtx;

/** Tags with built-in behavior: created on demand, never renamed or shared. */
const SYSTEM_TAG_COLORS = {
	favorites: "#fbbf24",
	"to-read": "#60a5fa",
} as const;

export type SystemTag = keyof typeof SYSTEM_TAG_COLORS;

function isSystemTag(name: string): name is SystemTag {
	return Object.hasOwn(SYSTEM_TAG_COLORS, name);
}

export function findTag(ctx: Ctx, userId: Id<"users">, name: string) {
	return ctx.db
		.query("tags")
		.withIndex("by_userId_name", (q) =>
			q.eq("userId", userId).eq("name", name.trim().toLowerCase())
		)
		.first();
}

export async function getOrCreateTags(
	ctx: MutationCtx,
	userId: Id<"users">,
	names: string[]
): Promise<Id<"tags">[]> {
	const unique = [
		...new Set(names.map((n) => n.trim().toLowerCase()).filter(Boolean)),
	];
	if (unique.length > LIMITS.tagsPerBookmark) {
		throw new ConvexError(
			`A bookmark can have at most ${LIMITS.tagsPerBookmark} tags.`
		);
	}
	const ids: Id<"tags">[] = [];
	for (const name of unique) {
		assertMaxLength("Tag", name, LIMITS.tagName);
		const existing = await findTag(ctx, userId, name);
		ids.push(
			existing?._id ??
				(await ctx.db.insert("tags", {
					userId,
					name,
					color: isSystemTag(name) ? SYSTEM_TAG_COLORS[name] : undefined,
					isSystem: isSystemTag(name),
				}))
		);
	}
	return ids;
}

export async function getBookmarkTags(
	ctx: Ctx,
	bookmarkId: Id<"bookmarks">
): Promise<Doc<"tags">[]> {
	const links = await ctx.db
		.query("bookmarkTags")
		.withIndex("by_bookmarkId", (q) => q.eq("bookmarkId", bookmarkId))
		.collect();
	const tags = await Promise.all(links.map((l) => ctx.db.get(l.tagId)));
	return tags.filter((t) => t !== null);
}

/**
 * Attach a bookmark's tags. Other people never see system tags or the note:
 * what someone starred, queued or jotted down isn't something they published.
 */
export async function withTags(
	ctx: Ctx,
	bookmark: Doc<"bookmarks">,
	{ isOwner = true }: { isOwner?: boolean } = {}
) {
	const owner = isOwner ? await ctx.db.get(bookmark.userId) : null;
	const tags = await getBookmarkTags(ctx, bookmark._id);
	return {
		...(await presentItem(ctx, bookmark, isOwner)),
		visibility: owner ? bookmarkVisibility(bookmark, owner) : undefined,
		audienceSetAt: undefined,
		note: isOwner ? bookmark.note : undefined,
		tags: isOwner ? tags : tags.filter((t) => !t.isSystem),
	};
}

/** A user's tags with usage counts: system tags first, then most used. */
export function listTagsWithCounts(ctx: Ctx, userId: Id<"users">) {
	return countTags(ctx, userId, () => true);
}

/**
 * The tags someone else may see: those on bookmarks they can see, counting
 * only these. System tags are never among them.
 */
export async function listVisibleTags(
	ctx: Ctx,
	owner: Doc<"users">,
	viewer: Viewer
) {
	const visible = visibleLevels(owner, viewer);
	if (visible.length === 0) return [];
	// Tell visible and hidden bookmarks apart by reading whichever are fewer.
	const counts = await getCounts(ctx, owner._id);
	const shown = visibleBookmarkCount(counts, owner, viewer);
	const readVisible = shown < counts.bookmarks - shown;
	const listed = new Set<Id<"bookmarks">>();
	for (const level of ["private", "friends", "public", undefined] as const) {
		if (visible.includes(level) !== readVisible) continue;
		for await (const b of ctx.db
			.query("bookmarks")
			.withIndex("by_userId_visibility_savedAt", (q) =>
				q.eq("userId", owner._id).eq("visibility", level)
			)) {
			listed.add(b._id);
		}
	}
	const tags = await countTags(
		ctx,
		owner._id,
		(id) => listed.has(id) === readVisible
	);
	return tags.filter((tag) => !tag.isSystem && tag.bookmarkCount > 0);
}

async function countTags(
	ctx: Ctx,
	userId: Id<"users">,
	isCounted: (id: Id<"bookmarks">) => boolean
) {
	const tags = await ctx.db
		.query("tags")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.collect();
	const counted = await Promise.all(
		tags.map(async (tag) => {
			const links = await ctx.db
				.query("bookmarkTags")
				.withIndex("by_tagId", (q) => q.eq("tagId", tag._id))
				.collect();
			const bookmarkCount = links.filter((l) => isCounted(l.bookmarkId)).length;
			return { ...tag, bookmarkCount };
		})
	);
	return counted.toSorted((a, b) =>
		a.isSystem === b.isSystem
			? b.bookmarkCount - a.bookmarkCount
			: Number(b.isSystem) - Number(a.isSystem)
	);
}
