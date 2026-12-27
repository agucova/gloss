/**
 * A searchable snapshot of a page's readable text, with conversions between
 * offsets in that text and positions in the DOM.
 */

import type { TextSegment } from "./types";

/** Elements whose text a reader never sees as prose. */
const SKIPPED_ELEMENTS = new Set([
	"script",
	"style",
	"noscript",
	"template",
	"textarea",
	"select",
	"iframe",
	"object",
	"title",
]);

/** Elements carrying this attribute, and everything in them, are ignored. */
export const IGNORE_ATTRIBUTE = "data-gloss-ignore";

/**
 * Whether an element holds text that is not part of what the page reads as.
 *
 * Unrendered text cannot be highlighted by eye, and matching it would put a
 * highlight where nobody sees it. Floated `aria-hidden` text is a copy: many
 * essays repeat each footnote in the margin, in the middle of the sentence
 * that cites it, and hide that copy on narrow screens. Skipping it keeps the
 * text the same at every width. Inline `aria-hidden` text stays, because that
 * is how math is typeset.
 */
function isAside(element: Element): boolean {
	// False for `display: contents` too, whose children may well be visible.
	const isRendered = element.checkVisibility();
	const isCopy = element.getAttribute("aria-hidden") === "true";
	if (isRendered && !isCopy) return false;
	const { display, float, position } = getComputedStyle(element);
	if (!isRendered) return display !== "contents";
	return float !== "none" || position === "absolute" || position === "fixed";
}

const APOSTROPHE = 0x27;
const QUOTE = 0x22;
const HYPHEN = 0x2d;

/** Characters that differ between renderings of the same text. */
const FOLDED = new Map<number, number>([
	[0x2018, APOSTROPHE],
	[0x2019, APOSTROPHE],
	[0x201a, APOSTROPHE],
	[0x201b, APOSTROPHE],
	[0x201c, QUOTE],
	[0x201d, QUOTE],
	[0x201e, QUOTE],
	[0x2010, HYPHEN],
	[0x2011, HYPHEN],
	[0x2012, HYPHEN],
	[0x2013, HYPHEN],
	[0x2014, HYPHEN],
	[0x2212, HYPHEN],
]);

/**
 * Fold one UTF-16 unit for matching; 0 means "drop it".
 *
 * Whitespace is dropped rather than collapsed because it is the least stable
 * part of a page's text: a paragraph break is a newline in a copied selection
 * and nothing at all between two text nodes. Soft hyphens and zero-width
 * characters are inserted by typesetting scripts after load.
 */
function foldUnit(code: number): number {
	if (code <= 0x20) return 0;
	if (code < 0x7f) return code;
	if (
		code === 0xa0 ||
		code === 0xad ||
		code === 0x1680 ||
		(code >= 0x2000 && code <= 0x200f) ||
		(code >= 0x2028 && code <= 0x202f) ||
		(code >= 0x205f && code <= 0x2064) ||
		code === 0x3000 ||
		code === 0xfeff
	) {
		return 0;
	}
	return FOLDED.get(code) ?? code;
}

const DECODE_CHUNK = 8192;

/** Code units to string. Unlike TextDecoder, keeps lone surrogates intact. */
function unitsToString(units: Uint16Array, length: number): string {
	let text = "";
	for (let i = 0; i < length; i += DECODE_CHUNK) {
		text += String.fromCharCode(
			...units.subarray(i, Math.min(length, i + DECODE_CHUNK))
		);
	}
	return text;
}

/** Reduce text to the form anchoring compares: no whitespace, plain quotes. */
export function foldText(text: string): string {
	const units = new Uint16Array(text.length);
	let length = 0;
	for (let i = 0; i < text.length; i++) {
		const unit = foldUnit(text.charCodeAt(i));
		if (unit !== 0) units[length++] = unit;
	}
	return unitsToString(units, length);
}

/** Index of the first element in a sorted list that is ≥ `value`. */
function lowerBound(sorted: ArrayLike<number>, value: number): number {
	let low = 0;
	let high = sorted.length;
	while (low < high) {
		const middle = Math.floor((low + high) / 2);
		if ((sorted[middle] ?? 0) < value) low = middle + 1;
		else high = middle;
	}
	return low;
}

/**
 * Snapshot of the text under a root, including open shadow trees.
 *
 * It holds the page as a reader sees it; `complete` adds what is hidden.
 *
 * It describes the DOM at the moment it was built. Build one per batch of
 * work and discard it; page changes invalidate it.
 */
export class TextIndex {
	/** Every readable character, concatenated in document order. */
	readonly raw: string;
	/** `raw` after `foldText`. */
	readonly folded: string;
	/** Open shadow roots found along the way. */
	readonly shadowRoots: ShadowRoot[] = [];

