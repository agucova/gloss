import type { Saved } from "@/components/cards/utils";

import { savedTime } from "@/components/cards/utils";

/**
 * Merge two newest-first lists that are each only partly loaded.
 *
 * An item older than the last one loaded from the other list may have
 * unloaded neighbours that belong above it, so it is held back until that
 * list catches up. Without this, rows appear above ones already on screen.
 */
export function mergePages<A extends Saved, B extends Saved>(
	a: { items: A[]; hasMore: boolean },
	b: { items: B[]; hasMore: boolean }
): Array<A | B> {
	const horizon = Math.max(
		a.hasMore ? oldest(a.items) : -Infinity,
		b.hasMore ? oldest(b.items) : -Infinity
	);
	return [...a.items, ...b.items]
		.filter((item) => savedTime(item) >= horizon)
		.toSorted((x, y) => savedTime(y) - savedTime(x));
}

function oldest(items: Saved[]): number {
	const last = items.at(-1);
	return last ? savedTime(last) : Infinity;
}
