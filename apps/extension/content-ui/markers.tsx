/**
 * Who marked a line, shown beside it: a note, a face, or a tick at the edge of
 * the window, depending on how much room the page leaves. Never over the
 * page's own text, so some have no marker. The corner count lists them all.
 */

import type { HighlightManager } from "@gloss/anchoring";

import {
	createEffect,
	createMemo,
	createSignal,
	For,
	Match,
	onCleanup,
	Show,
	Switch,
	untrack,
} from "solid-js";

import type { Comment } from "../utils/messages";

import { Face } from "./face";
import { formatRelativeTime, inOrder, savedTime, truncate } from "./format";
import {
	type Anchor,
	type Box,
	getAnchor,
	intersects,
	PageContent,
	viewWidth,
} from "./geometry";
import { NoteIcon } from "./icons";
import { pageStyleOf } from "./people";
import { detailsOf, type HighlightDetails, isUnsaved } from "./session";
import {
	comments,
	currentUserId,
	notesVisible,
	panel,
	panelBox,
	placements,
	setPanel,
	viewport,
} from "./store";

const NOTE_GAP = 20;
const NOTE_WIDTHS = { full: 220, compact: 140 };
/** Until a note is drawn at its width, its height is a guess. */
const ESTIMATED_HEIGHT = 62;
/** A face and the ring around it. */
const FACE = 20;
const FACE_BOX = FACE + 6;
const COUNT_WIDTH = 26;
const COUNT_HEIGHT = 20;
const TICK = 4;
const TICK_REACH = 44;
const SHORTEST_TICK = 12;
const STACK_GAP = 6;
/** Further down than this, a marker seems to belong to another line. */
const MAX_DRIFT = 72;
/** How long the page must hold still before its layout is looked at again. */
const SETTLE_MS = 150;

type Shape = "full" | "compact" | "face" | "tick";
type Side = "left" | "right";
interface Form {
	shape: Shape;
	side: Side;
	/** The count is under the face, where there's no room beside it. */
	isTall?: boolean;
}
interface Placement extends Form {
	box: Box;
	/** The part of a tick that is drawn; the rest only takes presses. */
	drawn: Box;
}

const FORMS: Form[] = [
	{ shape: "full", side: "right" },
	{ shape: "compact", side: "right" },
	{ shape: "face", side: "right" },
	{ shape: "face", side: "right", isTall: true },
	{ shape: "face", side: "left" },
	{ shape: "face", side: "left", isTall: true },
	{ shape: "tick", side: "right" },
	{ shape: "tick", side: "left" },
];

function boxFor(
	form: Form,
	anchor: Anchor,
	hasCount: boolean,
	noteHeight: number
): Box | null {
	const { line, column, passage } = anchor;
	const free = form.side === "right" ? viewWidth() - column.right : column.left;
	if (form.shape === "tick") {
		const top = Math.max(passage.top, 0);
		return {
			left: form.side === "right" ? viewWidth() - TICK : 0,
			top,
			width: TICK,
			height: Math.max(
				Math.min(passage.bottom, window.innerHeight) - top,
				SHORTEST_TICK
			),
		};
	}
	if (form.shape !== "face") {
		const width = NOTE_WIDTHS[form.shape];
		if (free < width + NOTE_GAP + STACK_GAP) return null;
		const left = column.right + NOTE_GAP;
		return { left, top: line.top, width, height: noteHeight };
	}
	if (form.isTall && !hasCount) return null;
	const width = FACE_BOX + (hasCount && !form.isTall ? COUNT_WIDTH : 0);
	if (free < width + 2) return null;
	const gap = Math.min((free - width) / 2, NOTE_GAP / 2);
	return {
		left:
			form.side === "right" ? column.right + gap : column.left - gap - width,
		top: line.top + Math.min(0, (line.height - FACE_BOX) / 2),
		width,
		height: FACE_BOX + (form.isTall ? COUNT_HEIGHT : 0),
	};
}

/** Move a box down past the ones already there, or give up. */
function stack(box: Box, others: Box[]): Box | null {
	let { top } = box;
	for (const other of others.toSorted((a, b) => a.top - b.top)) {
		if (intersects({ ...box, top }, other)) {
			top = other.top + other.height + STACK_GAP;
		}
	}
	return top - box.top > MAX_DRIFT ? null : { ...box, top };
}

