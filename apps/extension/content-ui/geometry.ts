/**
 * Placing UI next to highlighted text.
 */

import { type HighlightManager, IGNORE_ATTRIBUTE } from "@gloss/anchoring";

export const EDGE = 12;

export interface Anchor {
	/** The highlighted line itself. */
	line: DOMRect;
	lineIndex: number;
	/** Top of the first highlighted line and bottom of the last. */
	passage: { top: number; bottom: number };
	/** The last highlighted line. */
	end: DOMRect;
	/** Horizontal extent of the text column the line belongs to. */
	column: { left: number; right: number };
	/** Where the highlighted text starts. */
	node: Text;
}

export interface Box {
	left: number;
	top: number;
	width: number;
	height: number;
}

export function clamp(value: number, low: number, high: number): number {
	return Math.max(low, Math.min(value, high));
}

export function intersects(a: Box, b: Box): boolean {
	return (
		a.left < b.left + b.width &&
		b.left < a.left + a.width &&
		a.top < b.top + b.height &&
		b.top < a.top + a.height
	);
}

/** Width of the window without its scrollbar. */
export function viewWidth(): number {
	return document.documentElement.clientWidth;
}

/** Less room than this beside a column fits nothing but a tick. */
const NARROW = 30;

function columnOf(node: Node): { left: number; right: number } | null {
	let element = node.parentElement;
	while (element && getComputedStyle(element).display.startsWith("inline")) {
		element = element.parentElement;
	}
	if (!element) return null;
	const { left, right } = element.getBoundingClientRect();
	if (left >= NARROW && viewWidth() - right >= NARROW) return { left, right };
	// A box as wide as the window can still have lines that end well before it.
	const range = document.createRange();
	range.selectNodeContents(element);
	const lines = [...range.getClientRects()].filter(({ width }) => width > 0);
	return {
		left: left < NARROW ? Math.min(...lines.map((line) => line.left)) : left,
		right:
			viewWidth() - right < NARROW
				? Math.max(...lines.map((line) => line.right))
				: right,
	};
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
	const end = rects.reduce((a, b) => (b.bottom > a.bottom ? b : a));
	const column = columnOf(node) ?? line;
	return {
		line,
		lineIndex,
		node,
		end,
		passage: {
			top: Math.min(...rects.map(({ top }) => top)),
			bottom: end.bottom,
		},
		// A line too long for its column sticks out of it.
		column: {
			left: Math.min(column.left, line.left),
			right: Math.max(column.right, line.right),
		},
	};
}

// ─── What the page shows ─────────────────────────────

const CONTENT =
	"img, video, iframe, canvas, svg, input, textarea, select, object, embed";
/** Often drawn with nothing but a background, so their boxes count too. */
const CONTROLS = "button, a[href], summary, [role=button]";
/** Larger ones, such as cards, are mostly empty space. */
const CONTROL_SIZE = 64;
/** Finer than a line of text or a word, so that nothing slips between. */
const PROBE_X = 20;
const PROBE_Y = 10;
/** Room kept between Gloss and the page's own content. */
const CLEARANCE = 1;

/** Something behind the whole page, such as an animated background. */
function isBackdrop({ width, height }: DOMRect): boolean {
	return width > viewWidth() * 0.95 && height > window.innerHeight * 0.8;
}

function probes(start: number, length: number, step: number): number[] {
	const count = Math.max(1, Math.ceil(length / step));
	return Array.from(
		{ length: count + 1 },
		(_, i) => start + (length * (i + 0.01)) / (count + 0.02)
	);
}

/**
 * Answers whether an area is free of the page's own text and pictures. Only
 * what is shown counts, not the boxes around it, which are often much larger.
 *
 * Remembers what it measured, so make a new one after anything moves.
 */
export class PageContent {
	private readonly known = new Map<Element, DOMRect[]>();
	private readonly ignoresPictures: boolean;

	constructor(options: { ignoresPictures?: boolean } = {}) {
		this.ignoresPictures = options.ignoresPictures ?? false;
	}

	covers(area: Box): boolean {
		// Looking starts outside the area. Text that barely reaches into it has
		// its box there, and a scrollbar at the edge of the window hides what is
		// under it.
		const left = area.left - PROBE_X;
		const width = area.width + 2 * PROBE_X;
		const top = area.top - 2 * CLEARANCE;
		const height = area.height + 4 * CLEARANCE;
		return probes(top, height, PROBE_Y).some((y) =>
			probes(left, width, PROBE_X).some((x) =>
				elementsAt(document, x, y).some((element) =>
					this.contentOf(element).some((rect) =>
						intersects(area, {
							left: rect.left - CLEARANCE,
							top: rect.top - CLEARANCE,
							width: rect.width + 2 * CLEARANCE,
							height: rect.height + 2 * CLEARANCE,
						})
					)
				)
			)
		);
	}

	private contentOf(element: Element): DOMRect[] {
		const known = this.known.get(element);
		if (known) return known;
		const rects: DOMRect[] = [];
		if (!element.checkVisibility({ opacityProperty: true })) {
			// Faded out, though it can still be found by its place.
		} else if (element.matches(CONTENT)) {
			const rect = element.getBoundingClientRect();
			if (!(this.ignoresPictures || isBackdrop(rect))) rects.push(rect);
		} else {
			const range = document.createRange();
			for (const child of element.childNodes) {
				if (!(child instanceof Text) || !child.data.trim()) continue;
				range.selectNodeContents(child);
				rects.push(...range.getClientRects());
			}
			if (element.matches(CONTROLS)) {
				const rect = element.getBoundingClientRect();
				if (Math.max(rect.width, rect.height) <= CONTROL_SIZE) rects.push(rect);
			}
		}
		this.known.set(element, rects);
		return rects;
	}
}

