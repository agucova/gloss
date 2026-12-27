/**
 * Who marked what on a page: each person's color, and which line their
 * underline is drawn on where people marked the same words.
 */

import type { HighlightManager } from "@gloss/anchoring";

import { personColors, personStyle } from "@gloss/dashboard/utils/person-color";

import type { Comment } from "../utils/messages";

import { detailsOf, isUnsaved } from "./session";
import { comments, currentUserId, people, setPeople } from "./store";

/** More than two underlines can't be told apart, so the rest have none. */
const LINES = ["a", "b"] as const;

export interface Marked {
	id: string;
	personId: string;
	range: Range;
}

function overlap(a: Range, b: Range): boolean {
	if (a.startContainer.getRootNode() !== b.startContainer.getRootNode()) {
		return false;
	}
	return (
		a.compareBoundaryPoints(Range.START_TO_END, b) > 0 &&
		a.compareBoundaryPoints(Range.END_TO_START, b) < 0
	);
}

/**
 * The style of each friend's highlight.
 *
 * @param marked in reading order, without the reader's own
 */
export function chooseStyles(
	marked: Marked[],
	colorOf: (personId: string) => number
): Map<string, string> {
	const styles = new Map<string, string>();
	let open: (Marked & { line: number })[] = [];
	for (const item of marked) {
		open = open.filter(({ range }) => overlap(range, item.range));
		const taken = new Set(
			open
				.filter(({ personId }) => personId !== item.personId)
				.map(({ line }) => line)
		);
		let line = 0;
		while (taken.has(line)) line++;
		open.push({ ...item, line });
		const name = LINES[line];
		styles.set(
			item.id,
			name ? `friend-${colorOf(item.personId)}-${name}` : "friend-more"
		);
	}
	return styles;
}

/** Bring colors and underlines in line with what is on the page now. */
export function arrangePeople(manager: HighlightManager): void {
	const isFriend = (id: string | undefined) => id && id !== currentUserId();
	const marked = manager.getPlaced().flatMap(({ highlight, range }) => {
		const { personId, userId } = detailsOf(highlight);
		return !isUnsaved(highlight.id) && isFriend(userId ?? personId)
			? [{ id: highlight.id, personId, range }]
			: [];
	});
	const authors = [...comments().values()]
		.flatMap((notes: Comment[] | null) => notes ?? [])
		.map(({ authorId }) => authorId)
		.filter(isFriend);
	// In an order of their own, so that a color doesn't depend on what loads
	// first. Those with an underline choose before those who only commented.
	const colors = personColors([
		...marked.map(({ personId }) => personId).toSorted(),
		...authors.toSorted(),
	]);
	const known = people();
	if (
		known.size !== colors.size ||
		[...colors].some(([id, color]) => known.get(id) !== color)
	) {
		setPeople(colors);
	}
	const styles = chooseStyles(marked, (id) => colors.get(id) ?? 0);
	for (const [id, style] of styles) manager.setStyle(id, style);
}

/** Sets `--c` to someone's color, inside Gloss's own panels. */
export function styleOf(personId: string | undefined): { "--c": string } {
	return personStyle(
		personId === currentUserId() ? "you" : (people().get(personId) ?? 0)
	);
}

/** The same directly on a page, which may be light or dark. */
export function pageStyleOf(personId: string | undefined): { "--c": string } {
	const color = people().get(personId);
	return {
		"--c": `var(--person-${color === undefined ? "you" : `page-${color}`})`,
	};
}
