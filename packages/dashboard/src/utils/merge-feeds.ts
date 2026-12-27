import type { StreamItem } from "../types";

/** Highlight and bookmark ids come from separate sequences in Curius. */
function curiusKey(item: StreamItem): string | undefined {
	return item.externalId ? `${item.kind}:${item.externalId}` : undefined;
}

/**
 * Add what friends did on Curius to their Gloss activity, newest first. Once a
 * friend imports their library both copies exist; the Gloss one is kept because
 * it leads to a real profile.
 */
export function mergeFeeds(
	native: readonly StreamItem[],
	curius: readonly StreamItem[],
	limit: number
): StreamItem[] {
	const imported = new Set(native.map(curiusKey).filter(Boolean));
	return [...native, ...curius.filter((c) => !imported.has(curiusKey(c)))]
		.toSorted((a, b) => b.savedAt - a.savedAt)
		.slice(0, limit);
}