/** Shorten a tick where another one has the same lines. */
function shorten(box: Box, others: Box[]): Box | null {
	const top = Math.max(
		box.top,
		...others
			.filter((other) => intersects(box, other))
			.map((other) => other.top + other.height + 2)
	);
	const height = box.top + box.height - top;
	return height < SHORTEST_TICK ? null : { ...box, top, height };
}

/** The first note by someone else, or the first at all. */
function leadNote(notes: Comment[] | null | undefined): Comment | undefined {
	const ordered = inOrder(notes ?? []).map(({ note }) => note);
	return (
		ordered.find(({ authorId }) => authorId !== currentUserId()) ?? ordered[0]
	);
}

export function Markers(props: { manager: HighlightManager }) {
	const [layout, setLayout] = createSignal<ReadonlyMap<string, Placement>>(
		new Map()
	);
	const elements = new Map<string, HTMLElement>();
	/** By highlight and shape: a note is taller when it is narrower. */
	const noteHeights = new Map<string, number>();
	/** Kept while scrolling, so that markers hold still and cost little. */
	const forms = new Map<string, Form | null>();
	const [settled, setSettled] = createSignal(0);
	let settleTimer: ReturnType<typeof setTimeout> | undefined;
	// Heights are only known once notes are drawn at the width chosen for them.
	const [heights, setHeights] = createSignal(0);
	const resizes = new ResizeObserver(() => setHeights((n) => n + 1));
	onCleanup(() => {
		clearTimeout(settleTimer);
		resizes.disconnect();
	});

	const items = createMemo(() => {
		placements();
		return props.manager.getPlaced().flatMap(({ highlight }) => {
			const details = detailsOf(highlight);
			const notes = comments().get(highlight.id);
			const isOwn =
				details.userId !== null && details.userId === currentUserId();
			// Your own words need no marker, until there is something to read.
			const isShown =
				!isOwn ||
				notes === null ||
				(notesVisible()
					? notes !== undefined && notes.length > 0
					: notes?.some(({ authorId }) => authorId !== currentUserId()));
			return isShown && !isUnsaved(highlight.id)
				? [{ id: highlight.id, details }]
				: [];
		});
	});
	const byId = createMemo(
		() => new Map(items().map((item) => [item.id, item.details]))
	);

	createEffect(() => {
		viewport();
		heights();
		items();
		clearTimeout(settleTimer);
		settleTimer = setTimeout(() => setSettled((n) => n + 1), SETTLE_MS);
	});

	createEffect((lastSettled: number) => {
		viewport();
		heights();
		const now = settled();
		if (now !== lastSettled) forms.clear();

		for (const [id, { shape }] of untrack(layout)) {
			const height = elements.get(id)?.offsetHeight;
			if (height) noteHeights.set(`${id} ${shape}`, height);
		}

		const next = new Map<string, Placement>();
		const content = new PageContent();
		const taken: Box[] = [];
		const anchors = items()
			.flatMap(({ id }) => {
				const anchor = getAnchor(props.manager, id);
				return anchor ? [{ id, anchor }] : [];
			})
			.filter(
				({ anchor: { passage } }) =>
					passage.bottom > 0 && passage.top < window.innerHeight
			)
			.toSorted((a, b) => a.anchor.line.top - b.anchor.line.top);

		for (const { id, anchor } of anchors) {
			const notes = comments().get(id);
			const hasPreview = notesVisible() && (notes?.length ?? 0) > 0;
			const hasCount = (notes?.length ?? 0) > 0;
			const place = (form: Form): Box | null => {
				const height =
					noteHeights.get(`${id} ${form.shape}`) ?? ESTIMATED_HEIGHT;
				const box = boxFor(form, anchor, hasCount, height);
				if (!box) return null;
				return form.shape === "tick" ? shorten(box, taken) : stack(box, taken);
			};
			const known = forms.get(id);
			const form =
				known === undefined
					? (FORMS.find((candidate) => {
							const isNote =
								candidate.shape === "full" || candidate.shape === "compact";
							if (isNote && !hasPreview) return false;
							const box = place(candidate);
							return box !== null && !content.covers(box);
						}) ?? null)
					: known;
			forms.set(id, form);
			const drawn = form && place(form);
			if (!(form && drawn)) continue;
			taken.push(drawn);
			next.set(id, {
				...form,
				drawn,
				box: reach(form, drawn, anchor, content),
			});
		}
		setLayout(next);
		return now;
	}, 0);

	return (
		<For each={[...byId().keys()]}>
			{(id) => (
				<Show when={byId().get(id)}>
					{(details) => (
						<Show when={layout().get(id)}>
							{(placement) => (
								<Marker
									id={id}
									details={details()}
									notes={comments().get(id)}
									placement={placement()}
									isHidden={
										panel()?.highlightId === id ||
										isUnder(placement().drawn, panelBox())
									}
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
				</Show>
			)}
		</For>
	);
}

function isUnder(box: Box, open: Box | null): boolean {
	return open !== null && intersects(box, open);
}

/** Make a tick easier to press, as far as nothing of the page is there. */
function reach(
	{ shape, side }: Form,
	drawn: Box,
	{ column }: Anchor,
	content: PageContent
): Box {
	if (shape !== "tick") return drawn;
	const free = side === "right" ? viewWidth() - column.right : column.left;
	const width = Math.min(TICK_REACH, Math.floor(free) - 1);
	if (width <= TICK) return drawn;
	const left = side === "right" ? viewWidth() - width : 0;
	const box = { ...drawn, left, width };
	return content.covers(box) ? drawn : box;
}

function Marker(props: {
	id: string;
	details: HighlightDetails;
	/** Null if there are too many to have come along with the page. */
	notes: Comment[] | null | undefined;
	placement: Placement;
	isHidden: boolean;
	ref: (element: HTMLElement) => void;
	onOpen: () => void;
	onHover: (hovered: boolean) => void;
}) {
	const lead = createMemo(() => leadNote(props.notes));
	const count = () => props.notes?.length ?? 0;
	const isOwn = () => props.details.userId === currentUserId();
	const isNote = () =>
		props.placement.shape === "full" || props.placement.shape === "compact";
	const author = () => lead()?.author?.name ?? "Someone";
	/** Whose face it is: who marked the line, or who answered you. */
	const face = () => {
		const note = lead();
		return note && (isOwn() || isNote())
			? {
					id: note.authorId as string,
					name: author(),
					image: note.author?.image,
				}
			: {
					id: props.details.personId,
					name: props.details.userName,
					image: props.details.userImage,
				};
	};
	const label = () => {
		if (props.notes === null) return "Open to load comments";
		const note = lead();
		if (!note) return `Highlight by ${props.details.userName}`;
		const prefix = count() === 1 ? "Comment" : `${count()} comments, first`;
		return `${prefix} by ${author()}: ${truncate(note.content, 150)}`;
	};
	const px = (box: Box) => ({
		left: `${box.left}px`,
		top: `${box.top}px`,
		width: `${box.width}px`,
	});

	return (
		<button
			ref={props.ref}
			type="button"
			class={`gloss-marker gloss-marker-${props.placement.shape}`}
			classList={{ "gloss-marker-tall": props.placement.isTall }}
			data-highlight={props.id}
			aria-label={label()}
			hidden={props.isHidden}
			style={{
				...pageStyleOf(face().id),
				...px(props.placement.box),
				height: isNote() ? undefined : `${props.placement.box.height}px`,
			}}
			on:click={() => props.onOpen()}
			on:pointerenter={() => props.onHover(true)}
			on:pointerleave={() => props.onHover(false)}
		>
			<Switch>
				<Match when={props.placement.shape === "tick"}>
					<span
						class="gloss-tick"
						style={{ [props.placement.side]: 0, width: `${TICK}px` }}
					/>
				</Match>
				<Match when={isNote()}>
					<span class="gloss-marker-head">
						<Face
							personId={face().id}
							name={face().name}
							image={face().image}
							size={FACE}
							onPage
						/>
						<span class="gloss-marker-author">{author()}</span>
						<Show when={props.placement.shape === "full" && lead()}>
							{(note) => <time>{formatRelativeTime(savedTime(note()))}</time>}
						</Show>
					</span>
					<span class="gloss-marker-text">{lead()?.content}</span>
					<Show when={count() > 1}>
						<span class="gloss-muted">{count() - 1} more</span>
					</Show>
				</Match>
				<Match when={props.placement.shape === "face"}>
					<Show
						when={props.notes !== null || !isOwn()}
						fallback={<NoteIcon size={FACE} />}
					>
						<Face
							personId={face().id}
							name={face().name}
							image={face().image}
							size={FACE}
							onPage
						/>
					</Show>
					<Show when={count() > 0}>
						<span class="gloss-marker-count">{count()}</span>
					</Show>
				</Match>
			</Switch>
		</button>
	);
}
