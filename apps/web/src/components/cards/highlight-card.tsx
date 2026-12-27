import type { ReactNode } from "react";

import type { CuriusFields, Saved } from "./utils";

import {
	formatRelativeTime,
	getDomain,
	isStillOnCurius,
	savedTime,
} from "./utils";

export interface HighlightCardProps {
	highlight: Saved &
		CuriusFields & {
			text: string;
			url: string;
			/** Title of the page, where one is known. */
			title?: string;
		};
	/** Controls shown beside the link, for highlights the viewer owns. */
	actions?: ReactNode;
}

export function HighlightCard({ highlight, actions }: HighlightCardProps) {
	return (
		<article className="group flex items-start gap-2 rounded-md px-4 py-3 transition-colors focus-within:bg-muted/50 hover:bg-muted/50">
			<a
				className="min-w-0 flex-1 border-l-2 border-highlight-own pl-3 outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
				href={highlight.url}
				rel="noopener noreferrer"
				target="_blank"
			>
				<p className="line-clamp-6 text-sm leading-relaxed break-words text-foreground/90">
					{highlight.text}
				</p>
				<div className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
					{highlight.title && (
						<>
							<span className="min-w-0 truncate text-foreground/70">
								{highlight.title}
							</span>
							<span aria-hidden="true">·</span>
						</>
					)}
					<span className={highlight.title ? "shrink-0" : "truncate"}>
						{getDomain(highlight.url)}
					</span>
					<span aria-hidden="true">·</span>
					<span className="shrink-0">
						{formatRelativeTime(savedTime(highlight))}
					</span>
					{/* Imports were always there, so only their menu says it. */}
					{highlight.importSource !== "curius" &&
						isStillOnCurius(highlight) && (
							<>
								<span aria-hidden="true">·</span>
								<span className="shrink-0">Still on Curius</span>
							</>
						)}
				</div>
			</a>
			{actions}
		</article>
	);
}
