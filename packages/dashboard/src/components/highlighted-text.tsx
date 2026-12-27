/** @jsxImportSource react */
import type { CSSProperties } from "react";

import { cn } from "../utils/cn";
import { personStyle } from "../utils/person-color";

interface HighlightedTextProps {
	text: string;
	/** Color of the friend who marked it. Without one, it is the reader's own. */
	friendColor?: number;
	className?: string;
}

/** A passage as it looks on its page: yours filled, a friend's underlined. */
export function HighlightedText({
	text,
	friendColor,
	className,
}: HighlightedTextProps) {
	return (
		<span className={cn("font-display wrap-anywhere text-ink", className)}>
			<mark
				className={friendColor === undefined ? "g-mark-own" : "g-mark-friend"}
				style={
					friendColor === undefined
						? undefined
						: (personStyle(friendColor) as CSSProperties)
				}
			>
				{text}
			</mark>
		</span>
	);
}
