import type { FirstComment, Person, StreamItem } from "../types";

import { getDomain, pageKey, titleFromUrl } from "./page-url";

export interface Passage {
	id: string;
	text: string;
	/** Everyone who marked it. Whoever wrote `comment` is first. */
	people: Person[];
	comment?: FirstComment;
	commentCount: number;
}

export interface PageGroup {
	key: string;
	url: string;
	title: string;
	domain: string;
	/** Most recent activity on the page. */
	time: number;
	/** Most friends first. */
	passages: Passage[];
	markers: Person[];
	/** Friends who saved the page without marking it. */
	savers: Person[];
}

/** Shorter passages have to be the same, or "the" would match everything. */
const MIN_OVERLAP = 24;

const normalize = (text: string) =>
	text.replaceAll(/\s+/g, " ").trim().toLowerCase();

/** Two people rarely select exactly the same words of the same sentence. */
export function isSamePassage(a: string, b: string): boolean {
	const [short = "", long = ""] = [normalize(a), normalize(b)].toSorted(
		(x, y) => x.length - y.length
	);
	if (short === long) return true;
	return (
		short.length >= MIN_OVERLAP &&
		short.length * 2 >= long.length &&
		long.includes(short)
	);
}

function addPerson(people: Person[], person: Person | null) {
	if (person && !people.some(({ _id }) => _id === person._id)) {
		people.push(person);
	}
}

/** The comment is shown under the first name, so it has to be theirs. */
function putAuthorFirst(passage: Passage): Passage {
	const authorId = passage.comment?.author._id;
	const isAuthor = (person: Person) => person._id === authorId;
	return {
		...passage,
		people: passage.people.toSorted(
			(a, b) => Number(isAuthor(b)) - Number(isAuthor(a))
		),
	};
}

/**
 * Turn a time-ordered stream into pages.
 *
 * What friends surface is pages, not events: three people marking up one essay
 * is a single, stronger recommendation, so it becomes one entry holding every
 * passage.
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
				passages: [],
				markers: [],
				savers: [],
			};
			groups.set(key, group);
		}
		group.time = Math.max(group.time, item.savedAt);
		if (item.title && !titled.has(key)) {
			group.title = item.title;
			titled.add(key);
		}

		const { text } = item;
		if (item.kind !== "highlight" || !text) {
			addPerson(group.savers, item.user);
			continue;
		}
		addPerson(group.markers, item.user);
		let passage = group.passages.find((p) => isSamePassage(p.text, text));
		if (!passage) {
			passage = { id: item._id, text, people: [], commentCount: 0 };
			group.passages.push(passage);
		}
		addPerson(passage.people, item.user);
		passage.comment ??= item.comment;
		passage.commentCount += item.commentCount ?? 0;
	}

	return [...groups.values()]
		.map((group) => ({
			...group,
			passages: group.passages
				.map(putAuthorFirst)
				.toSorted((a, b) => b.people.length - a.people.length),
			savers: group.savers.filter(
				(s) => !group.markers.some((m) => m._id === s._id)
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
