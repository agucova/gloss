import { useSyncExternalStore } from "react";

/**
 * What is typed in the search field. The field is in the header and the results
 * are in the page, so it is kept outside both.
 */
let current = "";
const listeners = new Set<() => void>();

export function setSearchText(text: string): void {
	current = text;
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

export function useSearchText(): [string, (text: string) => void] {
	return [useSyncExternalStore(subscribe, () => current), setSearchText];
}
