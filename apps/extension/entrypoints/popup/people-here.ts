import { listNames } from "@gloss/dashboard/utils/group-by-page";

import type { PageHighlight } from "../../utils/messages";

export interface Person {
	id: string;
	name: string;
	image?: string | null;
}

interface Loaded {
	highlights: Array<{
		userId: string;
		user: { name: string; image?: string | null } | null;
	}>;
	incomplete: boolean;
}

interface OnPage {
	highlights: PageHighlight[];
	incomplete: boolean;
}

/**
 * What to say about the highlights on a page. `onPage` is null when Gloss isn't
 * running in it, and `loaded` when the server didn't answer.
 */
export function summarize(
	onPage: OnPage | null,
	loaded: Loaded | null,
	userId: string | null
) {
	const people = new Map<string, Person>();
	let own = 0;
	for (const { userId: id, user } of loaded?.highlights ?? []) {
		if (id === userId) own += 1;
		else if (user) people.set(id, { id, name: user.name, image: user.image });
	}
	const friends = [...people.values()];
	const found = onPage?.highlights.filter(({ anchored }) => anchored) ?? [];
	const target = friends.length > 0 ? found.find((h) => !h.isOwn) : found[0];
	return {
		people: friends,
		summary: describe(friends, own),
		/** What "Show them" opens, if any of it was found on the page. */
		showId: target?.id ?? null,
		needsReload: onPage === null,
		incomplete: onPage?.incomplete || loaded === null || loaded.incomplete,
	};
}

function describe(friends: Person[], own: number): string | null {
	if (friends.length > 0) {
		const names = listNames(friends.map(({ name }) => name));
		return `${names} ${friends.length === 1 ? "has" : "have"} highlights here.`;
	}
	if (own === 0) return null;
	return `You have ${own} ${own === 1 ? "highlight" : "highlights"} here.`;
}
