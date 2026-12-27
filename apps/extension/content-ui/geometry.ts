/**
 * Placing UI next to highlighted text.
 */

import { type HighlightManager, IGNORE_ATTRIBUTE } from "@gloss/anchoring";

export const EDGE = 12;

export interface Anchor {
	/** The highlighted line itself. */
	line: DOMRect;
	/** Horizontal extent of the text column the line belongs to. */
	column: { left: number; right: number };
	lineIndex: number;
	/** Where the highlighted text starts. */
	node: Text;
}

function columnOf(node: Node): { left: number; right: number } | null {
	let element = node.parentElement;
	while (element && getComputedStyle(element).display.startsWith("inline")) {
		element = element.parentElement;
	}
	const rect = element?.getBoundingClientRect();
	return rect ? { left: rect.left, right: rect.right } : null;
}

/**
 * Where to attach UI for a highlight, or null if it is not on screen in any
 * form (unplaced, or in a collapsed section).
 *
 * @param pick index of a line, or a y coordinate to find the nearest line to
 */
export function getAnchor(
	manager: HighlightManager,
	id: string,
	pick: { index: number } | { nearY: number } = { index: 0 }
): Anchor | null {
	const node = manager.get(id)?.segments[0]?.node;
	const rects = manager.getRects(id);
	const first = rects[0];
	if (!(node && first)) return null;

	let lineIndex = 0;
	if ("index" in pick) {
		lineIndex = Math.min(pick.index, rects.length - 1);
	} else {
		const distance = (rect: DOMRect) =>
			Math.abs((rect.top + rect.bottom) / 2 - pick.nearY);
		for (const [i, rect] of rects.entries()) {
			if (distance(rect) < distance(rects[lineIndex] ?? first)) lineIndex = i;
		}
	}
	const line = rects[lineIndex] ?? first;
	return {
		line,
		lineIndex,
		node,
		column: columnOf(node) ?? line,
	};
}

export function clamp(value: number, low: number, high: number): number {
	return Math.max(low, Math.min(value, high));
}

/** Where a box sits: in a margin, or in the text next to the line. */
export type Side = "right" | "left" | "inline";

const MARGIN_GAP = 20;
const LINE_GAP = 8;
const PROBES = [0.1, 0.5, 0.9];

/** Free width between the text column and the edge of the window. */
function marginWidth(side: "right" | "left", { column }: Anchor): number {
	const outer =
		side === "right"
			? document.documentElement.clientWidth - column.right
			: column.left;
	return outer - MARGIN_GAP - EDGE;
}

/**
 * Whether the page shows something in an area, such as its own sidebar.
 *
 * Containers of the highlighted text are its background, and an empty box is
 * only layout, so neither counts.
 */
function isOccupied(area: DOMRect, text: Node): boolean {
	return PROBES.some((x) =>
		PROBES.some((y) => {
			const [element] = document
				.elementsFromPoint(
					area.left + area.width * x,
					area.top + area.height * y
				)
				.filter((candidate) => !candidate.hasAttribute(IGNORE_ATTRIBUTE));
			if (!element || element.contains(text)) return false;
			return (
				element.textContent.trim() !== "" ||
				element.matches("img, video, iframe, canvas, svg, svg *, input")
			);
		})
	);
}

/**
 * Pick where a box fits without covering the page's own content.
 *
 * Decide once per opening and keep the answer while scrolling: sidebars come
 * and go, and a box that jumps from side to side is worse than an overlap.
 */
export function chooseSide(
	anchor: Anchor,
	size: { minWidth: number; width: number; height: number }
): Side {
	const { line, column, node } = anchor;
	for (const side of ["right", "left"] as const) {
		const width = Math.min(size.width, marginWidth(side, anchor));
		if (width < size.minWidth) continue;
		const left =
			side === "right"
				? column.right + MARGIN_GAP
				: column.left - MARGIN_GAP - width;
		const top = clamp(line.top, 0, window.innerHeight - 1);
		if (!isOccupied(new DOMRect(left, top, width, size.height), node)) {
			return side;
		}
	}
	return "inline";
}

/** Lay out a box on the chosen side, never over the highlighted line. */
export function placeBox(
	side: Side,
	anchor: Anchor,
	size: { width: number; height: number }
): { left: number; top: number; width: number } {
	const { line, column } = anchor;
	const viewWidth = document.documentElement.clientWidth;
	const viewHeight = window.innerHeight;
	const lowest = Math.max(EDGE, viewHeight - size.height - EDGE);

	if (side !== "inline") {
		const width = Math.min(size.width, marginWidth(side, anchor));
		const left =
			side === "right"
				? column.right + MARGIN_GAP
				: column.left - MARGIN_GAP - width;
		return { left, top: clamp(line.top, EDGE, lowest), width };
	}

	const width = Math.min(size.width, viewWidth - 2 * EDGE);
	const left = clamp(line.left, EDGE, viewWidth - width - EDGE);
	const below = line.bottom + LINE_GAP;
	const above = line.top - LINE_GAP - size.height;
	const fitsBelow = below + size.height + EDGE <= viewHeight;
	return {
		left,
		top: fitsBelow || above < EDGE ? clamp(below, EDGE, lowest) : above,
		width,
	};
}
