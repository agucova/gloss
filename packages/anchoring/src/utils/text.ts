/**
 * Text utilities for normalization and offset calculation.
 * Used by TextPositionSelector and TextQuoteSelector.
 */

/** Pattern to match and collapse whitespace */
const WHITESPACE_PATTERN = /[\t\n\r ]+/g;

/**
 * Normalize text by collapsing consecutive whitespace to single spaces.
 * This ensures consistent matching regardless of HTML formatting.
 */
export function normalizeText(text: string): string {
	return text.replace(WHITESPACE_PATTERN, " ");
}

/**
 * Extract all text content from a node using TreeWalker.
 * More efficient than textContent for selective extraction.
 */
export function extractText(node: Node): string {
	if (node.nodeType === Node.TEXT_NODE) {
		return node.textContent ?? "";
	}

	const parts: string[] = [];
	const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);

	let current = walker.nextNode();
	while (current) {
		parts.push(current.textContent ?? "");
		current = walker.nextNode();
	}

	return parts.join("");
}

/**
 * Resolve a Range boundary (node + offset) to a text node and character offset.
 * Range boundaries can be either:
 * - Text node with character offset
 * - Element node with child index offset
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: DOM traversal with multiple edge cases
function resolveRangeBoundary(
	node: Node,
	offset: number
): { textNode: Text; offset: number } | null {
	// If it's already a text node, return as-is
	if (node.nodeType === Node.TEXT_NODE) {
		return { textNode: node as Text, offset };
	}

	// It's an element - offset is the index of the child node
	// Find the text position at that boundary
	const childNodes = node.childNodes;

	if (offset === 0) {
		// Position is before all children - find first text node
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);
		const firstText = walker.nextNode() as Text | null;
		if (firstText) {
			return { textNode: firstText, offset: 0 };
		}
		return null;
	}

	if (offset >= childNodes.length) {
		// Position is after all children - find last text node
		const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, null);
		let lastText: Text | null = null;
		let current = walker.nextNode() as Text | null;
		while (current) {
			lastText = current;
			current = walker.nextNode() as Text | null;
		}
		if (lastText) {
			return { textNode: lastText, offset: lastText.length };
		}
		return null;
	}

	// Position is between children - find text at that boundary
	// The boundary is just before the child at `offset`
	const childBefore = childNodes[offset - 1];
	if (childBefore) {
		// Find the last text node in this child's subtree
		if (childBefore.nodeType === Node.TEXT_NODE) {
			return {
				textNode: childBefore as Text,
				offset: childBefore.textContent?.length ?? 0,
			};
		}
		const walker = document.createTreeWalker(
			childBefore,
			NodeFilter.SHOW_TEXT,
			null
		);
		let lastText: Text | null = null;
		let current = walker.nextNode() as Text | null;
		while (current) {
			lastText = current;
			current = walker.nextNode() as Text | null;
		}
		if (lastText) {
			return { textNode: lastText, offset: lastText.length };
		}
	}

	// Fallback: find first text node starting from the child at offset
	const childAt = childNodes[offset];
	if (childAt) {
		if (childAt.nodeType === Node.TEXT_NODE) {
			return { textNode: childAt as Text, offset: 0 };
		}
		const walker = document.createTreeWalker(
			childAt,
			NodeFilter.SHOW_TEXT,
			null
		);
		const firstText = walker.nextNode() as Text | null;
		if (firstText) {
			return { textNode: firstText, offset: 0 };
		}
	}

	return null;
}

/**
 * Calculate the character offset of a position within a root's textContent.
 *
 * @param root - The root element
 * @param node - The node containing the position (can be text or element)
 * @param offset - The offset within the node
 * @returns Character offset from start of root's textContent, or -1 if not found
 */
export function getTextOffset(
	root: Element,
	node: Node,
	offset: number
): number {
	// Resolve the boundary to an actual text node
	const resolved = resolveRangeBoundary(node, offset);
	if (!resolved) {
		return -1;
	}

	const { textNode, offset: charOffset } = resolved;

	let position = 0;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);

	let current = walker.nextNode();
	while (current) {
		if (current === textNode) {
			return position + charOffset;
		}
		position += current.textContent?.length ?? 0;
		current = walker.nextNode();
	}

	// Node not found in root
	return -1;
}

/**
 * Find the text node and offset at a given character position.
 *
 * @param root - The root element
 * @param offset - Character offset from start of root's textContent
 * @returns The node and local offset, or null if position is out of bounds
 */
export function nodeAtOffset(
	root: Element,
	offset: number
): { node: Text; offset: number } | null {
	if (offset < 0) {
		return null;
	}

	let position = 0;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);

	let current = walker.nextNode() as Text | null;
	while (current) {
		const length = current.textContent?.length ?? 0;

		if (position + length >= offset) {
			return {
				node: current,
				offset: offset - position,
			};
		}

		position += length;
		current = walker.nextNode() as Text | null;
	}

	// Offset beyond document length
	return null;
}

/**
 * Get all text nodes within a range.
 */
