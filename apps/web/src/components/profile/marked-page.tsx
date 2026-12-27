import type { CSSProperties, ReactNode } from "react";

import { formatRelativeTime } from "@gloss/dashboard";
import {
	getDomain,
	pageKey,
	passageHref,
	safeHref,
	titleFromUrl,
} from "@gloss/dashboard/utils/page-url";
import { personStyle } from "@gloss/dashboard/utils/person-color";
import { useState } from "react";

import type { CuriusFields, Saved } from "@/components/cards/utils";

import { savedTime } from "@/components/cards/utils";

export interface Passage extends Saved, CuriusFields {
	_id: string;
	text: string;
	url: string;
	title?: string;
}

/** Enough to see what drew someone to a page. */
const MAX_PASSAGES = 3;

/** Passages in a row on the same page, in the order they came. */
export function groupPassages<T extends Passage>(passages: T[]): T[][] {
	const groups: T[][] = [];
	for (const passage of passages) {
		const last = groups.at(-1);
		if (last?.[0] && pageKey(last[0].url) === pageKey(passage.url)) {
			last.push(passage);
		} else {
			groups.push([passage]);
		}
	}
	return groups;
}

/** A page, with what one person marked on it. */
export function MarkedPage<T extends Passage>({
	passages,
	friendColor,
	statusOf,
	renderActions,
}: {
	passages: T[];
	/** Absent for the reader's own. */
	friendColor?: number;
	/** Where it stands on Curius, for the reader's own. */
	statusOf?: (passage: T) => string | undefined;
	renderActions?: (passage: T) => ReactNode;
}) {
	const [isOpen, setIsOpen] = useState(false);
	const [first] = passages;
	if (!first) return null;

	const { url } = first;
	const domain = getDomain(url);
	const title =
		passages.find((passage) => passage.title)?.title ?? titleFromUrl(url);
	const shown = isOpen ? passages : passages.slice(0, MAX_PASSAGES);
	const hidden = passages.length - shown.length;
	const time = savedTime(first);

	return (
		<article className="border-b border-rule py-7">
			<h2 className="font-display text-xl leading-[1.3] font-medium text-balance wrap-anywhere">
				<a
					className="underline-offset-4 hover:underline"
					href={safeHref(url)}
					rel="noopener noreferrer"
					target="_blank"
				>
					{title}
				</a>
			</h2>
			<p className="mt-1 text-meta text-soft">
				{title !== domain && `${domain}, `}
				<time dateTime={new Date(time).toISOString()}>
					{formatRelativeTime(time)}
				</time>
			</p>
			<ul className="mt-3.5 space-y-3.5">
				{shown.map((passage) => (
					<li className="group flex items-start gap-2" key={passage._id}>
						<div className="min-w-0 flex-1">
							<a
								className="g-passage line-clamp-6 max-w-[66ch] py-px"
								href={passageHref(url, passage.text)}
								rel="noopener noreferrer"
								target="_blank"
							>
								<mark
									className={
										friendColor === undefined ? "g-mark-own" : "g-mark-friend"
									}
									style={
										friendColor === undefined
											? undefined
											: (personStyle(friendColor) as CSSProperties)
									}
								>
									{passage.text}
								</mark>
							</a>
							<PassageStatus text={statusOf?.(passage)} />
						</div>
						{renderActions?.(passage)}
					</li>
				))}
			</ul>
			{hidden > 0 && (
				<button
					className="g-text-button mt-3 min-h-6 text-meta"
					onClick={() => setIsOpen(true)}
					type="button"
				>
					{hidden} more {hidden === 1 ? "highlight" : "highlights"}
				</button>
			)}
		</article>
	);
}

function PassageStatus({ text }: { text?: string }) {
	return text ? <p className="mt-1 text-meta text-soft">{text}</p> : null;
}
