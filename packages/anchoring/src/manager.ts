/**
 * Keeps a set of highlights placed on a page that keeps changing.
 */

import type { Highlight, PlacedHighlight } from "./types";

import { anchor, CONFIDENT } from "./anchor";
import { Painter } from "./painter";
import { foldText, IGNORE_ATTRIBUTE, TextIndex } from "./text-index";

export interface HighlightManagerOptions {
	/**
	 * Where to look for text. A function because client-side navigation can
	 * replace `document.body` itself.
	 */
	root?: () => Element;
	/** Called whenever highlights are placed, moved, lost or removed. */
	onChange?: () => void;
	/** Called with an open shadow root that a highlight was placed in. */
	onShadowRoot?: (root: ShadowRoot) => void;
	/** Quiet time after which approximate matches are accepted. */
	settleMs?: number;
}

export type Emphasis = "hover" | "active";

/** Shortest gap between two sweeps of a busy page. */
const MIN_SWEEP_GAP_MS = 150;
const MAX_SWEEP_GAP_MS = 3000;
/** Sweeps stay under a tenth of the main thread's time. */
const SWEEP_COST_MULTIPLE = 10;
/** A sweep this cheap can run before the browser paints. */
const SYNC_SWEEP_BUDGET_MS = 6;
const DEFAULT_SETTLE_MS = 1000;
/** Accept approximate matches by now even if the page never goes quiet. */
const MAX_SETTLE_WAIT_MS = 5000;
/** Approximate matching is expensive, so each highlight gets a few tries. */
const MAX_APPROXIMATE_TRIES = 6;

function emphasisStyle(emphasis: Emphasis, highlight: Highlight): string {
	const { emphasisSuffix } = highlight;
	return emphasisSuffix ? `${emphasis}-${emphasisSuffix}` : emphasis;
}

function isIgnored(node: Node): boolean {
	return node instanceof Element && node.hasAttribute(IGNORE_ATTRIBUTE);
}

export class HighlightManager {
	private readonly root: () => Element;
	private readonly onChange: (() => void) | undefined;
	private readonly onShadowRoot: ((root: ShadowRoot) => void) | undefined;
	private readonly settleMs: number;

	private readonly highlights = new Map<string, Highlight>();
	private readonly placed = new Map<string, PlacedHighlight>();
	/** Folded text each placed range covered when it was placed. */
	private readonly placedText = new Map<string, string>();
	private readonly approximateTries = new Map<string, number>();
	private readonly emphasis = new Map<Emphasis, string>();
	private readonly painter = new Painter();

	private observer: MutationObserver | null = null;
	private observedRoots = new WeakSet<Node>();
	private sweepTimer: ReturnType<typeof setTimeout> | null = null;
	private settleTimer: ReturnType<typeof setTimeout> | null = null;
	private unsettledSince: number | null = null;
	private settled = false;
	private lastSweepAt = Number.NEGATIVE_INFINITY;
	private lastSweepCost = 0;
	private lastText: string | null = null;

	constructor(options: HighlightManagerOptions = {}) {
		this.root = options.root ?? (() => document.body);
		this.onChange = options.onChange;
		this.onShadowRoot = options.onShadowRoot;
		this.settleMs = options.settleMs ?? DEFAULT_SETTLE_MS;
	}

	// ─── Contents ────────────────────────────────────────

	/** Add or replace highlights, placing those the page has text for. */
	load(highlights: Highlight[]): void {
		for (const highlight of highlights) {
			this.unplace(highlight.id);
			this.highlights.set(highlight.id, highlight);
			this.approximateTries.delete(highlight.id);
		}
		if (highlights.length > 0) this.sweep({ force: true });
		this.scheduleSettle();
	}

	remove(id: string): void {
		if (!this.highlights.delete(id)) return;
		this.unplace(id);
		this.approximateTries.delete(id);
		this.onChange?.();
	}

	/** Replace a highlight's details, including its ID, without moving it. */
	update(id: string, next: Highlight): void {
		if (!this.highlights.delete(id)) return;
		this.highlights.set(next.id, next);
		const current = this.placed.get(id);
		const text = this.placedText.get(id);
		if (current && text !== undefined) {
			for (const [emphasis, emphasized] of this.emphasis) {
				if (emphasized !== id) continue;
				this.painter.clear(emphasisStyle(emphasis, current.highlight));
				this.emphasis.set(emphasis, next.id);
			}
			this.unplace(id);
			this.place({ ...current, highlight: next }, text);
		}
		this.onChange?.();
	}

	/** Paint a highlight differently. Does not count as a change to it. */
	setStyle(id: string, style: string): void {
		const highlight = this.highlights.get(id);
		if (!highlight || highlight.style === style) return;
		const next = { ...highlight, style };
		this.highlights.set(id, next);
		const placed = this.placed.get(id);
		if (!placed) return;
		this.painter.delete(highlight.style, placed.parts);
		this.painter.add(style, placed.parts);
		this.placed.set(id, { ...placed, highlight: next });
	}

