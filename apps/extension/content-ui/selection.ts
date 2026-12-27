/**
 * Reads the reader's selection from the page.
 */

import { type AnnotationSelector, describe, foldText } from "@gloss/anchoring";

export interface PageSelection {
	range: Range;
	selector: AnnotationSelector;
	/** The text as the browser would copy it, with line breaks. */
	text: string;
}

type SelectionRoot = ShadowRoot & { getSelection?: () => Selection | null };

const FORM_FIELDS = "input, textarea, select";

function isEditable(node: Node): boolean {
	const element = node instanceof Element ? node : node.parentElement;
	return (
		element instanceof HTMLElement &&
		(element.isContentEditable || element.closest(FORM_FIELDS) !== null)
	);
}

/** Selections inside a shadow tree are reported collapsed on the document. */
function shadowRange(
	selection: Selection,
	shadowRoots: ShadowRoot[]
): Range | null {
	for (const root of shadowRoots as SelectionRoot[]) {
		const inner = root.getSelection?.();
		if (inner && inner.rangeCount > 0 && !inner.isCollapsed) {
			return inner.getRangeAt(0);
		}
	}
	const [composed] = selection.getComposedRanges?.({ shadowRoots }) ?? [];
	if (!composed || composed.collapsed) return null;
	const range = document.createRange();
	range.setStart(composed.startContainer, composed.startOffset);
	range.setEnd(composed.endContainer, composed.endOffset);
	return range.collapsed ? null : range;
}

/** Whether any text is selected, without the cost of describing it. */
export function hasSelection(shadowRoots: ShadowRoot[] = []): boolean {
	const selection = window.getSelection();
	return Boolean(
		selection &&
		(!selection.isCollapsed ||
			(shadowRoots.length > 0 && shadowRange(selection, shadowRoots)))
	);
}

/**
 * The current selection, or null if there is nothing to highlight.
 *
 * @param shadowRoots open shadow roots the selection may be inside of
 */
export function readSelection(shadowRoots: ShadowRoot[]): PageSelection | null {
	const selection = window.getSelection();
	if (!selection || selection.rangeCount === 0) return null;

	const range = selection.isCollapsed
		? shadowRange(selection, shadowRoots)
		: selection.getRangeAt(0).cloneRange();
	if (!range) return null;
	if (isEditable(range.startContainer) || isEditable(range.endContainer)) {
		return null;
	}
	// Firefox keeps form fields' selections apart from the document's.
	if (document.activeElement && isEditable(document.activeElement)) return null;

	try {
		const selector = describe(range);
		const { exact } = selector.quote;
		const copied = selection.toString().trim();
		// They differ when the selection runs over a margin note, for example.
		const isSame = foldText(copied) === foldText(exact);
		return { range, selector, text: isSame ? copied : exact };
	} catch {
		// Nothing readable is selected, e.g. only an image.
		return null;
	}
}
