import type { Person, StreamItem } from "../types";

import { getDomain, pageKey, titleFromUrl } from "./page-url";

export interface PageHighlight {
	id: string;
	text: string;
	user: Person | null;
}

export interface PageGroup {
	key: string;
	url: string;
	title: string;
	domain: string;
	/** Most recent activity on the page. */
	time: number;
	highlights: PageHighlight[];
	/** Friends who saved the page without highlighting it. */
	savers: Person[];
}

/**
 * Turn a time-ordered stream into pages.
 *
 * What friends surface is pages, not events: three people marking up one essay
 * is a single, stronger recommendation, so it becomes one entry holding every
 * passage. Groups keep the position of their most recent item.
 *
 * People are the same only if their ids are. A shared name proves nothing, so
 * matching someone across Gloss and Curius has to happen before this.
 */
export function groupByPage(items: readonly StreamItem[]): PageGroup[] {
	const groups = new Map<string, PageGroup>();
	const titled = new Set<string>();

	for (const item of items) {
		const key = pageKey(item.url);
		let group = groups.get(key);
		if (!group) {
			group = {
				key,
				url: item.url,
				title: titleFromUrl(item.url),
				domain: getDomain(item.url),
				time: item.savedAt,
				highlights: [],
				savers: [],
			};
			groups.set(key, group);
		}
		group.time = Math.max(group.time, item.savedAt);
		if (item.title && !titled.has(key)) {
			group.title = item.title;
			titled.add(key);
		}

		if (item.kind === "highlight" && item.text) {
			const { text, user } = item;
			const isKnown = group.highlights.some(
				(h) => h.text === text && h.user?._id === user?._id
			);
			if (!isKnown) group.highlights.push({ id: item._id, text, user });
		} else if (item.user) {
			const { user } = item;
			if (!group.savers.some((s) => s._id === user._id)) {
				group.savers.push(user);
			}
		}
	}

	return [...groups.values()]
		.map((group) => ({
			...group,
			savers: group.savers.filter(
				(s) => !group.highlights.some((h) => h.user?._id === s._id)
			),
		}))
		.toSorted((a, b) => b.time - a.time);
}

/** "Eve", "Eve and Bob", "Eve, Bob and 2 others". */
export function listNames(names: readonly string[]): string {
	if (names.length <= 1) return names[0] ?? "Someone";
	if (names.length === 2) return `${names[0]} and ${names[1]}`;
	if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]}`;
	return `${names[0]}, ${names[1]} and ${names.length - 2} others`;
}
