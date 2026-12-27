import { useQuery } from "convex/react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { api } from "../../../../convex/_generated/api";
import {
	type SearchHit,
	type SearchRow,
	toSearchHits,
} from "../utils/search-results";

const DEBOUNCE_MS = 150;
const LIMIT = 20;

function useDebounced(value: string): string {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [value]);
	return useDeferredValue(value === "" ? "" : debounced);
}

/**
 * Results for what is typed. `upToDate` is false while `hits` still answer an
 * earlier query.
 */
export function useSearch(
	typed: string,
	readerId: string | undefined,
	enabled: boolean
): { hits: SearchHit[]; upToDate: boolean } {
	const query = useDebounced(typed);
	const data = useQuery(
		api.search.search,
		enabled && query ? { q: query, limit: LIMIT } : "skip"
	);
	// Keep the previous answer up while the next one loads.
	const [settled, setSettled] = useState<{
		query: string;
		rows: SearchRow[];
	} | null>(null);
	if (data && query && settled?.rows !== data.results) {
		setSettled({ query, rows: data.results });
	}
	const hits = useMemo(
		() => (typed && settled ? toSearchHits(settled.rows, readerId) : []),
		[typed, settled, readerId]
	);
	const upToDate = settled?.query === typed;

	return { hits, upToDate };
}
