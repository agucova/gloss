/**
 * Find the text a selector describes in a snapshot of the page.
 */

import search from "approx-string-match";

import type { TextIndex } from "./text-index";
import type {
	AnchorMethod,
	AnnotationSelector,
	TextMatch,
	TextSegment,
} from "./types";

import { foldText } from "./text-index";

/** Matches at or above this are not worth looking for a better one. */
export const CONFIDENT = 0.75;

/** Quotes shorter than this say too little to be placed without context. */
const SHORT_QUOTE = 12;
/** Quotes shorter than this match unrelated text once errors are allowed. */
const MIN_FUZZY_QUOTE = 16;
const MAX_FUZZY_ERRORS = 32;
const MAX_OCCURRENCES = 1000;
const EDGE_LENGTH = 32;
const FUZZY_WINDOW = 20_000;

export interface AnchorOptions {
	/**
	 * Accept only an exact quote whose surroundings also match.
	 *
	 * While a page is still loading, the only copy of a quote may be one in
	 * its navigation or a teaser. Strict matching waits for the right one.
	 */
	strict?: boolean;
}

function commonSuffix(a: string, b: string): number {
	const limit = Math.min(a.length, b.length);
	let length = 0;
	while (length < limit && a.at(-1 - length) === b.at(-1 - length)) length++;
	return length;
}

function commonPrefix(a: string, b: string): number {
	const limit = Math.min(a.length, b.length);
	let length = 0;
	while (length < limit && a[length] === b[length]) length++;
	return length;
}

interface Query {
	text: string;
	quote: string;
	prefix: string;
	suffix: string;
	/** Folded offset the quote used to be at. */
	hint: number | undefined;
}

interface Candidate {
	start: number;
	end: number;
	/** How much of the stored context surrounds it: 0–1, null if none. */
	context: number | null;
	errors: number;
}

function candidate(
	{ text, prefix, suffix }: Query,
	start: number,
	end: number,
	errors = 0
): Candidate {
	const total = prefix.length + suffix.length;
	const before = text.slice(Math.max(0, start - prefix.length), start);
	const after = text.slice(end, end + suffix.length);
	return {
		start,
		end,
		errors,
		context:
			total === 0
				? null
				: (commonSuffix(before, prefix) + commonPrefix(after, suffix)) / total,
	};
}

/** Best candidate by errors and context, then by distance from the hint. */
function pickBest(
	candidates: Candidate[],
	hint: number | undefined
): Candidate | null {
	let best: Candidate | null = null;
	let bestScore = Number.NEGATIVE_INFINITY;
	for (const option of candidates) {
		const length = Math.max(1, option.end - option.start);
		const distance = hint === undefined ? 0 : Math.abs(option.start - hint);
		const score =
			(option.context ?? 0) -
			(option.errors / length) * 4 -
			// Only ever breaks ties: at most 0.01 however far away.
			0.01 * (distance / (distance + 5000));
		if (score > bestScore) {
			best = option;
			bestScore = score;
		}
	}
	return best;
}

function findExact(
	query: Query,
	quote = query.quote
): (Candidate & { occurrences: number }) | null {
	const candidates: Candidate[] = [];
	let start = query.text.indexOf(quote);
	while (start !== -1 && candidates.length < MAX_OCCURRENCES) {
		candidates.push(candidate(query, start, start + quote.length));
		start = query.text.indexOf(quote, start + 1);
	}
	const best = pickBest(candidates, query.hint);
	return best && { ...best, occurrences: candidates.length };
}

/**
 * Match a long quote by its two ends, tolerating edits in between that are
 * too large for approximate matching, such as an inserted sentence.
 */
function findByEdges(query: Query): Candidate | null {
	const { quote, text } = query;
	if (quote.length < EDGE_LENGTH * 3) return null;
	const head = findExact({ ...query, suffix: "" }, quote.slice(0, EDGE_LENGTH));
	if (!head) return null;
	const tailStart = text.indexOf(quote.slice(-EDGE_LENGTH), head.end);
	if (tailStart === -1) return null;
	const end = tailStart + EDGE_LENGTH;
	const length = end - head.start;
	if (length < quote.length * 0.7 || length > quote.length * 1.4) return null;
	return candidate(query, head.start, end, Math.abs(length - quote.length));
}

