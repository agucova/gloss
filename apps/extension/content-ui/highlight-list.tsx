/**
 * Keyboard and screen-reader access to the highlights on a page.
 *
 * Highlights are painted, not elements, so they cannot take focus. This adds
 * a single stop at the end of the page's tab order that is invisible until
 * focused and opens a list of them.
 */

import type { HighlightManager, PlacedHighlight } from "@gloss/anchoring";

import { createMemo, For, onCleanup, onMount, Show } from "solid-js";

import { truncate } from "./format";
import { CloseIcon } from "./icons";
import { detailsOf } from "./session";
import {
	comments,
	currentUserId,
	incomplete,
	listOpen,
	placements,
	setListOpen,
} from "./store";

const PREVIEW_LENGTH = 140;

export function HighlightList(props: {
	manager: HighlightManager;
	onOpen: (id: string) => void;
}) {
	const placed = createMemo(() => {
		placements();
		return props.manager.getPlaced();
	});
	const unplaced = createMemo(() => {
		placements();
		return props.manager
			.getUnplaced()
			.map((highlight) => detailsOf(highlight).text);
	});
	const total = () => placed().length + unplaced().length;

	return (
		<Show when={total() > 0}>
			<Show
				when={listOpen()}
				fallback={
					<button
						type="button"
						class="gloss-skip-link"
						on:click={() => setListOpen(true)}
					>
						{total()} {total() === 1 ? "highlight" : "highlights"} on this page
					</button>
				}
			>
				<List
					placed={placed()}
					unplaced={unplaced()}
					manager={props.manager}
					onOpen={props.onOpen}
				/>
			</Show>
		</Show>
	);
}

function describeItem({ highlight }: PlacedHighlight): string {
	const { userId, userName } = detailsOf(highlight);
	const author = userId === currentUserId() ? "You" : userName;
	const count = comments().get(highlight.id)?.length ?? 0;
	if (count === 0) return author;
	return `${author} \u00B7 ${count} ${count === 1 ? "note" : "notes"}`;
}

function List(props: {
	placed: PlacedHighlight[];
	unplaced: string[];
	manager: HighlightManager;
	onOpen: (id: string) => void;
}) {
	// oxlint-disable-next-line no-unassigned-vars -- assigned by ref={root}
	let root!: HTMLDivElement;
	onMount(() => root.focus());
	onCleanup(() => props.manager.setEmphasis("hover", null));

	return (
		<div
			ref={root}
			class="gloss-panel gloss-list"
			// oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- <dialog> closes and moves focus on its own terms
			role="dialog"
			aria-label="Highlights on this page"
			tabIndex={-1}
			on:keydown={(event: KeyboardEvent) => {
				if (event.key === "Escape") setListOpen(false);
			}}
		>
			<header class="gloss-panel-header">
				<strong class="gloss-panel-title">Highlights on this page</strong>
				<button
					type="button"
					class="gloss-icon-button"
					aria-label="Close"
					on:click={() => setListOpen(false)}
				>
					<CloseIcon />
				</button>
			</header>
			<div class="gloss-notes">
				<For each={props.placed}>
					{(item) => (
						<button
							type="button"
							class="gloss-list-item"
							on:focus={() =>
								props.manager.setEmphasis("hover", item.highlight.id)
							}
							on:click={() => {
								setListOpen(false);
								props.onOpen(item.highlight.id);
							}}
						>
							<span>
								{truncate(detailsOf(item.highlight).text, PREVIEW_LENGTH)}
							</span>
							<span class="gloss-muted">{describeItem(item)}</span>
						</button>
					)}
				</For>
				<Show when={props.unplaced.length > 0}>
					<p class="gloss-muted">No longer found on this page</p>
					<For each={props.unplaced}>
						{(text) => (
							<p class="gloss-list-item">{truncate(text, PREVIEW_LENGTH)}</p>
						)}
					</For>
				</Show>
				<Show when={incomplete()}>
					<p class="gloss-muted">There may be more that didn't load</p>
				</Show>
			</div>
		</div>
	);
}
