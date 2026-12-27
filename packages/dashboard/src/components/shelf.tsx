/** @jsxImportSource react */
import { Check } from "lucide-react";

import type { HomeData, HomeHost } from "../types";

import {
	getDomain,
	passageHref,
	safeHref,
	titleFromUrl,
} from "../utils/page-url";
import { HighlightedText } from "./highlighted-text";
import { Section } from "./section";

interface ShelfProps {
	data: HomeData;
	host: HomeHost;
	/** Absent while showing cached content, when nothing can be changed. */
	onRead?: (id: string) => void;
}

/** The reader's own things: what to read next and what they marked last. */
export function Shelf({ data, host, onRead }: ShelfProps) {
	const { readLater, readLaterTotal, highlights } = data;
	return (
		<div className="min-w-0 space-y-12">
			<Section
				action={
					readLaterTotal > readLater.length
						? {
								label: `All ${readLaterTotal}`,
								href: `${host.webUrl}/read-later`,
							}
						: undefined
				}
				title="To read"
			>
				{readLater.length === 0 ? (
					<p className="text-sm leading-relaxed text-pretty text-muted-foreground">
						Pages you mark to read wait here until you get to them.
					</p>
				) : (
					<ul className="space-y-4">
						{readLater.map((page) => (
							<li className="group/item flex items-start gap-2" key={page._id}>
								<a
									className="min-w-0 flex-1"
									href={safeHref(page.url)}
									rel="noopener noreferrer"
									target={host.pageTarget}
								>
									<span className="line-clamp-2 text-sm leading-snug font-medium text-foreground underline-offset-4 group-hover/item:underline">
										{page.title || titleFromUrl(page.url)}
									</span>
									<span className="mt-0.5 block truncate text-meta text-muted-foreground">
										{getDomain(page.url)}
									</span>
								</a>
								{onRead && (
									<button
										aria-label={`Mark ${page.title || getDomain(page.url)} as read`}
										className="-mt-1.5 -mr-2 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/item:opacity-100 pointer-fine:focus-visible:opacity-100"
										onClick={() => onRead(page._id)}
										title="Mark as read"
										type="button"
									>
										<Check className="size-4" />
									</button>
								)}
							</li>
						))}
					</ul>
				)}
			</Section>

			<Section
				action={
					highlights.length > 0
						? { label: "Library", href: `${host.webUrl}/library` }
						: undefined
				}
				title="Your highlights"
			>
				{highlights.length === 0 ? (
					<p className="text-sm leading-relaxed text-pretty text-muted-foreground">
						Select a passage on any page and choose Highlight. It will be here
						when you want it back.
					</p>
				) : (
					<ul className="space-y-5">
						{highlights.map((highlight) => (
							<li key={highlight._id}>
								<a
									className="group/passage block"
									href={passageHref(highlight.url, highlight.text)}
									rel="noopener noreferrer"
									target={host.pageTarget}
								>
									<HighlightedText
										className="line-clamp-3 text-sm leading-[1.7]"
										text={highlight.text}
									/>
									<span className="mt-1 block truncate text-meta text-muted-foreground">
										{highlight.title || getDomain(highlight.url)}
									</span>
								</a>
							</li>
						))}
					</ul>
				)}
			</Section>
		</div>
	);
}
