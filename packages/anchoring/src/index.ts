/**
 * @gloss/anchoring: find stored quotes in a changing page and paint them
 * without touching its DOM.
 */

export { anchor, type AnchorOptions } from "./anchor";
export { describe } from "./describe";
export {
	type Emphasis,
	HighlightManager,
	type HighlightManagerOptions,
} from "./manager";
export { foldText, IGNORE_ATTRIBUTE, TextIndex } from "./text-index";
export type {
	AnchorMethod,
	AnnotationSelector,
	CuriusHighlightPosition,
	Highlight,
	PlacedHighlight,
	RangeSelector,
	TextMatch,
	TextPositionSelector,
	TextQuoteSelector,
	TextSegment,
} from "./types";
export { DescribeError, fromCuriusPosition } from "./types";
