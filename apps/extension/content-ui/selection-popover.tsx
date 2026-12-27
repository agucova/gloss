/**
 * The buttons offered next to a text selection, and who will see the result.
 */

import {
	createEffect,
	createMemo,
	createSignal,
	For,
	on,
	onCleanup,
	Show,
} from "solid-js";

import type { PageSelection } from "./selection";

import { type Audience, audiences, defaultAudience } from "./audience";
import { clamp, EDGE, viewWidth } from "./geometry";
import { HighlighterIcon, NoteIcon } from "./icons";
import { isPrivateWindow } from "./session";
import {
	currentUserId,
	selection,
	setSelection,
	userSettings,
	viewport,
} from "./store";

const GAP = 10;

export interface HighlightOptions {
	/** Open a field to comment in as well. */
	note: boolean;
	audience: Audience | null;
}

/** Below the selected words, or above them. Never over them, if it can be. */
function placeBy(
	range: Range,
	size: { width: number; height: number }
): { left: number; top: number } | null {
	const lines = [...range.getClientRects()].filter(({ width }) => width > 0);
	const last = lines.at(-1);
	if (!last) return null;
	const top = Math.min(...lines.map((line) => line.top));
	const bottom = Math.max(...lines.map((line) => line.bottom));
	const viewHeight = window.innerHeight;
	if (bottom < 0 || top > viewHeight) return null;

	const lowest = viewHeight - size.height - EDGE;
	const below = bottom + GAP;
	const above = top - GAP - size.height;
	return {
		// Where the selection ends is where the pointer or caret already is.
		left: clamp(
			last.right - size.width / 2,
			EDGE,
			Math.max(EDGE, viewWidth() - size.width - EDGE)
		),
		// Words that fill the whole window leave room on neither side.
		top: below > lowest && above >= EDGE ? above : clamp(below, EDGE, lowest),
	};
}

export function SelectionPopover(props: {
	onHighlight: (page: PageSelection, options: HighlightOptions) => void;
}) {
	/** Picked for this selection only. */
	const [picked, setPicked] = createSignal<string | null>(null);
	const [size, setSize] = createSignal<{
		width: number;
		height: number;
	} | null>(null);
	createEffect(
		on(selection, (current) => {
			if (!current) setPicked(null);
		})
	);

	const audience = (): Audience | null => {
		if (!currentUserId()) return null;
		return (
			audiences(userSettings()).find(({ id }) => id === picked()) ??
			defaultAudience(userSettings(), isPrivateWindow())
		);
	};
	const position = createMemo(() => {
		viewport();
		const page = selection();
		return page && placeBy(page.range, size() ?? { width: 0, height: 0 });
	});

	const highlight = (note: boolean) => {
		const page = selection();
		if (!page) return;
		const options = { note, audience: audience() };
		setSelection(null);
		window.getSelection()?.removeAllRanges();
		props.onHighlight(page, options);
	};

	const measure = (element: HTMLElement) => {
		const observer = new ResizeObserver(() =>
			setSize({ width: element.offsetWidth, height: element.offsetHeight })
		);
		observer.observe(element);
		onCleanup(() => {
			observer.disconnect();
			setSize(null);
		});
	};

	return (
		<Show when={position()}>
			{(at) => (
				<div
					ref={measure}
					id="gloss-selection-popover"
					class="gloss-popover"
					role="toolbar"
					aria-label="Gloss"
					style={{
						left: `${at().left}px`,
						top: `${at().top}px`,
						opacity: size() ? undefined : 0,
					}}
					on:mousedown={(event) => {
						// Pressing a button must not clear the selection it acts on. The
						// menu needs the press to open, and leaves the selection alone.
						if (!(event.target instanceof HTMLSelectElement)) {
							event.preventDefault();
						}
					}}
				>
					<button
						type="button"
						class="gloss-popover-button gloss-popover-primary"
						aria-label="Highlight"
						title="Highlight"
						on:click={() => highlight(false)}
					>
						<HighlighterIcon />
						<span class="gloss-popover-label">Highlight</span>
					</button>
					<Show when={audience()}>
						{(current) => (
							<>
								<button
									type="button"
									class="gloss-popover-button"
									aria-label="Comment"
									title="Highlight and comment"
									on:click={() => highlight(true)}
								>
									<NoteIcon />
									<span class="gloss-popover-label">Comment</span>
								</button>
								<select
									class="gloss-visibility gloss-popover-audience"
									aria-label="Who can see this highlight"
									title="Who can see this highlight"
									on:change={(event) => setPicked(event.currentTarget.value)}
								>
									<For each={audiences(userSettings())}>
										{({ id, label }) => (
											<option value={id} selected={id === current().id}>
												{label}
											</option>
										)}
									</For>
								</select>
							</>
						)}
					</Show>
				</div>
			)}
		</Show>
	);
}
