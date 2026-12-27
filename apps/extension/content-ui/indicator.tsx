/**
 * Shows that a page has notes. Click to show them; drag to another corner,
 * or onto the drop zone to turn Gloss off for the site.
 */

import type { HighlightManager } from "@gloss/anchoring";

import { createMemo, createSignal, For, Show } from "solid-js";

import { type IndicatorCorner, siteName } from "./domain-settings";
import { getInitials } from "./format";
import { BlockIcon, NoteIcon } from "./icons";
import { comments, corner, notesVisible, placements } from "./store";

const MAX_AVATARS = 3;
const DRAG_THRESHOLD = 5;
const DROP_ZONE_PADDING = 16;

function nearestCorner(x: number, y: number): IndicatorCorner {
	const vertical = y < window.innerHeight / 2 ? "top" : "bottom";
	const horizontal = x < window.innerWidth / 2 ? "left" : "right";
	return `${vertical}-${horizontal}`;
}

export function Indicator(props: {
	manager: HighlightManager;
	onToggle: () => void;
	onMove: (corner: IndicatorCorner) => void;
	onDisableSite: () => void;
}) {
	let dropZone: HTMLDivElement | undefined;
	let start: { x: number; y: number } | null = null;
	let dragged = false;
	const [offset, setOffset] = createSignal<{ x: number; y: number } | null>(
		null
	);
	const [overDropZone, setOverDropZone] = createSignal(false);

	const summary = createMemo(() => {
		placements();
		const threads = props.manager
			.getPlaced()
			.map(({ highlight }) => comments().get(highlight.id));
		const notes = threads.flatMap((thread) => thread ?? []);
		const authors = new Map(
			notes.flatMap(({ author }) => (author ? [[author._id, author]] : []))
		);
		return {
			count: notes.length,
			hasMore: threads.includes(null),
			authors: [...authors.values()],
		};
	});
	const label = () => {
		const { count, hasMore } = summary();
		if (hasMore) return `${count}+ notes on this page`;
		return `${count} ${count === 1 ? "note" : "notes"} on this page`;
	};

	const endDrag = () => {
		start = null;
		setOffset(null);
		setOverDropZone(false);
	};

	const onPointerDown = (event: PointerEvent) => {
		if (event.button !== 0) return;
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
		start = { x: event.clientX, y: event.clientY };
		dragged = false;
	};

	const onPointerMove = (event: PointerEvent) => {
		if (!start) return;
		const x = event.clientX - start.x;
		const y = event.clientY - start.y;
		if (!dragged && Math.hypot(x, y) < DRAG_THRESHOLD) return;
		dragged = true;
		setOffset({ x, y });
		const zone = dropZone?.getBoundingClientRect();
		setOverDropZone(
			zone !== undefined &&
				event.clientX >= zone.left - DROP_ZONE_PADDING &&
				event.clientX <= zone.right + DROP_ZONE_PADDING &&
				event.clientY >= zone.top - DROP_ZONE_PADDING &&
				event.clientY <= zone.bottom + DROP_ZONE_PADDING
		);
	};

	const onPointerUp = (event: PointerEvent) => {
		if (!start) return;
		const disable = overDropZone();
		endDrag();
		if (disable) props.onDisableSite();
		else if (dragged) props.onMove(nearestCorner(event.clientX, event.clientY));
	};

	return (
		<Show when={summary().count > 0 || summary().hasMore}>
			<div id="gloss-indicator" class={`gloss-indicator gloss-${corner()}`}>
				<button
					type="button"
					class="gloss-indicator-button"
					classList={{ "gloss-dragging": offset() !== null }}
					style={{
						translate: offset()
							? `${offset()?.x}px ${offset()?.y}px`
							: undefined,
					}}
					aria-pressed={notesVisible()}
					aria-label={label()}
					title={notesVisible() ? "Hide notes" : "Show notes"}
					on:pointerdown={onPointerDown}
					on:pointermove={onPointerMove}
					on:pointerup={onPointerUp}
					on:pointercancel={endDrag}
					on:click={() => {
						// A drag also ends in a click.
						if (!dragged) props.onToggle();
						dragged = false;
					}}
				>
					<NoteIcon />
					<span>
						{summary().count}
						{summary().hasMore && "+"}
					</span>
					<span class="gloss-avatars">
						<For each={summary().authors.slice(0, MAX_AVATARS)}>
							{(author) => (
								<span class="gloss-avatar" title={author.name}>
									<Show when={author.image} fallback={getInitials(author.name)}>
										{(image) => (
											<img
												referrerPolicy="no-referrer"
												src={image()}
												alt=""
												draggable={false}
											/>
										)}
									</Show>
								</span>
							)}
						</For>
					</span>
				</button>
			</div>
			<Show when={offset()}>
				<div
					ref={(element) => {
						dropZone = element;
					}}
					class="gloss-drop-zone"
					classList={{ "gloss-drop-zone-active": overDropZone() }}
				>
					<BlockIcon />
					Turn off on {siteName()}
				</div>
			</Show>
		</Show>
	);
}
