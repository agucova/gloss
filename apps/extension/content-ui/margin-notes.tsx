/**
 * Previews of notes, alongside the lines they are about.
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

import type { Comment } from "../utils/messages";

import { formatRelativeTime, truncate } from "./format";
import { type Anchor, chooseSide, getAnchor } from "./geometry";
import { NoteIcon } from "./icons";
import {
	comments,
	notesVisible,
	panel,
	placements,
	setPanel,
	viewport,
} from "./store";

const GAP = 20;
const STACK_GAP = 8;
const ESTIMATED_HEIGHT = 48;

const WIDTHS = { full: 220, compact: 140, pill: 44 };
type Size = keyof typeof WIDTHS;

interface Placement {
	left: number;
	top: number;
	size: Size;
}

/** The widest preview that fits in the right margin without covering anything. */
function sizeFor(anchor: Anchor): Size {
	const fits = (width: number) =>
		chooseSide(anchor, { minWidth: width, width, height: ESTIMATED_HEIGHT }) ===
		"right";
	if (fits(WIDTHS.full)) return "full";
	return fits(WIDTHS.compact) ? "compact" : "pill";
}

export function MarginNotes(props: { manager: HighlightManager }) {
	const [layout, setLayout] = createSignal<ReadonlyMap<string, Placement>>(
		new Map()
	);
	const elements = new Map<string, HTMLElement>();
	/** Decided once per window width, so that notes hold still on scrolling. */
	const sizes = new Map<string, Size>();
	let sizedFor = 0;
	// Heights are only known once notes are drawn at the width chosen for them.
	const [heights, setHeights] = createSignal(0);
	const resizes = new ResizeObserver(() => setHeights((n) => n + 1));
	onCleanup(() => resizes.disconnect());

	const items = createMemo(() => {
		placements();
		if (!notesVisible()) return [];
		return props.manager
			.getPlaced()
			.map(({ highlight }) => highlight.id)
			.filter((id) => comments().get(id)?.length !== 0 && comments().has(id));
	});

	createEffect(() => {
		viewport();
		heights();
		const viewWidth = document.documentElement.clientWidth;
		const next = new Map<string, Placement>();
		const anchors = items()
			.flatMap((id) => {
				const anchor = getAnchor(props.manager, id);
				return anchor ? [{ id, anchor }] : [];
			})
			.toSorted((a, b) => a.anchor.line.top - b.anchor.line.top);

		let floor = Number.NEGATIVE_INFINITY;
		for (const { id, anchor } of anchors) {
			const { line, column } = anchor;
			if (sizedFor !== viewWidth) sizes.clear();
			sizedFor = viewWidth;
			const isPreviewable = comments().get(id) !== null;
			const size = isPreviewable ? (sizes.get(id) ?? sizeFor(anchor)) : "pill";
			// Off screen there is nothing to test against, so decide later.
			const onScreen = line.bottom > 0 && line.top < window.innerHeight;
			if (onScreen && isPreviewable) sizes.set(id, size);
			// Notes on neighboring lines stack instead of covering each other.
			const top = Math.max(line.top, floor);
			const left =
				size === "pill"
					? Math.min(column.right + 4, viewWidth - WIDTHS.pill - 4)
					: column.right + GAP;
			next.set(id, { left, top, size });
			floor =
				top + (elements.get(id)?.offsetHeight ?? ESTIMATED_HEIGHT) + STACK_GAP;
		}
		setLayout(next);
	});

	return (
		<For each={items()}>
			{(id) => (
				<Show when={panel()?.highlightId !== id && layout().get(id)}>
					{(placement) => (
						<MarginNote
							notes={comments().get(id) ?? null}
							placement={placement()}
							ref={(element) => {
								elements.set(id, element);
								resizes.observe(element);
							}}
							onOpen={() =>
								setPanel({ highlightId: id, line: 0, focusInput: false })
							}
							onHover={(hovered) =>
								props.manager.setEmphasis("hover", hovered ? id : null)
							}
						/>
					)}
				</Show>
			)}
		</For>
	);
}

function MarginNote(props: {
	/** Null if they are only loaded on opening. */
	notes: Comment[] | null;
	placement: Placement;
	ref: (element: HTMLElement) => void;
	onOpen: () => void;
	onHover: (hovered: boolean) => void;
}) {
	const latest = createMemo(() =>
		props.notes?.toSorted((a, b) => b._creationTime - a._creationTime).at(0)
	);
	const author = () => latest()?.author?.name ?? "Someone";
	const label = () => {
		if (!props.notes) return "Open to load notes";
		const count = props.notes.length;
		const prefix = count === 1 ? "Note" : `${count} notes, latest`;
		return `${prefix} by ${author()}: ${truncate(latest()?.content ?? "", 150)}`;
	};

	return (
		<button
			ref={props.ref}
			type="button"
			class={`gloss-margin-note gloss-margin-note-${props.placement.size}`}
			aria-label={label()}
			style={{
				left: `${props.placement.left}px`,
				top: `${props.placement.top}px`,
				width: `${WIDTHS[props.placement.size]}px`,
			}}
			on:click={() => props.onOpen()}
			on:pointerenter={() => props.onHover(true)}
			on:pointerleave={() => props.onHover(false)}
		>
			<Show
				when={props.placement.size !== "pill"}
				fallback={
					<>
						<NoteIcon size={13} />
						{props.notes?.length}
					</>
				}
			>
				<span class="gloss-margin-note-author">
					{author()}
					<Show when={props.placement.size === "full"}>
						<span class="gloss-muted">
							{" "}
							{formatRelativeTime(latest()?._creationTime ?? 0)}
						</span>
					</Show>
				</span>
				<span class="gloss-margin-note-text">{latest()?.content}</span>
				<Show when={(props.notes?.length ?? 0) > 1}>
					<span class="gloss-muted">
						+{(props.notes?.length ?? 0) - 1} more
					</span>
				</Show>
			</Show>
		</button>
	);
}
