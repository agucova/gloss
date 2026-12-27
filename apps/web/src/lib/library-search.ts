/** What the library's addresses can hold, so that a filtered list has a link. */

export interface LibrarySearch {
	/** By name, since a merged and restored tag comes back with a new id. */
	tag?: string;
	friends?: true;
}

export interface ReadLaterSearch {
	tag?: string;
	oldest?: true;
}

function readTag(value: unknown): string | undefined {
	// The router reads an address such as `?tag=2024` as a number.
	const tag = typeof value === "number" ? String(value) : value;
	return typeof tag === "string" && tag ? tag : undefined;
}

export function readLibrarySearch(
	search: Record<string, unknown>
): LibrarySearch {
	return {
		tag: readTag(search.tag),
		friends: search.friends === true || undefined,
	};
}

export function readReadLaterSearch(
	search: Record<string, unknown>
): ReadLaterSearch {
	return {
		tag: readTag(search.tag),
		oldest: search.oldest === true || undefined,
	};
}
