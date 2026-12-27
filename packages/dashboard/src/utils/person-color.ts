/**
 * Which of the ten colors a person has. The colors themselves are in
 * `palette.css`: `--person-N` in Gloss, `--person-page-N` on web pages.
 *
 * Colors repeat after ten people, so one is never the only sign of who it is.
 */

export const PERSON_COLORS = 10;

/** How to name someone here: by Gloss account, if they have one. */
export function personKey(person: {
	glossId?: string | null;
	curiusId?: string | null;
}): string | undefined {
	if (person.glossId) return person.glossId;
	return person.curiusId ? `curius:${person.curiusId}` : undefined;
}

/** Always the same number, from 0 to 9, for the same person. */
export function personColor(id = ""): number {
	let hash = 0;
	for (const character of id) {
		hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 1_000_003;
	}
	return hash % PERSON_COLORS;
}

/** Colors for people shown together, moved along where two would match. */
export function personColors(
	ids: Iterable<string | undefined>
): Map<string | undefined, number> {
	const colors = new Map<string | undefined, number>();
	for (const id of ids) {
		if (colors.has(id)) continue;
		const taken = new Set(colors.values());
		let color = personColor(id);
		if (taken.size < PERSON_COLORS) {
			while (taken.has(color)) color = (color + 1) % PERSON_COLORS;
		}
		colors.set(id, color);
	}
	return colors;
}

/** Sets `--c`, which faces and underlines are drawn in. */
export function personStyle(color: number | "you"): { "--c": string } {
	return { "--c": `var(--person-${color})` };
}
