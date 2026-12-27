import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { TimeCursor } from "./recency";

import { visibleLevels } from "./audience";

/*
 * What friends saved, as ranges to merge newest first. There is one range per
 * audience a friend may see, so rows hidden from them are never read.
 */

export function highlightSources(
	ctx: QueryCtx,
	friends: Doc<"users">[],
	{ before }: TimeCursor
) {
	return friends.flatMap((friend) =>
		(["friends", "public"] as const).map((visibility) =>
			ctx.db
				.query("highlights")
				.withIndex("by_userId_visibility_savedAt", (q) =>
					q
						.eq("userId", friend._id)
						.eq("visibility", visibility)
						.lte("savedAt", before)
				)
				.order("desc")
		)
	);
}

/** The same for bookmarks, whose audience can follow a setting. */
export function bookmarkSources(
	ctx: QueryCtx,
	friends: Doc<"users">[],
	{ before }: TimeCursor
) {
	return friends.flatMap((friend) =>
		visibleLevels(friend, "friend").map((level) =>
			ctx.db
				.query("bookmarks")
				.withIndex("by_userId_visibility_savedAt", (q) =>
					q
						.eq("userId", friend._id)
						.eq("visibility", level)
						.lte("savedAt", before)
				)
				.order("desc")
		)
	);
}