	clear(): void {
		this.painter.clearAll();
		this.highlights.clear();
		this.placed.clear();
		this.placedText.clear();
		this.approximateTries.clear();
		this.emphasis.clear();
		this.lastText = null;
		this.settled = false;
		this.unsettledSince = null;
		this.onChange?.();
	}

	/** A highlight's place on the page, if it has one. */
	get(id: string): PlacedHighlight | undefined {
		return this.placed.get(id);
	}

	getAll(): Highlight[] {
		return [...this.highlights.values()];
	}

	/** Placed highlights in reading order. */
	getPlaced(): PlacedHighlight[] {
		return [...this.placed.values()].toSorted((a, b) => {
			const relation = a.range.startContainer.compareDocumentPosition(
				b.range.startContainer
			);
			if (relation === 0) return a.range.startOffset - b.range.startOffset;
			return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
		});
	}

	/**
	 * Highlights with no place on the page. Empty until the page has settled,
	 * since before that their text may simply not have loaded.
	 */
	getUnplaced(): Highlight[] {
		return this.settled
			? this.getAll().filter(({ id }) => !this.placed.has(id))
			: [];
	}

	// ─── Geometry and emphasis ───────────────────────────

	/** Client rectangles of a highlight's text, one or more per line. */
	getRects(id: string): DOMRect[] {
		// Measured per text node: a range that encloses whole elements reports
		// their boxes, which are wider than the text in them.
		const probe = document.createRange();
		return (this.placed.get(id)?.segments ?? []).flatMap(
			({ node, start, end }) => {
				if (!node.isConnected || node.length < end) return [];
				probe.setStart(node, start);
				probe.setEnd(node, end);
				return [...probe.getClientRects()].filter(
					(rect) => rect.width > 0 && rect.height > 0
				);
			}
		);
	}

	/**
	 * The highlight under a point, or null.
	 *
	 * `target` is the innermost element there; requiring it to hold the text
	 * keeps a sticky header or dialog covering a highlight from triggering it.
	 */
	hitTest(x: number, y: number, target: Node): PlacedHighlight | null {
		const targetRoot = target.getRootNode();
		const hits = [...this.placed.values()].filter(
			({ highlight, range }) =>
				range.startContainer.getRootNode() === targetRoot &&
				range.intersectsNode(target) &&
				this.getRects(highlight.id).some(
					(rect) =>
						x >= rect.left &&
						x <= rect.right &&
						y >= rect.top &&
						y <= rect.bottom
				)
		);
		// Where highlights overlap, the shortest is the hardest to reach.
		const length = ({ highlight }: PlacedHighlight) =>
			this.placedText.get(highlight.id)?.length ?? 0;
		return hits.toSorted((a, b) => length(a) - length(b))[0] ?? null;
	}

	/** Emphasize one highlight, replacing whichever had that emphasis before. */
	setEmphasis(emphasis: Emphasis, id: string | null): void {
		const previous = this.emphasis.get(emphasis) ?? null;
		if (previous === id) return;
		const from = previous && this.highlights.get(previous);
		if (from) this.painter.clear(emphasisStyle(emphasis, from));
		if (id === null) {
			this.emphasis.delete(emphasis);
			return;
		}
		this.emphasis.set(emphasis, id);
		const placed = this.placed.get(id);
		if (placed) {
			const style = emphasisStyle(emphasis, placed.highlight);
			this.painter.add(style, placed.parts);
		}
	}

	// ─── Following the page ──────────────────────────────

	/** Start following DOM changes. */
	observe(): void {
		if (this.observer) return;
		this.observer = new MutationObserver((records) => this.onMutation(records));
		this.observedRoots = new WeakSet();
		this.observeRoot(document.documentElement);
	}

	destroy(): void {
		this.observer?.disconnect();
		this.observer = null;
		if (this.sweepTimer !== null) clearTimeout(this.sweepTimer);
		if (this.settleTimer !== null) clearTimeout(this.settleTimer);
		this.sweepTimer = null;
		this.settleTimer = null;
		this.clear();
	}

	/** Re-check every highlight against the page now. */
	refresh(): void {
		this.sweep({ force: true });
	}

	private observeRoot(root: Node): void {
		if (!this.observer || this.observedRoots.has(root)) return;
		this.observedRoots.add(root);
		this.observer.observe(root, {
			childList: true,
			characterData: true,
			subtree: true,
		});
	}

	private onMutation(records: MutationRecord[]): void {
		if (this.highlights.size === 0) return;
		const relevant = records.some(({ type, addedNodes, removedNodes }) => {
			if (type === "characterData") return true;
			return [...addedNodes, ...removedNodes].some((node) => !isIgnored(node));
		});
		if (!relevant) return;

		this.scheduleSettle();

		// This runs before the browser paints, so repairing a highlight whose
		// text was just re-rendered means the reader never sees it flicker.
		const torn = [...this.placed.values()].some(({ parts }) =>
			parts.some(
				(range) => range.collapsed || !range.startContainer.isConnected
			)
		);
		// Only the share of the main thread limits this, not the usual gap: a
		// list can re-render several times in a row.
		const affordable =
			this.lastSweepCost <= SYNC_SWEEP_BUDGET_MS &&
			performance.now() - this.lastSweepAt >=
				this.lastSweepCost * SWEEP_COST_MULTIPLE;
		if (torn && affordable) {
			this.sweep();
		} else {
			this.scheduleSweep();
		}
	}

