const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/**
 * One or two letters to stand in for a photo: the first of the first and last
 * words, or the first two of a single word. Counts what people see as one
 * character, so names in any script work.
 */
export function initials(name: string, length: 1 | 2 = 2): string {
	const words = name.trim().split(/\s+/);
	const lettersOf = (word = "") =>
		Array.from(segmenter.segment(word), ({ segment }) => segment);
	const first = lettersOf(words[0]);
	const second = words.length > 1 ? lettersOf(words.at(-1))[0] : first[1];
	const letters = [first[0] ?? "?", second ?? ""].slice(0, length);
	return letters.join("").toLocaleUpperCase();
}
