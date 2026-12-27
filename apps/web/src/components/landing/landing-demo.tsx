import { cn } from "@gloss/dashboard";
import { useCallback, useEffect, useRef, useState } from "react";

import type { DemoHighlight } from "./demo-highlights";

import { toSegments, usableRange } from "./demo-highlights";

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

/** A working miniature of the extension. Nothing here leaves the page. */
export function LandingDemo() {
	const passageRef = useRef<HTMLParagraphElement>(null);
	const frameRef = useRef<HTMLDivElement>(null);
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

	const mine = highlights.filter((h) => h.author === "you");
	const suggestedStart = TEXT.indexOf(SUGGESTED_PASSAGE);
	const suggested = usableRange(
		TEXT,
		suggestedStart,
		suggestedStart + SUGGESTED_PASSAGE.length,
		highlights
	);

	return (
		<section
			aria-labelledby="demo-heading"
			className="flex w-full justify-center px-6 pt-24 sm:px-16"
		>
			<div className="w-full max-w-[980px]">
				<div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
					<h2
						className="font-display text-[22px] leading-snug"
						id="demo-heading"
					>
						Try it: select any sentence.
					</h2>
					{mine.length > 0 ? (
						<button
							className="text-[13px] text-landing-ink-muted underline underline-offset-4 hover:text-landing-ink"
							onClick={() => setHighlights(INITIAL)}
							type="button"
						>
							Start over
						</button>
					) : (
						suggested && (
							<button
								className="text-[13px] text-landing-ink-muted underline underline-offset-4 hover:text-landing-ink"
								onClick={() => add(suggested.start, suggested.end)}
								type="button"
							>
								Or mark one for me
							</button>
						)
					)}
				</div>

				<div
					className="relative grid border border-landing-rule bg-landing-surface-2 md:grid-cols-[1fr_260px]"
					ref={frameRef}
				>
					<div className="px-6 py-10 sm:px-12 sm:py-14">
						<p
							className="max-w-[54ch] text-[17px] leading-[1.8] selection:bg-highlight-own sm:text-[18px]"
							ref={passageRef}
						>
							{toSegments(TEXT, highlights).map((segment) =>
								segment.highlight ? (
									<mark
										className={cn(
											"box-decoration-clone py-[0.12em] text-landing-ink",
											segment.highlight.author === "you"
												? "bg-highlight-own"
												: "bg-highlight-friend-a"
										)}
										key={segment.highlight.id}
									>
										{segment.text}
									</mark>
								) : (
									<span key={segment.start}>{segment.text}</span>
								)
							)}
						</p>
					</div>

					<div className="flex flex-col gap-6 border-t border-landing-rule px-6 py-8 md:border-t-0 md:border-l md:py-14">
						<MarginNote author="friend" note={INITIAL[0]?.note} />
						{mine.map((highlight) => (
							<MyNote
								key={highlight.id}
								onRemove={() =>
									setHighlights((current) =>
										current.filter((h) => h.id !== highlight.id)
									)
								}
								text={TEXT.slice(highlight.start, highlight.end)}
							/>
						))}
					</div>

					{pending && (
						<button
							className="absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-md bg-landing-ink px-3 py-2 text-[13px] font-medium text-landing-surface shadow-lg"
							onClick={() => add(pending.start, pending.end)}
							// Pressing would otherwise collapse the selection first.
							onPointerDown={(event) => event.preventDefault()}
							style={{ left: pending.x, top: pending.y }}
							type="button"
						>
							Highlight
						</button>
					)}
				</div>
				<p aria-live="polite" className="sr-only">
					{mine.length > 0 && "Passage highlighted. Add a note beside it."}
				</p>
			</div>
		</section>
	);
}

function MarginNote({ author, note }: { author: string; note?: string }) {
	return (
		<div className="flex gap-2.5">
			<span
				aria-hidden="true"
				className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-highlight-friend-a"
			/>
			<div>
				<p className="text-[12px] text-landing-ink-muted">A {author}</p>
				<p className="mt-1 text-[14px] leading-relaxed">{note}</p>
			</div>
		</div>
	);
}

function MyNote({ text, onRemove }: { text: string; onRemove: () => void }) {
	return (
		<div className="flex gap-2.5">
			<span
				aria-hidden="true"
				className="mt-[7px] h-2 w-2 shrink-0 rounded-full bg-highlight-own ring-1 ring-landing-rule"
			/>
			<div className="min-w-0 flex-1">
				<div className="flex items-baseline justify-between gap-3">
					<p className="text-[12px] text-landing-ink-muted">You</p>
					<button
						className="text-[12px] text-landing-ink-muted hover:text-landing-ink"
						onClick={onRemove}
						type="button"
					>
						Remove
					</button>
				</div>
				<textarea
					aria-label={`Your note on “${text}”`}
					className="mt-1 field-sizing-content w-full resize-none border-b border-landing-rule bg-transparent pb-1 text-[14px] leading-relaxed outline-none placeholder:text-landing-ink-muted focus:border-landing-ink"
					maxLength={280}
					placeholder="Add a note"
					rows={1}
				/>
			</div>
		</div>
	);
}
