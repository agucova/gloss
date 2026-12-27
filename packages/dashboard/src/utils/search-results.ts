import type { Person } from "../types";

import { isSamePassage } from "./group-by-page";
import {
	getDomain,
	pageKey,
	passageHref,
	safeHref,
	titleFromUrl,
} from "./page-url";

export type SearchKind = "highlight" | "bookmark" | "comment";

/** The parts of a `search.search` row that results show. */
export interface SearchRow {
	entityType: string;
	entityId: string;
	content: string;
	title?: string;
	url: string | null;
	userId: string;
	user?: Person | null;
	highlightText?: string;
}

export interface SearchHit {
	id: string;
	kind: SearchKind;
	text: string;
	href: string;
	url: string;
	title: string;
	domain: string;
	isOwn: boolean;
	person: Person | undefined;
}

/** A passage split around the word every row is lined up on. */
export interface Line {
	hit: SearchHit;
	/** How many others marked the same words, who share its row. */
	others: number;
	before: string;
	match: string;
	after: string;
}

export interface PageHit {
	hit: SearchHit;
	others: number;
}

export interface PageResult {
	key: string;
	href: string;
	title: string;
	domain: string;
	/** Names of friends who saved the page itself. */
	savedBy: string[];
	hits: PageHit[];
}

export interface SearchResultGroups {
	lines: Line[];
	pages: PageResult[];
}

function isKind(value: string): value is SearchKind {
	return value === "highlight" || value === "bookmark" || value === "comment";
}

/** Rows with nowhere to go are dropped rather than rendered as dead links. */
export function toSearchHits(
	rows: readonly SearchRow[],
	readerId: string | undefined
): SearchHit[] {
	return rows.flatMap((row): SearchHit[] => {
		const { url, entityType: kind } = row;
		if (!url || !isKind(kind)) return [];
		const passage = kind === "highlight" ? row.content : row.highlightText;
		const href = passage ? passageHref(url, passage) : safeHref(url);
		if (!href) return [];
		const named = kind === "bookmark" ? row.content : row.title;
		return [
			{
				id: `${kind}-${row.entityId}`,
				kind,
				text: row.content.replaceAll(/\s+/g, " ").trim(),
				href,
				url,
				title: named && named !== url ? named : titleFromUrl(url),
				domain: getDomain(url),
				isOwn: row.userId === readerId,
				person: row.user ?? undefined,
			},
		];
	});
}

export function searchWords(typed: string): string[] {
	return typed.trim().split(/\s+/).filter(Boolean);
}

/** Finds words that start with any of these. */
function wordPattern(words: readonly string[]): RegExp | undefined {
	if (words.length === 0) return undefined;
	const any = words
		.toSorted((a, b) => b.length - a.length)
		.map((word) => word.replaceAll(/[$()*+.?[\\\]^{|}]/g, String.raw`\$&`))
		.join("|");
	// Without this, a search for "art" would mark the middle of "heart". Scripts
	// without spaces between words have no such starts, so they match anywhere.
	return new RegExp(String.raw`(?<![\p{Script=Latin}\p{N}])(?:${any})`, "giu");
}

/** Pieces of a text, in order, with those that match what was typed. */
export function markMatches(
	text: string,
	words: readonly string[]
): { text: string; isMatch: boolean }[] {
	const pattern = wordPattern(words);
	const pieces: { text: string; isMatch: boolean }[] = [];
	let end = 0;
	for (const found of pattern ? text.matchAll(pattern) : []) {
		if (found.index > end) {
			pieces.push({ text: text.slice(end, found.index), isMatch: false });
		}
		end = found.index + found[0].length;
		pieces.push({ text: found[0], isMatch: true });
	}
	if (end < text.length) {
		pieces.push({ text: text.slice(end), isMatch: false });
	}
	return pieces;
}

function lineUp(hit: SearchHit, word: string): Line | undefined {
	const found = wordPattern([word])?.exec(hit.text);
	if (!found) return undefined;
	const end = found.index + found[0].length;
	return {
		hit,
		others: 0,
		before: hit.text.slice(0, found.index),
		match: found[0],
		after: hit.text.slice(end),
	};
}

/** One row for a passage several people marked, as the reader's if it is. */
function joinSame<T extends { hit: SearchHit; others: number }>(
	rows: readonly T[]
): T[] {
	const joined: T[] = [];
	for (const row of rows) {
		const index = joined.findIndex(
			({ hit }) =>
				hit.kind === "highlight" &&
				row.hit.kind === "highlight" &&
				pageKey(hit.url) === pageKey(row.hit.url) &&
				isSamePassage(hit.text, row.hit.text)
		);
		const same = joined[index];
		if (!same) {
			joined.push(row);
			continue;
		}
		const shown = row.hit.isOwn ? row : same;
		joined[index] = { ...shown, others: same.others + 1 };
	}
	return joined;
}

/** Rows lined up on the last word typed that at least two passages have. */
function findLines(hits: readonly SearchHit[], words: readonly string[]) {
	for (const word of words.toReversed()) {
		const found = hits.flatMap((hit) =>
			hit.kind === "highlight" ? (lineUp(hit, word) ?? []) : []
		);
		const lines = joinSame(found);
		if (lines.length > 1) {
			return { lines, linedUp: new Set(found.map(({ hit }) => hit)) };
		}
	}
	return { lines: [], linedUp: new Set<SearchHit>() };
}

/**
 * Passages lined up on a word typed, and everything else by page. One passage
 * has nothing to line up with, so it goes with its page.
 */
export function arrangeResults(
	hits: readonly SearchHit[],
	typed: string
): SearchResultGroups {
	const { lines, linedUp } = findLines(hits, searchWords(typed));

	const pages = new Map<string, PageResult>();
	for (const hit of hits) {
		if (linedUp.has(hit)) continue;
		const key = pageKey(hit.url);
		const page = pages.get(key) ?? {
			key,
			href: safeHref(hit.url) ?? hit.href,
			title: hit.title,
			domain: hit.domain,
			savedBy: [],
			hits: [],
		};
		pages.set(key, page);
		// A saved page's text is its title, which is already the heading.
		if (hit.kind === "bookmark") {
			page.title = hit.title;
			if (!hit.isOwn && hit.person) page.savedBy.push(hit.person.name);
		} else {
			page.hits.push({ hit, others: 0 });
		}
	}
	return {
		lines,
		pages: [...pages.values()].map((page) => ({
			...page,
			hits: joinSame(page.hits),
		})),
	};
}
