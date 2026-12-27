import type { FilterBuilder, Query } from "convex/server";

import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

import { type Banned, loadBanned } from "./banned";
import { getFriendIds } from "./friends";
import { bucketEnd, hashPage } from "./url";

/*
 * Finding the highlights a viewer may see where they are reading, either by a
 * page's address or by the bucket it falls in (see `parseBucket`).
 */

type Highlight = Doc<"highlights">;
type Viewer = Id<"users"> | undefined;

/** Most strangers' highlights shown on one page under the "anyone" filter. */
const MAX_PUBLIC_PER_PAGE = 200;
/** Most highlights returned for a bucket, and most of them per friend. */
const MAX_PER_BUCKET = 500;
const MAX_PER_FRIEND = 200;

interface Reads {
	own: (viewer: Id<"users">) => Promise<Highlight[]>;
	/** Everything an author shares with friends. */
	shared: (author: Id<"users">) => Promise<Highlight[]>;
	/** Everyone's public ones, but for these people's. */
	public: (banned: Banned) => Promise<Highlight[]>;
}

/** Left out in the query itself, so they can't use up its limit. */
const notBy = (q: FilterBuilder<DataModel["highlights"]>, banned: Banned) =>
	q.and(...[...banned].map((id) => q.neq(q.field("userId"), id)));

/**
 * What a viewer may see and wants to: their own first, then their friends',
 * then anyone's. Reading per author keeps this proportional to the viewer's
 * friends rather than to how popular the page is.
 */
async function findVisible(
	ctx: QueryCtx,
	viewerId: Viewer,
	reads: Reads
): Promise<Highlight[]> {
	if (!viewerId) return reads.public(await loadBanned(ctx));
	const viewer = await ctx.db.get(viewerId);
	const displayFilter = viewer?.highlightDisplayFilter ?? "friends";

	const found = await reads.own(viewerId);
	if (displayFilter !== "me") {
		const friendIds = await getFriendIds(ctx, viewerId);
		found.push(...(await Promise.all(friendIds.map(reads.shared))).flat());
	}
	if (displayFilter === "anyone") {
		const seen = new Set(found.map((h) => h._id));
		const others = await reads.public(await loadBanned(ctx));
		found.push(...others.filter((h) => !seen.has(h._id)));
	}
	return found;
}

export async function findOnPage(
	ctx: QueryCtx,
	viewerId: Viewer,
	url: string
): Promise<Highlight[]> {
	const urlHash = await hashPage(url);
	const byUser = (userId: Id<"users">) =>
		ctx.db
			.query("highlights")
			.withIndex("by_userId_urlHash", (q) =>
				q.eq("userId", userId).eq("urlHash", urlHash)
			)
			.order("desc")
			.collect();
	return findVisible(ctx, viewerId, {
		own: byUser,
		shared: async (author) =>
			(await byUser(author)).filter((h) => h.visibility !== "private"),
		public: (banned) =>
			ctx.db
				.query("highlights")
				.withIndex("by_urlHash_visibility", (q) =>
					q.eq("urlHash", urlHash).eq("visibility", "public")
				)
				.filter((q) => notBy(q, banned))
				.order("desc")
				.take(MAX_PUBLIC_PER_PAGE),
	});
}

/**
 * Everything visible in a bucket. Hidden rows are left out before any limit
 * applies, so that `truncated` can't hint at them.
 */
export async function findInBucket(
	ctx: QueryCtx,
	viewerId: Viewer,
	prefix: string
): Promise<{ found: Highlight[]; truncated: boolean }> {
	let truncated = false;
	const upTo = async (query: Query<DataModel["highlights"]>, limit: number) => {
		const rows = await query.take(limit + 1);
		if (rows.length > limit) truncated = true;
		return rows.slice(0, limit);
	};
	const byUser = (userId: Id<"users">) =>
		ctx.db
			.query("highlights")
			.withIndex("by_userId_urlHash", (q) =>
				q
					.eq("userId", userId)
					.gte("urlHash", prefix)
					.lt("urlHash", bucketEnd(prefix))
			);
	const found = await findVisible(ctx, viewerId, {
		own: (viewer) => upTo(byUser(viewer), MAX_PER_BUCKET),
		shared: (author) =>
			upTo(
				byUser(author).filter((q) => q.neq(q.field("visibility"), "private")),
				MAX_PER_FRIEND
			),
		public: (banned) =>
			upTo(
				ctx.db
					.query("highlights")
					.withIndex("by_visibility_urlHash", (q) =>
						q
							.eq("visibility", "public")
							.gte("urlHash", prefix)
							.lt("urlHash", bucketEnd(prefix))
					)
					.filter((q) => notBy(q, banned)),
				MAX_PER_BUCKET
			),
	});
	return {
		found: found.slice(0, MAX_PER_BUCKET),
		truncated: truncated || found.length > MAX_PER_BUCKET,
	};
}