	private sweepGap(): number {
		const gap = Math.max(
			MIN_SWEEP_GAP_MS,
			this.lastSweepCost * SWEEP_COST_MULTIPLE
		);
		return Math.min(MAX_SWEEP_GAP_MS, gap);
	}

	/** Throttled, not debounced: a page that never stops changing still heals. */
	private scheduleSweep(): void {
		if (this.sweepTimer !== null) return;
		const elapsed = performance.now() - this.lastSweepAt;
		this.sweepTimer = setTimeout(
			() => {
				this.sweepTimer = null;
				this.sweep();
			},
			Math.max(16, this.sweepGap() - elapsed)
		);
	}

	private scheduleSettle(): void {
		const now = performance.now();
		this.unsettledSince ??= now;
		if (this.settleTimer !== null) clearTimeout(this.settleTimer);
		const remaining = this.unsettledSince + MAX_SETTLE_WAIT_MS - now;
		this.settleTimer = setTimeout(
			() => {
				this.settleTimer = null;
				this.unsettledSince = null;
				const first = !this.settled;
				this.settled = true;
				const changed = this.sweep({ approximate: true });
				// Unplaced highlights only become reportable now.
				if (first && !changed) this.onChange?.();
			},
			Math.max(0, Math.min(this.settleMs, remaining))
		);
	}

	private isIntact({ highlight, parts }: PlacedHighlight): boolean {
		return (
			parts.every(
				(range) =>
					!range.collapsed &&
					range.startContainer.isConnected &&
					range.endContainer.isConnected
			) && foldText(parts.join("")) === this.placedText.get(highlight.id)
		);
	}

	/**
	 * Bring every highlight in line with the page.
	 * @returns whether any highlight was placed, moved or lost
	 */
	private sweep(
		options: { approximate?: boolean; force?: boolean } = {}
	): boolean {
		const startedAt = performance.now();
		let changed = false;

		for (const placed of this.placed.values()) {
			if (this.isIntact(placed)) continue;
			this.unplace(placed.highlight.id);
			changed = true;
		}

		const wanted = this.getAll().filter(
			({ id }) => (this.placed.get(id)?.confidence ?? 0) < CONFIDENT
		);
		if (wanted.length > 0) {
			const index = new TextIndex(this.root());
			for (const root of index.shadowRoots) this.observeRoot(root);

			const textChanged = index.raw !== this.lastText;
			this.lastText = index.raw;
			if (textChanged || changed || options.force || options.approximate) {
				for (const highlight of wanted) {
					if (this.tryPlace(highlight, index, options.approximate ?? false)) {
						changed = true;
					}
				}
			}
		}

		this.lastSweepAt = performance.now();
		this.lastSweepCost = this.lastSweepAt - startedAt;
		if (changed) this.onChange?.();
		return changed;
	}

	private tryPlace(
		highlight: Highlight,
		index: TextIndex,
		approximate: boolean
	): boolean {
		const { id } = highlight;
		const current = this.placed.get(id);

		let match = anchor(highlight.selector, index, { strict: true });
		const tries = this.approximateTries.get(id) ?? 0;
		if (!(match || current) && approximate && tries < MAX_APPROXIMATE_TRIES) {
			this.approximateTries.set(id, tries + 1);
			match = anchor(highlight.selector, index);
		}
		if (!match || (current && match.confidence <= current.confidence)) {
			return false;
		}

		this.unplace(id);
		this.place({ highlight, ...match }, foldText(match.parts.join("")));
		return true;
	}

	private place(placed: PlacedHighlight, text: string): void {
		const { id, style } = placed.highlight;
		this.placed.set(id, placed);
		this.placedText.set(id, text);
		this.painter.add(style, placed.parts);
		for (const [emphasis, emphasized] of this.emphasis) {
			if (emphasized !== id) continue;
			this.painter.add(emphasisStyle(emphasis, placed.highlight), placed.parts);
		}
		const root = placed.range.startContainer.getRootNode();
		if (root instanceof ShadowRoot) this.onShadowRoot?.(root);
	}

	private unplace(id: string): void {
		const placed = this.placed.get(id);
		if (!placed) return;
		this.painter.delete(placed.highlight.style, placed.parts);
		for (const [emphasis, emphasized] of this.emphasis) {
			if (emphasized !== id) continue;
			const style = emphasisStyle(emphasis, placed.highlight);
			this.painter.delete(style, placed.parts);
		}
		this.placed.delete(id);
		this.placedText.delete(id);
	}
}
