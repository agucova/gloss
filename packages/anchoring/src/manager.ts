/**
 * HighlightManager - SPA-aware highlight lifecycle management.
 *
 * Coordinates between anchoring, highlighting, and observers to provide
 * a high-level API for managing highlights in browser extensions.
 */

import type {
	ActiveHighlight,
	AnchorResult,
	AnnotationSelector,
	Highlight,
	HighlightColor,
	HighlightEvent,
	HighlightManagerOptions,
	HighlightManagerState,
} from "./types";

import { anchor } from "./anchor";
import { describe, describeSelection } from "./describe";
import { highlightRange, injectHighlightStyles } from "./highlight";
import { DomMutationObserver } from "./observers/mutation";
import { type TextIndex, buildTextIndex } from "./utils/text";

/** Default highlight color (semi-transparent yellow) */
const DEFAULT_COLOR = "rgba(255, 235, 59, 0.4)";

/** Default debounce interval for re-anchoring */
const DEFAULT_DEBOUNCE_MS = 100;

/**
 * Whether a live highlight has lost its DOM elements.
 *
 * Partial loss counts: once any `<mark>` is gone the highlight no longer
 * covers its full text, and re-anchoring rebuilds it in one piece. Highlights
 * that produced no elements at all (an empty range) are left alone — there is
 * nothing to lose, and demoting them would retry them on every tick forever.
 */
function isDetached(active: ActiveHighlight): boolean {
	return (
		active.elements.length > 0 &&
		active.elements.some((element) => !element.isConnected)
	);
}

/**
 * High-level manager for highlight lifecycle in SPAs.
 *
 * Features:
 * - Add/remove highlights with automatic anchoring
 * - Create highlights from user selection
 * - DOM mutation watching (re-anchors orphaned highlights)
 * - Recovery of highlights whose elements a re-render threw away
 * - Event callbacks for highlight interactions
 *
 * Navigation is the host application's concern: the manager can tear
 * highlights down but has no way to fetch the next page's highlights, so the
 * app detects navigation and calls `clear()` followed by `load()`.
 *
 * @example
 * ```typescript
 * const manager = new HighlightManager({
 *   onEvent: (event) => {
 *     if (event.type === 'click') {
 *       showHighlightPopover(event.highlightId);
 *     }
 *   },
 * });
 *
 * // Load saved highlights
 * await manager.load(savedHighlights);
 *
 * // Start observing
 * manager.observe();
 *
 * // Create from selection
 * document.addEventListener('mouseup', () => {
 *   const selector = manager.createFromSelection('new-id', '#ffff00');
 *   if (selector) {
 *     saveToDatabase(selector);
 *   }
 * });
 * ```
 */
export class HighlightManager {
	private readonly root: Element;
	private readonly debounceMs: number;
	private readonly defaultColor: HighlightColor;
	private readonly onEvent: ((event: HighlightEvent) => void) | undefined;

	// State
	private readonly highlights = new Map<string, ActiveHighlight>();
	private readonly orphaned = new Set<string>();
	private readonly pendingHighlights = new Map<string, Highlight>();

	// Observers
	private mutationObserver: DomMutationObserver | null = null;
	private isObserving = false;

	constructor(options: HighlightManagerOptions = {}) {
		this.root = options.root ?? document.body;
		this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
		this.defaultColor = options.defaultColor ?? DEFAULT_COLOR;
		this.onEvent = options.onEvent;
	}

	// =========================================================================
	// Core API
	// =========================================================================

	/**
	 * Add a highlight to the page.
	 *
	 * @param highlight - The highlight to add
	 * @returns AnchorResult if successful, null if orphaned
	 */
	add(highlight: Highlight): AnchorResult | null {
		// Adding a highlight whose ID already exists must replace the prior DOM
		// overlay. Without this, repeated loads (SPA nav, bridge refresh, retries)
		// leak the old <mark> elements and stack overlays on top of each other.
		const existing = this.highlights.get(highlight.id);
		if (existing) {
			existing.cleanup();
			this.highlights.delete(highlight.id);
		}

		// Try to anchor
		const result = anchor(highlight.selector, { root: this.root });

		if (!result) {
			// Store as orphaned for later retry
			this.markOrphaned(highlight);
			return null;
		}

		this.install(highlight, result);
		return result;
	}

