/**
 * Turn a DOM range into a selector that can be stored.
 */

import type { AnnotationSelector } from "./types";

import { TextIndex } from "./text-index";
import { DescribeError } from "./types";

const CONTEXT_LENGTH = 32;

function collapse(text: string): string {
	return text.replace(/\s+/g, " ");
}

/**
 * Describe a range by its text, context and position.
 *
 * Whitespace at either end is left out, so a triple-click that spills into
 * the next paragraph's indentation describes only the paragraph.
 */
export function describe(
	range: Range,
	index: TextIndex = new TextIndex(document.body)
): AnnotationSelector {
	const selector =
		describeIn(range, index) ??
		// A margin note was selected, or text that has since been hidden.
		(index.complete && describeIn(range, index.complete));
	if (selector) return selector;
	throw new DescribeError("Range contains no readable text");
}

function describeIn(range: Range, index: TextIndex): AnnotationSelector | null {
	const from = index.offsetOf(range.startContainer, range.startOffset);
	const to = index.offsetOf(range.endContainer, range.endOffset);
	if (from === -1 || to === -1) return null;

	const foldedStart = index.toFolded(from);
	const foldedEnd = index.toFolded(to);
	if (foldedStart >= foldedEnd) return null;
	const { start, end } = index.toRaw(foldedStart, foldedEnd);

	return {
		position: { type: "TextPositionSelector", start, end },
		quote: {
			type: "TextQuoteSelector",
			exact: collapse(index.raw.slice(start, end)),
			prefix: collapse(
				index.raw.slice(Math.max(0, start - CONTEXT_LENGTH), start)
			).trimStart(),
			suffix: collapse(index.raw.slice(end, end + CONTEXT_LENGTH)).trimEnd(),
		},
	};
}