function elementsAt(
	root: Document | ShadowRoot,
	x: number,
	y: number
): Element[] {
	return (
		root
			.elementsFromPoint(x, y)
			// A shadow root also reports what is around its host.
			.filter(
				(element) =>
					element.getRootNode() === root &&
					!element.hasAttribute(IGNORE_ATTRIBUTE)
			)
			.flatMap((element) => [
				element,
				...(element.shadowRoot ? elementsAt(element.shadowRoot, x, y) : []),
			])
	);
}

// ─── Threads ─────────────────────────────────────────

/** Where a thread sits: in a margin, or below the highlighted passage. */
export type Side = "right" | "left" | "below";

const MARGIN_GAP = 20;
/** Clears a second underline, which hangs below the line's own box. */
const LINE_GAP = 12;
/** How much of a passage stays in view above its thread. */
const PASSAGE_IN_VIEW = 120;
const MIN_HEIGHT = 200;

/** Free width between the text column and the edge of the window. */
function marginWidth(side: "right" | "left", { column }: Anchor): number {
	const outer = side === "right" ? viewWidth() - column.right : column.left;
	return outer - MARGIN_GAP - EDGE;
}

function besideLeft(side: "right" | "left", anchor: Anchor, width: number) {
	const { left, right } = anchor.column;
	return side === "right" ? right + MARGIN_GAP : left - MARGIN_GAP - width;
}

/**
 * Pick where a thread fits without covering the page's own content.
 *
 * Decide once per opening and keep the answer while scrolling: sidebars come
 * and go, and a box that jumps from side to side is worse than an overlap.
 */
export function chooseSide(
	anchor: Anchor,
	size: { minWidth: number; width: number; height: number }
): Side {
	const content = new PageContent();
	for (const side of ["right", "left"] as const) {
		const width = Math.min(size.width, marginWidth(side, anchor));
		if (width < size.minWidth) continue;
		const left = besideLeft(side, anchor, width);
		const top = clamp(anchor.line.top, 0, window.innerHeight - 1);
		if (!content.covers({ left, top, width, height: size.height })) return side;
	}
	return "below";
}

/** How tall a thread may be with the end of its passage still in view. */
function roomBelow({ passage }: Anchor): number {
	const shown = Math.min(PASSAGE_IN_VIEW, passage.bottom - passage.top);
	const room = window.innerHeight - 2 * EDGE - LINE_GAP - shown;
	return Math.max(MIN_HEIGHT, room);
}

/**
 * Lay out a thread on the chosen side, never over the highlighted words.
 *
 * @param isStuck the page can't scroll far enough to make room below
 */
export function placeThread(
	side: Side,
	anchor: Anchor,
	size: { width: number; height: number },
	isStuck: boolean
): Box {
	const { line, end } = anchor;
	const viewHeight = window.innerHeight;
	if (side !== "below") {
		const width = Math.min(size.width, marginWidth(side, anchor));
		const height = viewHeight - 2 * EDGE;
		const lowest = Math.max(EDGE, viewHeight - size.height - EDGE);
		const left = besideLeft(side, anchor, width);
		return { left, top: clamp(line.top, EDGE, lowest), width, height };
	}
	const width = Math.min(size.width, viewWidth() - 2 * EDGE);
	const left = clamp(end.left, EDGE, viewWidth() - width - EDGE);
	const top = end.bottom + LINE_GAP;
	if (!isStuck) return { left, top, width, height: roomBelow(anchor) };
	const height = Math.max(MIN_HEIGHT, viewHeight - EDGE - top);
	return {
		left,
		top: Math.min(top, viewHeight - EDGE - Math.min(height, size.height)),
		width,
		height,
	};
}

/** The element that scrolls `node`, or null if it is the window. */
function scrollerOf(node: Node): Element | null {
	let element = node.parentElement;
	while (element && element !== document.documentElement) {
		if (
			element !== document.scrollingElement &&
			element.scrollHeight > element.clientHeight + 1 &&
			/auto|scroll/.test(getComputedStyle(element).overflowY)
		) {
			return element;
		}
		element = element.parentElement;
	}
	return null;
}

/**
 * Scroll just enough that a thread below its passage is all in view, along
 * with the end of the passage.
 *
 * @param extend makes the page longer by a number of pixels
 * @returns whether there was enough left to scroll
 */
export function scrollToFit(
	anchor: Anchor,
	height: number,
	extend: (pixels: number) => void
): boolean {
	const { passage } = anchor;
	const shown = Math.min(PASSAGE_IN_VIEW, passage.bottom - passage.top);
	const bottom = passage.bottom + LINE_GAP + height + EDGE;
	const hiddenBelow = bottom - window.innerHeight;
	const hiddenAbove = passage.bottom - shown - EDGE;
	const distance =
		hiddenAbove < 0 ? hiddenAbove : Math.max(0, Math.ceil(hiddenBelow));
	if (Math.abs(distance) < 1) return true;

	const scroller = scrollerOf(anchor.node);
	const box = scroller ?? document.scrollingElement ?? document.documentElement;
	const left = box.scrollHeight - box.clientHeight - box.scrollTop;
	if (!scroller && distance > left) extend(distance - left);
	const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
	(scroller ?? window).scrollBy({
		top: distance,
		behavior: calm ? "instant" : "smooth",
	});
	return !scroller || distance <= left;
}