export function getTextNodesInRange(range: Range): Text[] {
	const nodes: Text[] = [];
	const root = range.commonAncestorContainer;

	// If the common ancestor is a text node, return it directly
	if (root.nodeType === Node.TEXT_NODE) {
		return [root as Text];
	}

	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);

	let node = walker.nextNode() as Text | null;
	while (node) {
		if (range.intersectsNode(node)) {
			nodes.push(node);
		}
		node = walker.nextNode() as Text | null;
	}

	return nodes;
}

/**
 * Get the text content of a range, normalized.
 */
export function getRangeText(range: Range): string {
	return normalizeText(range.toString());
}

/**
 * Extract context (prefix/suffix) around a range.
 *
 * @param root - The root element
 * @param range - The range to get context for
 * @param length - How many characters of context to capture
 * @returns Object with prefix and suffix strings
 */
export function getContext(
	root: Element,
	range: Range,
	length: number
): { prefix: string; suffix: string } {
	const fullText = extractText(root);

	// Get start and end positions in the full text
	const startOffset = getTextOffset(
		root,
		range.startContainer,
		range.startOffset
	);
	const endOffset = getTextOffset(root, range.endContainer, range.endOffset);

	if (startOffset === -1 || endOffset === -1) {
		return { prefix: "", suffix: "" };
	}

	// Extract prefix (text before the range)
	const prefixStart = Math.max(0, startOffset - length);
	const prefix = fullText.slice(prefixStart, startOffset);

	// Extract suffix (text after the range)
	const suffixEnd = Math.min(fullText.length, endOffset + length);
	const suffix = fullText.slice(endOffset, suffixEnd);

	return {
		prefix: normalizeText(prefix).trimStart(),
		suffix: normalizeText(suffix).trimEnd(),
	};
}

/**
 * Find all occurrences of a substring in text.
 *
 * @param text - The text to search in
 * @param substring - The substring to find
 * @returns Array of start indices
 */
export function findAllOccurrences(text: string, substring: string): number[] {
	const indices: number[] = [];
	let index = text.indexOf(substring);

	while (index !== -1) {
		indices.push(index);
		index = text.indexOf(substring, index + 1);
	}

	return indices;
}

/**
 * Check if two strings are equal after normalization.
 */
export function textEquals(a: string, b: string): boolean {
	return normalizeText(a) === normalizeText(b);
}

/**
 * Result of normalizing text with a position offset mapping.
 * Allows searching in normalized space while creating DOM ranges in raw space.
 */
export interface OffsetMapping {
	/** The normalized text (whitespace collapsed) */
	text: string;
	/** Convert a normalized-text index to the corresponding raw-text index */
	toRaw(normalizedIndex: number): number;
}

/**
 * Normalize text while building an offset map from normalized to raw positions.
 *
 * Standard `normalizeText` collapses whitespace runs into single spaces,
 * which changes character positions. This function tracks those position
 * changes so callers can convert indices found in the normalized string
 * back to indices in the original (raw) string.
 *
 * @param rawText - The original text with original whitespace
 * @returns OffsetMapping with normalized text and index conversion
 */
export function normalizeWithMap(rawText: string): OffsetMapping {
	const chars: string[] = [];
	const rawOffsets: number[] = [];
	let inWhitespace = false;

	for (let i = 0; i < rawText.length; i++) {
		const char = rawText.charAt(i);
		const isWs =
			char === " " || char === "\t" || char === "\n" || char === "\r";

		if (isWs) {
			if (!inWhitespace) {
				rawOffsets.push(i);
				chars.push(" ");
				inWhitespace = true;
			}
		} else {
			rawOffsets.push(i);
			chars.push(char);
			inWhitespace = false;
		}
	}

	// End sentinel: normalized length maps to raw length
	rawOffsets.push(rawText.length);

	const text = chars.join("");

	return {
		text,
		toRaw(normalizedIndex: number): number {
			if (normalizedIndex <= 0) return 0;
			if (normalizedIndex >= rawOffsets.length) return rawText.length;
			return rawOffsets[normalizedIndex] ?? rawText.length;
		},
	};
}

/**
 * A snapshot of a root's text prepared for quote and fuzzy matching.
 *
 * Building one walks every text node under the root and allocates a copy of
 * the text plus a per-character offset map, so anchoring many selectors
 * against an unchanged DOM should build a single index and share it instead
 * of paying that cost per selector.
 */
export interface TextIndex {
	/** Raw text of the root, exactly as `extractText` returns it */
	rawText: string;
	/** Normalized text plus the normalized→raw index conversion for `rawText` */
	mapping: OffsetMapping;
}

/**
 * Build a `TextIndex` for a root node.
 *
 * An index stays valid while only highlights change: wrapping a range in
 * `<mark>` elements splits text nodes and unwrapping merges them back, but
 * neither changes the characters the tree holds. Page content changes do
 * invalidate it, so callers rebuild once per batch of work rather than
 * caching across DOM updates.
 */
export function buildTextIndex(root: Node): TextIndex {
	const rawText = extractText(root);
	return { rawText, mapping: normalizeWithMap(rawText) };
}
