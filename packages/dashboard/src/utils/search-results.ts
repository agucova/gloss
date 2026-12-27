import { getDomain, passageHref, safeHref, titleFromUrl } from "./page-url";

export type SearchKind = "highlight" | "bookmark" | "comment";

/** The parts of a `search.search` row the homepage shows. */
export interface SearchRow {
	entityType: string;
	entityId: string;
	content: string;
	url: string | null;
	userId: string;
	user?: { name: string } | null;
	highlightText?: string;
}

export interface SearchHit {
	id: string;
	kind: SearchKind;
	text: string;
	/** Passage a comment is about. */
	context?: string;
	href: string;
	domain: string;
	/** Author, when it isn't the reader. */
	author?: string;
	personId?: string;
}

function isKind(value: string): value is SearchKind {
	return value === "highlight" || value === "bookmark" || value === "comment";
}

/** Rows with nowhere to go are dropped rather than rendered as dead links. */
export function toSearchHits(
	rows: readonly SearchRow[],
	readerId: string | undefined
): SearchHit[] {
	const hits: SearchHit[] = [];
	for (const row of rows) {
		if (!row.url || !isKind(row.entityType)) continue;
		const passage =
			row.entityType === "highlight" ? row.content : row.highlightText;
		const href = passage ? passageHref(row.url, passage) : safeHref(row.url);
		if (!href) continue;
		const own = row.userId === readerId;
		hits.push({
			id: `${row.entityType}-${row.entityId}`,
			kind: row.entityType,
			text:
				row.entityType === "bookmark" && row.content === row.url
					? titleFromUrl(row.url)
					: row.content,
			context: row.entityType === "comment" ? row.highlightText : undefined,
			href,
			domain: getDomain(row.url),
			author: own ? undefined : (row.user?.name ?? undefined),
			personId: own ? undefined : row.userId,
		});
	}
	return hits;
}

/** Next option for an arrow key; wraps, and starts at either end from none. */
export function moveActive(
	current: number,
	delta: 1 | -1,
	count: number
): number {
	if (count === 0) return -1;
	if (current < 0) return delta === 1 ? 0 : count - 1;
	return (current + delta + count) % count;
}
