/** How the search field and its results, in separate parts of the page, meet. */

export const SEARCH_FIELD_ID = "gloss-search";

/**
 * Links to what was found, in order. With a query, only if they answer it
 * rather than an earlier one.
 */
export function currentResults(query?: string): HTMLElement[] {
	const results = document.querySelector<HTMLElement>("[data-search-query]");
	if (!results) return [];
	if (query !== undefined && results.dataset.searchQuery !== query) return [];
	return [...results.querySelectorAll<HTMLElement>("a[data-result]")];
}

export function focusSearchField(): void {
	document.getElementById(SEARCH_FIELD_ID)?.focus();
}
