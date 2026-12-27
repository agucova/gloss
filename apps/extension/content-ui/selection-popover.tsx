/**
 * The buttons offered next to a text selection.
 */

import { createMemo, Show } from "solid-js";

import type { PageSelection } from "./selection";

import { clamp, EDGE } from "./geometry";
import { HighlighterIcon, NoteIcon } from "./icons";
import { currentUserId, selection, setSelection, viewport } from "./store";

const WIDTH = 76;
const HEIGHT = 42;

export function SelectionPopover(props: {
	onHighlight: (page: PageSelection, options: { note: boolean }) => void;
}) {
	const position = createMemo(() => {
		viewport();
		const page = selection();
		if (!page) return null;
		// The end of the selection is where the pointer or caret already is.
		const last = [...page.range.getClientRects()].at(-1);
		if (!last || last.bottom < 0 || last.top > window.innerHeight) return null;
		const above = last.top - HEIGHT - 8;
		return {
			left: clamp(
				last.right - WIDTH / 2,
				EDGE,
				document.documentElement.clientWidth - WIDTH - EDGE
			),
			top: above > EDGE ? above : last.bottom + 8,
		};
	});

	const highlight = (note: boolean) => {
		const page = selection();
		if (!page) return;
		setSelection(null);
		window.getSelection()?.removeAllRanges();
		props.onHighlight(page, { note });
	};

	return (
		<Show when={position()}>
			{(at) => (
				<div
					id="gloss-selection-popover"
					class="gloss-popover"
					role="toolbar"
					aria-label="Gloss"
					style={{ left: `${at().left}px`, top: `${at().top}px` }}
					// Pressing a button must not clear the selection it acts on.
					on:mousedown={(event) => event.preventDefault()}
				>
					<button
						type="button"
						class="gloss-popover-button gloss-popover-primary"
						aria-label="Highlight"
						title="Highlight"
						on:click={() => highlight(false)}
					>
						<HighlighterIcon />
					</button>
					<Show when={currentUserId()}>
						<button
							type="button"
							class="gloss-popover-button"
							aria-label="Add a note"
							title="Highlight and add a note"
							on:click={() => highlight(true)}
						>
							<NoteIcon />
						</button>
					</Show>
				</div>
			)}
		</Show>
	);
}
