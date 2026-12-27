import type { CSSProperties } from "react";

import { personStyle } from "@gloss/dashboard/utils/person-color";
import { Highlighter } from "lucide-react";
import {
	useCallback,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";

import type { DemoHighlight } from "./demo-highlights";

import { FRIEND, toSegments, usableRange } from "./demo-highlights";

const TEXT =
	"Most of what we read leaves no trace. A sentence stops us, we think about it for as long as it takes to reach the next one, and then it is gone. Marking a passage is a small act of refusal. It says this part, not the rest, and it leaves something behind for whoever comes to the page after you. Old books are full of these traces. Readers argued with the author in the margins, and then with each other. The web lost that habit somewhere, though it is the easiest place in the world to bring it back.";

const FRIEND_PASSAGE =
	"Readers argued with the author in the margins, and then with each other.";
const SUGGESTED_PASSAGE = "Marking a passage is a small act of refusal.";

const FRIEND_START = TEXT.indexOf(FRIEND_PASSAGE);
const INITIAL: DemoHighlight[] = [
	{
		id: "friend",
		start: FRIEND_START,
		end: FRIEND_START + FRIEND_PASSAGE.length,
		author: "friend",
		note: "This is the bit I miss. Half the fun of a used book.",
	},
];

interface PendingSelection {
	start: number;
	end: number;
	x: number;
	y: number;
}

/** Character offset of a DOM position within the passage. */
function offsetWithin(root: Node, node: Node, offset: number): number {
	const range = document.createRange();
	range.selectNodeContents(root);
	range.setEnd(node, offset);
	return range.toString().length;
}

const NOTE_GAP = 20;

/**
 * Put each note beside the line it is about, or under the one before it. On
 * narrow screens they follow the text instead.
 */
function placeNotes(frame: HTMLElement, margin: HTMLElement) {
	const isBeside = window.matchMedia("(min-width: 768px)").matches;
	const top = margin.getBoundingClientRect().top;
	let bottom = 0;
	for (const note of margin.querySelectorAll<HTMLElement>("[data-note]")) {
		const mark = frame.querySelector(`[data-mark="${note.dataset.note}"]`);
		const line = mark?.getClientRects()[0];
		const wanted = isBeside && line ? line.top - top : 0;
		const gap = isBeside
			? Math.max(wanted - bottom, bottom > 0 ? NOTE_GAP : 0)
			: 0;
		note.style.marginTop = isBeside ? `${gap}px` : "";
		bottom += gap + note.offsetHeight;
	}
}

/** A working miniature of the extension. Nothing here leaves the page. */
export function LandingDemo() {
	const passageRef = useRef<HTMLParagraphElement>(null);
	const frameRef = useRef<HTMLDivElement>(null);
	const marginRef = useRef<HTMLUListElement>(null);
	const nextId = useRef(0);
	const [highlights, setHighlights] = useState(INITIAL);
	const [pending, setPending] = useState<PendingSelection | null>(null);

	const readSelection = useCallback(() => {
		const passage = passageRef.current;
		const frame = frameRef.current;
		const selection = window.getSelection();
		if (!passage || !frame || !selection || selection.isCollapsed) {
			setPending(null);
			return;
		}
		const range = selection.getRangeAt(0);
		if (!passage.contains(range.commonAncestorContainer)) {
			setPending(null);
			return;
		}
		const usable = usableRange(
			TEXT,
			offsetWithin(passage, range.startContainer, range.startOffset),
			offsetWithin(passage, range.endContainer, range.endOffset),
			highlights
		);
		if (!usable) {
			setPending(null);
			return;
		}
		const box = range.getBoundingClientRect();
		const origin = frame.getBoundingClientRect();
		setPending({
			...usable,
			x: Math.min(
				Math.max(box.left + box.width / 2 - origin.left, 60),
				origin.width - 60
			),
			y: box.top - origin.top,
		});
	}, [highlights]);

	useEffect(() => {
		// Covers mouse, touch handles and keyboard selection alike.
		document.addEventListener("selectionchange", readSelection);
		return () => document.removeEventListener("selectionchange", readSelection);
	}, [readSelection]);

	const add = (start: number, end: number) => {
		nextId.current += 1;
		setHighlights((current) => [
			...current,
			{ id: `you-${nextId.current}`, start, end, author: "you" },
		]);
		window.getSelection()?.removeAllRanges();
		setPending(null);
	};

	useLayoutEffect(() => {
		const frame = frameRef.current;
		const margin = marginRef.current;
		if (!frame || !margin) return;
		const place = () => placeNotes(frame, margin);
		place();
		const observer = new ResizeObserver(place);
		observer.observe(frame);
		for (const { id } of highlights) {
			const note = margin.querySelector(`[data-note="${id}"]`);
			if (note) observer.observe(note);
		}
		return () => observer.disconnect();
	}, [highlights]);

	const mine = highlights.filter((h) => h.author === "you");
	const suggestedStart = TEXT.indexOf(SUGGESTED_PASSAGE);
	const suggested = usableRange(
		TEXT,
		suggestedStart,
		suggestedStart + SUGGESTED_PASSAGE.length,
		highlights
	);

	return (
		<section aria-labelledby="demo-heading" className="pb-16 md:pb-20">
			<div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
				<h2 className="g-label" id="demo-heading">
					Try it: select a sentence
				</h2>
				{mine.length > 0 ? (
					<button
						className="g-text-button min-h-6 text-meta"
						onClick={() => setHighlights(INITIAL)}
						type="button"
					>
						Start over
					</button>
				) : (
					suggested && (
						<button
							className="g-text-button min-h-6 text-meta"
							onClick={() => add(suggested.start, suggested.end)}
							type="button"
						>
							Or highlight one for me
						</button>
					)
				)}
			</div>

			<div
				className="relative grid gap-x-10 gap-y-7 rounded-xl border border-edge bg-lift p-5 sm:p-9 md:grid-cols-[minmax(0,1fr)_230px]"
				ref={frameRef}
			>
				<div className="min-w-0">
					<p className="font-display text-2xl leading-[1.25] font-medium text-balance">
						What the margins were for
					</p>
					<p
						className="mt-4 max-w-[62ch] font-display text-lg leading-[1.75] selection:bg-own selection:text-on-own"
						ref={passageRef}
					>
						{toSegments(TEXT, highlights).map((segment) =>
							segment.highlight ? (
								<mark
									className={
										segment.highlight.author === "you"
											? "g-mark-own"
											: "g-mark-friend"
									}
									data-mark={segment.highlight.id}
									key={segment.highlight.id}
									style={
										segment.highlight.author === "you"
											? undefined
											: (personStyle(FRIEND.color) as CSSProperties)
									}
								>
									{segment.text}
								</mark>
							) : (
								<span key={segment.start}>{segment.text}</span>
							)
						)}
					</p>
				</div>

				<ul
					aria-label="In the margin"
					className="max-md:space-y-6 max-md:border-t max-md:border-rule max-md:pt-5"
					ref={marginRef}
				>
					{highlights
						.toSorted((a, b) => a.start - b.start)
						.map((highlight) => (
							<li
								className="flex gap-3"
								data-note={highlight.id}
								key={highlight.id}
							>
								{highlight.author === "friend" ? (
									<FriendNote note={highlight.note} />
								) : (
									<MyNote
										onRemove={() =>
											setHighlights((current) =>
												current.filter((h) => h.id !== highlight.id)
											)
										}
										text={TEXT.slice(highlight.start, highlight.end)}
									/>
								)}
							</li>
						))}
				</ul>

				{pending && (
					<button
						className="g-button g-button-main g-button-small absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+8px)] shadow-(--shadow)"
						onClick={() => add(pending.start, pending.end)}
						// Pressing would otherwise collapse the selection first.
						onPointerDown={(event) => event.preventDefault()}
						style={{ left: pending.x, top: pending.y }}
						type="button"
					>
						<Highlighter aria-hidden="true" className="size-4" />
						Highlight
					</button>
				)}
			</div>
			<p className="mt-2.5 text-meta text-soft">
				An example. {FRIEND.name} is invented, and nothing you do here is saved.
			</p>
			<p aria-live="polite" className="sr-only">
				{mine.length > 0 && "Highlighted. You can write a comment beside it."}
			</p>
		</section>
	);
}

function Face({
	initials,
	color,
}: {
	initials: string;
	color: number | "you";
}) {
	return (
		<span
			aria-hidden="true"
			className="g-face"
			style={{ "--s": "24px", ...personStyle(color) } as CSSProperties}
		>
			{initials}
		</span>
	);
}

function FriendNote({ note }: { note?: string }) {
	return (
		<>
			<Face color={FRIEND.color} initials="In" />
			<div className="min-w-0">
				<p className="text-body leading-6 font-semibold">{FRIEND.name}</p>
				<p className="mt-0.5 text-[0.90625rem] leading-[1.45]">{note}</p>
			</div>
		</>
	);
}

function MyNote({ text, onRemove }: { text: string; onRemove: () => void }) {
	return (
		<>
			<Face color="you" initials="Yo" />
			<div className="min-w-0 flex-1">
				<div className="flex items-baseline justify-between gap-3">
					<p className="text-body leading-6 font-semibold">You</p>
					<button
						className="g-text-button min-h-6 text-meta"
						onClick={onRemove}
						type="button"
					>
						Remove
					</button>
				</div>
				<textarea
					aria-label={`Your comment on “${text}”`}
					className="g-field mt-1 field-sizing-content resize-none text-base md:text-body"
					maxLength={280}
					placeholder="Write a comment"
					rows={1}
				/>
			</div>
		</>
	);
}
