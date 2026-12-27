/** @jsxImportSource react */
import type { CSSProperties } from "react";

import { cn } from "../utils/cn";
import { OWN_HUE } from "../utils/person-tint";

interface HighlightedTextProps {
	text: string;
	/** Colour of the person who marked it; defaults to the reader's own. */
	hue?: number;
	className?: string;
}

/** Text drawn as it looks on the page it came from: marked with highlighter. */
export function HighlightedText({
	text,
	hue = OWN_HUE,
	className,
}: HighlightedTextProps) {
	const style = { "--hue": hue } as CSSProperties;
	return (
		<span
			className={cn("wrap-anywhere text-foreground", className)}
			style={style}
		>
			<mark className="mark-tint box-decoration-clone px-0.5 py-[0.14em] text-inherit transition-colors group-hover/passage:mark-tint-hover motion-reduce:transition-none">
				{text}
			</mark>
		</span>
	);
}
