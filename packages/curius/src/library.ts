import type { CuriusApi } from "./client";
import type { CuriusBookmark } from "./schemas";

import { parseEach } from "./client";
import { CuriusError } from "./errors";
import { highlightSchema } from "./schemas";

/** A saved link in the form Gloss imports it. */
export interface ImportLink {
	url: string;
	title?: string;
	description?: string;
	note?: string;
	favorite: boolean;
	toRead: boolean;
	savedAt?: number;
	highlights: Array<{
		externalId: string;
		rawHighlight: string;
		/** Curius no longer returns the text around a highlight. */
		leftContext: string;
		rightContext: string;
		createdAt?: number;
	}>;
}

export interface CuriusLibrary {
	links: ImportLink[];
	/** Links Curius says the account has, for comparison. */
	expected: number;
	/** Links, highlights, notes, tags and comments we had to leave behind. */
	dropped: number;
}

/** Stops a server that ignores `page` from being asked forever. */
const MAX_PAGES = 1000;

/**
 * Read an account's whole library.
 *
 * The list endpoints give no total, so the result is checked against the
 * search index. A link found only there is still imported, without
 * highlights.
 */
export async function readLibrary(
	client: CuriusApi,
	userId: string,
	onProgress: (linksRead: number) => void = () => {}
): Promise<CuriusLibrary> {
	const links = new Map<string, ImportLink>();
	let dropped = 0;

	for (const filter of [undefined, "toRead"] as const) {
		const seen = new Set<string>();
		for (let page = 0; ; page++) {
			if (page === MAX_PAGES) {
				throw new CuriusError(
					"unexpected_response",
					"Curius returned an endless list of links"
				);
			}
			const result = await client.getBookmarks(userId, page, filter);
			if (result.received === 0) break;
			dropped += result.dropped;
			const known = seen.size;
			for (const bookmark of result.items) {
				seen.add(bookmark.link.id);
				if (links.has(bookmark.link.id)) continue;
				const shaped = toImportLink(bookmark, filter === "toRead");
				dropped += shaped.dropped;
				links.set(bookmark.link.id, shaped.link);
			}
			onProgress(links.size);
			// The same page again: the server ignored `page`.
			if (result.items.length > 0 && seen.size === known) break;
		}
	}

	const index = await client.getSearchIndex(userId);
	dropped += index.dropped;
	for (const entry of index.items) {
		if (links.has(entry.id)) continue;
		links.set(entry.id, {
			url: entry.url,
			title: entry.title || undefined,
			description: entry.snippet || undefined,
			favorite: false,
			toRead: false,
			highlights: [],
		});
	}
	return { links: [...links.values()], expected: index.received, dropped };
}

export function toImportLink(
	bookmark: CuriusBookmark,
	fromToReadList = false
): { link: ImportLink; dropped: number } {
	const highlights = parseEach(highlightSchema, bookmark.highlights);
	const notes = [bookmark.note, ...bookmark.notes.map(textOf)];
	const unreadableNotes = bookmark.notes.filter((note) => !textOf(note));
	const comments = highlights.items.reduce(
		(total, highlight) => total + highlight.comments.length,
		0
	);
	return {
		link: {
			url: bookmark.link.url,
			title: bookmark.link.title || undefined,
			description: bookmark.link.snippet || undefined,
			// `note` may repeat an entry of `notes`.
			note: [...new Set(notes.filter(Boolean))].join("\n\n") || undefined,
			favorite: bookmark.isFavorite ?? false,
			toRead: bookmark.isToRead ?? fromToReadList,
			savedAt: toTimestamp(bookmark.createdAt),
			highlights: highlights.items.map((highlight) => ({
				externalId: highlight.id,
				rawHighlight: highlight.text,
				leftContext: "",
				rightContext: "",
				createdAt: toTimestamp(highlight.createdAt),
			})),
		},
		dropped:
			highlights.dropped +
			unreadableNotes.length +
			bookmark.tags.length +
			comments,
	};
}

/** Note objects were only ever seen empty, so accept the likely spellings. */
function textOf(note: unknown): string | undefined {
	if (typeof note === "string") return note;
	if (typeof note !== "object" || note === null) return undefined;
	const { text, content, note: inner } = note as Record<string, unknown>;
	return [text, content, inner].find(
		(value): value is string => typeof value === "string" && value !== ""
	);
}

function toTimestamp(value: string | null | undefined): number | undefined {
	const timestamp = value ? Date.parse(value) : Number.NaN;
	return Number.isNaN(timestamp) ? undefined : timestamp;
}
