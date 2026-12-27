import type { AnnotationSelector } from "../types";

import { TextIndex } from "../text-index";

export function setDOM(html: string): Element {
	document.body.innerHTML = html;
	return document.body;
}

/** A selector as an import would create it: text and context, no position. */
export function quote(
	exact: string,
	prefix = "",
	suffix = ""
): AnnotationSelector {
	return { quote: { type: "TextQuoteSelector", exact, prefix, suffix } };
}

/** Range from the first `start` to the end of the next `end` after it. */
export function rangeOf(start: string, end = start): Range {
	const index = new TextIndex(document.body);
	const from = index.raw.indexOf(start);
	const to = index.raw.indexOf(end, from) + end.length;
	const segments = index.segments(from, to);
	const first = segments[0]!;
	const last = segments.at(-1)!;
	const range = document.createRange();
	range.setStart(first.node, first.start);
	range.setEnd(last.node, last.end);
	return range;
}

/** Texts painted in a style. */
export function painted(style: string): string[] {
	return [...(CSS.highlights.get(`gloss-${style}`) ?? [])].map((range) =>
		range.toString()
	);
}
