import type { ImportLink } from "./library";

/**
 * Limits for one import call. Links alone are not enough: a few heavily
 * highlighted books would exceed what a Convex transaction may write.
 */
const MAX_LINKS = 50;
const MAX_HIGHLIGHTS = 200;

/**
 * Group links into calls within both limits. A link over the highlight limit
 * is repeated across calls; the server matches it by URL each time.
 */
export function chunkLinks(
	links: ImportLink[],
	maxLinks = MAX_LINKS,
	maxHighlights = MAX_HIGHLIGHTS
): ImportLink[][] {
	const chunks: ImportLink[][] = [];
	let current: ImportLink[] = [];
	let highlightCount = 0;

	const add = (link: ImportLink) => {
		const full =
			current.length >= maxLinks ||
			highlightCount + link.highlights.length > maxHighlights;
		if (full && current.length > 0) {
			chunks.push(current);
			current = [];
			highlightCount = 0;
		}
		current.push(link);
		highlightCount += link.highlights.length;
	};

	for (const link of links) {
		let start = 0;
		do {
			add({
				...link,
				highlights: link.highlights.slice(start, start + maxHighlights),
			});
			start += maxHighlights;
		} while (start < link.highlights.length);
	}
	if (current.length > 0) chunks.push(current);
	return chunks;
}