	/**
	 * Remove a highlight by ID.
	 */
	remove(id: string): boolean {
		const active = this.highlights.get(id);
		if (active) {
			active.cleanup();
			this.highlights.delete(id);
			return true;
		}

		// Also remove from orphaned/pending
		this.orphaned.delete(id);
		this.pendingHighlights.delete(id);
		return false;
	}

	/**
	 * Load multiple highlights.
	 *
	 * @returns Map of ID to success status
	 */
	load(highlights: Highlight[]): Map<string, boolean> {
		const results = new Map<string, boolean>();

		for (const highlight of highlights) {
			const result = this.add(highlight);
			results.set(highlight.id, result !== null);
		}

		return results;
	}

	/**
	 * Clear all highlights.
	 */
	clear(): void {
		// Clean up DOM
		for (const active of this.highlights.values()) {
			active.cleanup();
		}

		// Clear state
		this.highlights.clear();
		this.orphaned.clear();
		this.pendingHighlights.clear();
	}

	/**
	 * Create a highlight from the current browser selection.
	 *
	 * @param id - Unique ID for the new highlight
	 * @param color - Optional color
	 * @returns The selector if created, null if no valid selection
	 */
	createFromSelection(
		id: string,
		color?: HighlightColor
	): AnnotationSelector | null {
		const selector = describeSelection({ root: this.root });
		if (!selector) {
			return null;
		}

		// Add the highlight immediately
		const highlight: Highlight = { id, selector, color };
		this.add(highlight);

		return selector;
	}

	/**
	 * Create a highlight from a DOM Range.
	 */
	createFromRange(
		id: string,
		range: Range,
		color?: HighlightColor
	): AnnotationSelector | null {
		try {
			const selector = describe(range, { root: this.root });
			const highlight: Highlight = { id, selector, color };
			this.add(highlight);
			return selector;
		} catch {
			return null;
		}
	}

	// =========================================================================
	// Observation
	// =========================================================================

	/**
	 * Start observing DOM mutations.
	 *
	 * Every debounced mutation tick runs `refresh()`, which is what keeps
	 * highlights alive on pages that rewrite their content after load.
	 */
	observe(): void {
		if (this.isObserving) {
			return;
		}
		this.isObserving = true;

		// Inject default styles
		injectHighlightStyles();

		// Watch for DOM mutations
		this.mutationObserver = new DomMutationObserver(
			this.root,
			() => this.refresh(),
			{ debounceMs: this.debounceMs }
		);
		this.mutationObserver.start();
	}

	/**
	 * Stop observing.
	 */
	stopObserving(): void {
		if (!this.isObserving) {
			return;
		}
		this.isObserving = false;

		this.mutationObserver?.stop();
		this.mutationObserver = null;
	}

	/**
	 * Reconcile every highlight with the current DOM.
	 *
	 * Two things can happen between ticks: a re-render can throw away the
	 * `<mark>` elements of a highlight the manager still considers live, and
	 * content an orphan needs can appear. Both are handled here — detached
	 * highlights are demoted to orphans, then every orphan is retried.
	 *
	 * Runs automatically on each debounced mutation tick while observing; call
	 * it directly after changing the page in a way the observer cannot see.
	 */
	refresh(): void {
		this.dropDetached();

		if (this.orphaned.size === 0) {
			return;
		}

		// One text snapshot serves the whole sweep. Installing a highlight
		// splits text nodes but leaves the characters in them untouched, so the
		// index stays accurate as orphans are restored one by one.
		this.reanchorOrphaned(buildTextIndex(this.root));
	}

	/**
	 * Clean up everything.
	 */
	destroy(): void {
		this.stopObserving();
		this.clear();
	}

	// =========================================================================
	// State Access
	// =========================================================================

	/**
	 * Get current state.
	 */
	getState(): HighlightManagerState {
		return {
			highlights: new Map(this.highlights),
			orphaned: new Set(this.orphaned),
			url: location.href,
		};
	}