function findFuzzy(query: Query): Candidate | null {
	const { quote, text, hint } = query;
	if (quote.length < MIN_FUZZY_QUOTE) return null;
	const maxErrors = Math.min(MAX_FUZZY_ERRORS, Math.floor(quote.length * 0.15));

	const searchWithin = (from: number, to: number): Candidate | null =>
		pickBest(
			search(text.slice(from, to), quote, maxErrors).map((match) =>
				candidate(query, match.start + from, match.end + from, match.errors)
			),
			hint
		);

	if (hint !== undefined) {
		const nearby = searchWithin(
			Math.max(0, hint - FUZZY_WINDOW),
			hint + quote.length + FUZZY_WINDOW
		);
		if (nearby) return nearby;
	}
	return searchWithin(0, text.length);
}

function rangeOver(first: TextSegment, last: TextSegment): Range {
	const range = document.createRange();
	range.setStart(first.node, first.start);
	range.setEnd(last.node, last.end);
	return range;
}

function toMatch(
	index: TextIndex,
	{ start, end, errors, context }: Candidate,
	method: AnchorMethod
): TextMatch | null {
	const raw = index.toRaw(start, end);
	const all = index.segments(raw.start, raw.end);
	const first = all[0];
	if (!first) return null;

	// A range cannot cross a shadow boundary; the part in the first tree is
	// still worth showing.
	const root = first.node.getRootNode();
	const segments = all.filter(({ node }) => node.getRootNode() === root);
	const last = segments.at(-1) ?? first;

	const range = rangeOver(first, last);
	const parts: Range[] = [];
	let partStart = first;
	for (const [i, segment] of segments.entries()) {
		const next = segments[i + 1];
		if (next && !next.afterAside) continue;
		parts.push(rangeOver(partStart, segment));
		if (next) partStart = next;
	}

	const similarity = Math.max(0, 1 - errors / (end - start));
	const certainty =
		method === "position" ? 1 : context === null ? 0.8 : 0.5 + 0.5 * context;
	return { range, parts, segments, method, confidence: certainty * similarity };
}

/** Matches in hidden text give way to any later match in the open. */
const ASIDE_CONFIDENCE = 0.5;

/**
 * Locate a selector's text, or return null when nothing on the page is a
 * good enough match.
 */
export function anchor(
	selector: AnnotationSelector,
	index: TextIndex,
	options: AnchorOptions = {}
): TextMatch | null {
	const visible = toQuery(selector, index);
	if (visible.quote.length === 0) return null;
	const match = matchExact(visible, index, options);
	if (match) return match;

	const { complete } = index;
	const aside =
		complete && matchExact(toQuery(selector, complete), complete, options);
	if (aside) {
		const element = aside.range.startContainer.parentElement;
		// Until the page settles, wait for a copy that can be seen.
		if (!options.strict || element?.checkVisibility()) {
			return { ...aside, confidence: ASIDE_CONFIDENCE };
		}
	}
	// An exact match that was turned down means the quote says too little.
	if (options.strict || findExact(visible)) return null;

	const close = findByEdges(visible) ?? findFuzzy(visible);
	return close && toMatch(index, close, "fuzzy");
}

function toQuery(selector: AnnotationSelector, index: TextIndex): Query {
	return {
		text: index.folded,
		quote: foldText(selector.quote.exact),
		prefix: foldText(selector.quote.prefix),
		suffix: foldText(selector.quote.suffix),
		hint: selector.position && index.toFolded(selector.position.start),
	};
}

function matchExact(
	query: Query,
	index: TextIndex,
	options: AnchorOptions
): TextMatch | null {
	const { quote } = query;

	// Unchanged pages: the text is exactly where it was.
	if (query.hint !== undefined && query.text.startsWith(quote, query.hint)) {
		const same = candidate(query, query.hint, query.hint + quote.length);
		if (same.context === null || same.context === 1) {
			return toMatch(index, same, "position");
		}
	}

	const exact = findExact(query);
	if (!exact) return null;
	const isShort = quote.length < SHORT_QUOTE;
	let acceptable: boolean;
	if (exact.context === null) {
		// Nothing tells repeats apart. A long quote is probably the same
		// passage shown twice; a short one is probably a common phrase.
		acceptable =
			exact.occurrences === 1 ||
			query.hint !== undefined ||
			!(options.strict || isShort);
	} else {
		const lenient = isShort ? 0.25 : 0;
		acceptable = exact.context >= (options.strict ? 0.5 : lenient);
	}
	return acceptable ? toMatch(index, exact, "quote") : null;
}
