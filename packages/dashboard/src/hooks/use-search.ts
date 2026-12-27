import { useQuery } from "convex/react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { api } from "../../../../convex/_generated/api";
import {
	type SearchHit,
	type SearchRow,
	toSearchHits,
} from "../utils/search-results";

const DEBOUNCE_MS = 150;
const LIMIT = 40;

function useDebounced(value: string): string {
	const [debounced, setDebounced] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setDebounced(value), DEBOUNCE_MS);
		return () => clearTimeout(timer);
	}, [value]);
	return useDeferredValue(value === "" ? "" : debounced);
}

interface SearchState {
	hits: SearchHit[];
	/** The query `hits` answer, which lags behind what is typed. */
	query: string | undefined;
	/** Whether they have every word. Otherwise they are only the closest. */
	isComplete: boolean;
}

export function useSearch(
	typed: string,
	{
		readerId,
		mine,
		enabled,
	}: { readerId: string | undefined; mine: boolean; enabled: boolean }
): SearchState {
	const query = useDebounced(typed);
	const data = useQuery(
		api.search.search,
		enabled && query ? { q: query, limit: LIMIT, mine } : "skip"
	);
	// Keep the previous answer up while the next one loads.
	const [settled, setSettled] = useState<{
		query: string;
		rows: SearchRow[];
		complete: boolean;
	} | null>(null);
	if (data && query && settled?.rows !== data.results) {
		setSettled({ query, rows: data.results, complete: data.complete });
	}
	const hits = useMemo(
		() => (settled ? toSearchHits(settled.rows, readerId) : []),
		[settled, readerId]
	);
	return { hits, query: settled?.query, isComplete: settled?.complete ?? true };
}
