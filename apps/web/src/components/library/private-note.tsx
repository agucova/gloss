import { cn } from "@gloss/dashboard";
import { useState } from "react";

/** Longer notes start folded, so one page doesn't fill the list. */
const LONG_NOTE = 280;

/** What someone wrote about a page for themselves. */
export function PrivateNote({ note }: { note: string }) {
	const [isOpen, setIsOpen] = useState(false);
	const isLong = note.length > LONG_NOTE || note.split("\n").length > 4;
	return (
		<div className="mt-3 max-w-[68ch] border-l border-edge pl-3">
			<p
				className={cn(
					"text-sm leading-normal wrap-anywhere whitespace-pre-line",
					isLong && !isOpen && "line-clamp-4"
				)}
			>
				{note}
			</p>
			<p className="g-details mt-1 flex gap-3">
				Only you can see this
				{isLong && (
					<button
						aria-expanded={isOpen}
						className="g-text-button"
						onClick={() => setIsOpen(!isOpen)}
						type="button"
					>
						{isOpen ? "Show less" : "Show all"}
					</button>
				)}
			</p>
		</div>
	);
}
