/** Hues kept apart from each other and from the yellow of your own marks. */
const HUES = [45, 15, 165, 200, 300, 340, 135, 260];

/** Yellow of the reader's own marks, as in the extension. */
export const OWN_HUE = 95;

/** Stable hue for a person. */
export function personHue(personId = ""): number {
	let hash = 0;
	for (const char of personId) {
		hash = Math.trunc(hash * 31 + (char.codePointAt(0) ?? 0)) % 1_000_003;
	}
	return HUES[hash % HUES.length] as number;
}

/** Hues for people shown together, moved on where two would match. */
export function distinctHues(
	personIds: readonly (string | undefined)[]
): Map<string | undefined, number> {
	const hues = new Map<string | undefined, number>();
	for (const id of personIds) {
		if (hues.has(id)) continue;
		const taken = new Set(hues.values());
		const start = HUES.indexOf(personHue(id));
		const free = HUES.map(
			(_, offset) => HUES[(start + offset) % HUES.length] as number
		).find((hue) => !taken.has(hue));
		hues.set(id, free ?? personHue(id));
	}
	return hues;
}
