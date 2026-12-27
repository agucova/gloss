/**
 * Counts the notes on a page. Click to list them; drag to another corner, or
 * onto the drop zone to turn Gloss off for the site. Where the corner has text
 * under it, this shrinks to a tab in whatever room there is at the edge.
 */

import type { HighlightManager } from "@gloss/anchoring";

import {
	createEffect,
	createMemo,
	createSignal,
	For,
	onCleanup,
	Show,
} from "solid-js";

import { type IndicatorCorner, siteName } from "./domain-settings";
import { Face } from "./face";
import { type Box, PageContent, viewWidth } from "./geometry";
import { BlockIcon, NoteIcon } from "./icons";
import {
	comments,
	corner,
	listOpen,
	placements,
	setListOpen,
	viewport,
} from "./store";

const MAX_FACES = 4;
const DRAG_THRESHOLD = 5;
const DROP_ZONE_PADDING = 16;

const CORNER_GAP = 16;
const PILL_HEIGHT = 34;
const TAB_HEIGHT = 40;
const TAB_WIDTHS = [22, 18, 14, 8, 4];
const TAB_SHIFTS = [0, 56, 112, 168, 224];
/** Narrower than this, a tab has no room for its count. */
const READABLE_TAB = 14;
const SETTLE_MS = 150;

/** Where a control of some size would be in a corner. */
function cornerBox(at: IndicatorCorner, width: number, gap: number): Box {
	const height = gap === 0 ? TAB_HEIGHT : PILL_HEIGHT;
	return {
		left: at.endsWith("left") ? gap : viewWidth() - width - gap,
		top: at.startsWith("top")
			? CORNER_GAP
			: window.innerHeight - height - CORNER_GAP,
		width,
		height,
	};
}

/** A tab at the edge of the window, some way from its corner. */
interface Tab {
	width: number;
	shift: number;
}

/** What to show instead of the whole control: nothing if that fits. */
function chooseTab(at: IndicatorCorner, pillWidth: number): Tab | null {
	const content = new PageContent();
	const pill = cornerBox(at, pillWidth, CORNER_GAP);
	// In a column of text the corner is often between two lines. Looking at the
	// whole side keeps this from changing shape with every scroll.
	const rows = Array.from({ length: 10 }, (_, i) => ({
		...pill,
		height: 12,
		top: (window.innerHeight * (i + 0.5)) / 10,
	}));
	const crowded = rows.filter((row) => content.covers(row)).length;
	if (crowded < 3 && !content.covers(pill)) return null;

	const down = at.startsWith("top") ? 1 : -1;
	const isFree = ({ width, shift }: Tab) => {
		const box = cornerBox(at, width, 0);
		return !content.covers({ ...box, top: box.top + shift });
	};
	const tabs = TAB_WIDTHS.flatMap((width) =>
		TAB_SHIFTS.map((shift) => ({ width, shift: shift * down }))
	);
	// Best is the corner itself, as long as the count can be read there.
	return (
		tabs.find(
			(tab) => tab.shift === 0 && tab.width >= READABLE_TAB && isFree(tab)
		) ??
		tabs.find(isFree) ?? { width: 0, shift: 0 }
	);
}

function nearestCorner(x: number, y: number): IndicatorCorner {
	const vertical = y < window.innerHeight / 2 ? "top" : "bottom";
	const horizontal = x < window.innerWidth / 2 ? "left" : "right";
	return `${vertical}-${horizontal}`;
}

export function Indicator(props: {
	manager: HighlightManager;
	onMove: (corner: IndicatorCorner) => void;
	onDisableSite: () => void;
}) {
	let dropZone: HTMLDivElement | undefined;
	let start: { x: number; y: number } | null = null;
	let dragged = false;
	const [offset, setOffset] = createSignal<{ x: number; y: number } | null>(
		null
	);
	const [button, setButton] = createSignal<HTMLElement>();
	const [tab, setTab] = createSignal<Tab | null>(null);
	/** Of the whole control, which it doesn't have while it is a tab. */
	let pillWidth = 60;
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
		if (hasMore) return `${count}+ comments on this page`;
		return `${count} ${count === 1 ? "comment" : "comments"} on this page`;
	};

	createEffect(() => {
		viewport();
		placements();
		summary();
		const at = corner();
		const element = button();
		if (!element) return;
		const timer = setTimeout(() => {
			if (start) return;
			if (tab() === null) pillWidth = element.offsetWidth;
			setTab(chooseTab(at, pillWidth));
		}, SETTLE_MS);
		onCleanup(() => clearTimeout(timer));
	});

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
			<div
				id="gloss-indicator"
				class={`gloss-indicator gloss-${corner()}`}
				classList={{ "gloss-at-edge": tab() !== null }}
			>
				<button
					ref={setButton}
					type="button"
					class="gloss-indicator-button"
					classList={{
						"gloss-dragging": offset() !== null,
						"gloss-tab": tab() !== null,
					}}
					hidden={tab()?.width === 0}
					style={{
						width: tab() ? `${tab()?.width}px` : undefined,
						transform: `translateY(${tab()?.shift ?? 0}px)`,
						translate: offset()
							? `${offset()?.x}px ${offset()?.y}px`
							: undefined,
					}}
					aria-expanded={listOpen()}
					aria-label={label()}
					title={label()}
					on:pointerdown={onPointerDown}
					on:pointermove={onPointerMove}
					on:pointerup={onPointerUp}
					on:pointercancel={endDrag}
					on:click={() => {
						// A drag also ends in a click.
						if (!dragged) setListOpen(!listOpen());
						dragged = false;
					}}
				>
					<Show when={tab() === null}>
						<NoteIcon />
					</Show>
					<Show when={(tab()?.width ?? READABLE_TAB) >= READABLE_TAB}>
						<span>
							{summary().count}
							{summary().hasMore && "+"}
						</span>
					</Show>
					<Show when={tab() === null}>
						<span class="gloss-faces">
							<For each={summary().authors.slice(0, MAX_FACES)}>
								{(author) => (
									<Face
										personId={author._id}
										name={author.name}
										image={author.image}
										size={20}
									/>
								)}
							</For>
						</span>
					</Show>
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