	/**
	 * Get a highlight by ID.
	 */
	get(id: string): ActiveHighlight | undefined {
		return this.highlights.get(id);
	}

	/**
	 * Check if a highlight exists.
	 */
	has(id: string): boolean {
		return this.highlights.has(id) || this.orphaned.has(id);
	}

	/**
	 * Get all highlight IDs.
	 */
	getIds(): string[] {
		return Array.from(this.highlights.keys());
	}

	/**
	 * Get orphaned highlight IDs.
	 */
	getOrphanedIds(): string[] {
		return Array.from(this.orphaned);
	}

	/**
	 * Check if observing.
	 */
	isActive(): boolean {
		return this.isObserving;
	}

	// =========================================================================
	// Private Methods
	// =========================================================================

	/**
	 * Wrap an anchored range in `<mark>` elements and record it as live.
	 */
	private install(highlight: Highlight, result: AnchorResult): void {
		const color = highlight.color ?? this.defaultColor;
		const { elements, cleanup } = highlightRange(result.range, {
			id: highlight.id,
			color,
			onClick: (event) =>
				this.emitEvent({ type: "click", highlightId: highlight.id, event }),
			onMouseEnter: (event) =>
				this.emitEvent({
					type: "mouseenter",
					highlightId: highlight.id,
					event,
				}),
			onMouseLeave: (event) =>
				this.emitEvent({
					type: "mouseleave",
					highlightId: highlight.id,
					event,
				}),
		});

		const active: ActiveHighlight = {
			highlight,
			range: result.range,
			elements,
			method: result.method,
			cleanup,
		};

		this.highlights.set(highlight.id, active);
		this.orphaned.delete(highlight.id);
		this.pendingHighlights.delete(highlight.id);

		this.emitEvent({
			type: "anchored",
			highlightId: highlight.id,
			method: result.method,
		});
	}

	/**
	 * Record a highlight as orphaned so later sweeps retry it.
	 */
	private markOrphaned(highlight: Highlight): void {
		this.orphaned.add(highlight.id);
		this.pendingHighlights.set(highlight.id, highlight);
		this.emitEvent({ type: "orphaned", highlightId: highlight.id });
	}

	/**
	 * Demote highlights whose `<mark>` elements have left the document.
	 *
	 * A framework that re-renders a subtree after we anchored into it discards
	 * our elements silently: the highlight is invisible on screen yet still
	 * recorded as live, so nothing would ever retry it and it stays lost for
	 * the rest of the page view. Putting it back in the orphan set hands it to
	 * the re-anchor sweep, which restores it against the new markup.
	 */
	private dropDetached(): void {
		const detached: ActiveHighlight[] = [];
		for (const active of this.highlights.values()) {
			if (isDetached(active)) {
				detached.push(active);
			}
		}

		for (const active of detached) {
			// Unwraps whichever marks survive; ones already discarded with the old
			// subtree have no parent left to restore and are skipped.
			active.cleanup();
			this.highlights.delete(active.highlight.id);
			this.markOrphaned(active.highlight);
		}
	}

	/**
	 * Try to re-anchor orphaned highlights against a snapshot of the DOM.
	 *
	 * Every orphan searches the same `textIndex`. Letting each call build its
	 * own would extract and normalize the entire document once per orphan, and
	 * on a page that mutates continuously — ads, lazy images, infinite scroll —
	 * that work lands on the main thread faster than the debounce can settle.
	 */
	private reanchorOrphaned(textIndex: TextIndex): void {
		const orphanedIds = Array.from(this.orphaned);

		for (const id of orphanedIds) {
			const highlight = this.pendingHighlights.get(id);
			if (!highlight) {
				this.orphaned.delete(id);
				continue;
			}

			// Try to anchor again. install() clears the orphan bookkeeping, so a
			// successful retry costs exactly one anchoring pass.
			const result = anchor(highlight.selector, {
				root: this.root,
				textIndex,
			});
			if (result) {
				this.install(highlight, result);
			}
		}
	}

	/**
	 * Emit an event to the callback.
	 */
	private emitEvent(event: HighlightEvent): void {
		this.onEvent?.(event);
	}
}
