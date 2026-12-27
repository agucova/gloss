/**
 * Text anchoring types, following the W3C Web Annotation selectors.
 * @see https://www.w3.org/TR/annotation-model/#selectors
 */

/**
 * XPath-based selector. No longer produced or read: stored highlights may
 * still carry one, and matching text by quote is both faster and unaffected
 * by markup changes.
 */
export interface RangeSelector {
	type: "RangeSelector";
	startContainer: string;
	startOffset: number;
	endContainer: string;
	endOffset: number;
}

/** Character offsets into the page's readable text (see `TextIndex.raw`). */
export interface TextPositionSelector {
	type: "TextPositionSelector";
	start: number;
	end: number;
}

/** The highlighted text plus a little context on each side. */
export interface TextQuoteSelector {
	type: "TextQuoteSelector";
	exact: string;
	prefix: string;
	suffix: string;
}

/**
 * Selector stored with a highlight. Only `quote` is always present; imports
 * from other services carry nothing else.
 */
export interface AnnotationSelector {
	range?: RangeSelector;
	position?: TextPositionSelector;
	quote: TextQuoteSelector;
}

export type AnchorMethod = "position" | "quote" | "fuzzy";

/** A highlight as the host application describes it. */
export interface Highlight {
	id: string;
	selector: AnnotationSelector;
	/** Painted as `::highlight(gloss-<style>)`; the app supplies the CSS. */
	style: string;
	/** Emphasis is painted as `gloss-<emphasis>-<suffix>` instead, if set. */
	emphasisSuffix?: string;
	metadata?: Record<string, unknown>;
}

/** The part of a single text node a highlight covers. */
export interface TextSegment {
	node: Text;
	start: number;
	end: number;
	/** Text that is not part of the highlight sits just before this. */
	afterAside: boolean;
}

/** Where a selector's text was found. */
export interface TextMatch {
	/** From the first character to the last. */
	range: Range;
	/** What to paint: `range` without any asides inside it. */
	parts: Range[];
	segments: TextSegment[];
	method: AnchorMethod;
	/** 0–1. Below `CONFIDENT`, later content may offer a better match. */
	confidence: number;
}

/** A highlight that currently has a place on the page. */
export interface PlacedHighlight extends TextMatch {
	highlight: Highlight;
}

export class DescribeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "DescribeError";
	}
}

/** Curius's stored highlight shape. */
export interface CuriusHighlightPosition {
	rawHighlight: string;
	leftContext: string;
	rightContext: string;
}

export function fromCuriusPosition(
	position: CuriusHighlightPosition
): TextQuoteSelector {
	return {
		type: "TextQuoteSelector",
		exact: position.rawHighlight,
		prefix: position.leftContext,
		suffix: position.rightContext,
	};
}