	private readonly root: Node;
	private readonly includeAsides: boolean;
	private completeIndex: TextIndex | null = null;
	private hasAsides = false;
	/** Whether an aside was left out since the last text node. */
	private skippedAside = false;
	/** Indices of nodes that an aside separates from the one before. */
	private readonly afterAside = new Set<number>();
	private readonly nodes: Text[] = [];
	private readonly starts: number[] = [];
	/** Raw offset of each folded character. */
	private readonly rawOffsets: Uint32Array;
	private nodeOrder: Map<Node, number> | null = null;

	constructor(root: Node, options: { includeAsides?: boolean } = {}) {
		this.root = root;
		this.includeAsides = options.includeAsides ?? false;
		const parts: string[] = [];
		this.collect(root, parts, 0);
		this.raw = parts.join("");

		const units = new Uint16Array(this.raw.length);
		const offsets = new Uint32Array(this.raw.length);
		let length = 0;
		for (let i = 0; i < this.raw.length; i++) {
			const unit = foldUnit(this.raw.charCodeAt(i));
			if (unit !== 0) {
				units[length] = unit;
				offsets[length] = i;
				length++;
			}
		}
		this.folded = unitsToString(units, length);
		this.rawOffsets = offsets.subarray(0, length);
	}

	private collect(root: Node, parts: string[], offset: number): number {
		let position = offset;
		const walker = document.createTreeWalker(
			root,
			NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
			(node) => {
				if (node.nodeType !== Node.ELEMENT_NODE)
					return NodeFilter.FILTER_ACCEPT;
				const element = node as Element;
				if (
					SKIPPED_ELEMENTS.has(element.localName) ||
					element.hasAttribute(IGNORE_ATTRIBUTE)
				) {
					return NodeFilter.FILTER_REJECT;
				}
				if (this.includeAsides || !isAside(element)) {
					return NodeFilter.FILTER_ACCEPT;
				}
				this.skippedAside = true;
				this.hasAsides = true;
				return NodeFilter.FILTER_REJECT;
			}
		);

		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (node.nodeType === Node.TEXT_NODE) {
				const { data } = node as Text;
				if (data.length === 0) continue;
				if (this.skippedAside) this.afterAside.add(this.nodes.length);
				this.skippedAside = false;
				this.nodes.push(node as Text);
				this.starts.push(position);
				parts.push(data);
				position += data.length;
				continue;
			}
			const { shadowRoot } = node as Element;
			if (shadowRoot) {
				this.shadowRoots.push(shadowRoot);
				position = this.collect(shadowRoot, parts, position);
			}
		}
		return position;
	}

	/** The same text plus everything left out of it, or null if nothing was. */
	get complete(): TextIndex | null {
		if (!this.hasAsides) return null;
		this.completeIndex ??= new TextIndex(this.root, { includeAsides: true });
		return this.completeIndex;
	}

	/** First folded offset at or after a raw offset. */
	toFolded(rawOffset: number): number {
		return lowerBound(this.rawOffsets, rawOffset);
	}

	/** Raw bounds of a folded span, without surrounding whitespace. */
	toRaw(start: number, end: number): { start: number; end: number } {
		return {
			start: this.rawOffsets[start] ?? this.raw.length,
			end: (this.rawOffsets[end - 1] ?? this.raw.length - 1) + 1,
		};
	}

	/** The pieces of text nodes that make up a raw span. */
	segments(start: number, end: number): TextSegment[] {
		const segments: TextSegment[] = [];
		let afterAside = false;
		const first = Math.max(0, lowerBound(this.starts, start + 1) - 1);
		for (let i = first; i < this.nodes.length; i++) {
			const node = this.nodes[i];
			const nodeStart = this.starts[i];
			if (!node || nodeStart === undefined || nodeStart >= end) break;
			const from = Math.max(0, start - nodeStart);
			const to = Math.min(node.length, end - nodeStart);
			afterAside ||= this.afterAside.has(i);
			// Whitespace between blocks belongs to no line the reader can see.
			if (to > from && node.data.slice(from, to).trim() !== "") {
				segments.push({
					node,
					start: from,
					end: to,
					afterAside,
				});
				afterAside = false;
			}
		}
		return segments;
	}

	/** Raw offset of a DOM boundary point, or -1 if it is outside the index. */
	offsetOf(container: Node, offset: number): number {
		this.nodeOrder ??= new Map(this.nodes.map((node, i) => [node, i]));

		const order = this.nodeOrder.get(container);
		if (order !== undefined) {
			const length = this.nodes[order]?.length ?? 0;
			return (this.starts[order] ?? 0) + Math.min(offset, length);
		}

		// An element boundary sits just before the first text that follows it.
		const child = container.childNodes[offset] ?? null;
		const reference = child ?? container;
		let connected = false;
		for (const [i, node] of this.nodes.entries()) {
			const relation = reference.compareDocumentPosition(node);
			if (relation & Node.DOCUMENT_POSITION_DISCONNECTED) continue;
			connected = true;
			const follows = (relation & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
			const inside = (relation & Node.DOCUMENT_POSITION_CONTAINED_BY) !== 0;
			if (node === child || (follows && (child !== null || !inside))) {
				return this.starts[i] ?? -1;
			}
		}
		return connected ? this.raw.length : -1;
	}
}
