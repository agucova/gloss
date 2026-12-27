import type { FunctionReturnType } from "convex/server";

import { api } from "@convex/_generated/api";
import { formatRelativeTime } from "@gloss/dashboard";
import {
	getDomain,
	safeHref,
	titleFromUrl,
} from "@gloss/dashboard/utils/page-url";

import { savedTime } from "@/components/cards/utils";
import { PrivateNote } from "@/components/library/private-note";

type Bookmark = FunctionReturnType<
	typeof api.users.getUserBookmarks
>["page"][number];

interface SavedPageProps {
	bookmark: Bookmark;
	/** Who can see it and where it stands on Curius, for the owner. */
	status?: string;
}

/** A page someone saved, set like the pages they marked. */
export function SavedPage({ bookmark, status }: SavedPageProps) {
	const domain = getDomain(bookmark.url);
	const title = bookmark.title || titleFromUrl(bookmark.url);
	const time = savedTime(bookmark);
	const tags = (bookmark.tags ?? []).filter(({ name }) => name !== "to-read");

	return (
		<article className="border-b border-rule py-5">
			<h2 className="font-display text-xl leading-[1.3] font-medium text-balance wrap-anywhere">
				<a
					className="underline-offset-4 hover:underline"
					href={safeHref(bookmark.url)}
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
				{status && `. ${status}`}
			</p>
			{bookmark.description && (
				<p className="mt-2 line-clamp-2 max-w-[66ch] text-body">
					{bookmark.description}
				</p>
			)}
			{tags.length > 0 && (
				<ul aria-label="Tags" className="mt-2.5 flex flex-wrap gap-1.5">
					{tags.map((tag) => (
						<li className="g-tag min-h-6 max-w-48 px-2 text-meta" key={tag._id}>
							<span className="truncate">
								{tag.name === "favorites" ? "Favorites" : tag.name}
							</span>
						</li>
					))}
				</ul>
			)}
			{bookmark.note && <PrivateNote note={bookmark.note} />}
		</article>
	);
}
