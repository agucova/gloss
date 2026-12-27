import { api } from "@convex/_generated/api";
import { SearchResults, useSearchText } from "@gloss/dashboard";
import {
	CatchBoundary,
	type ErrorComponentProps,
	Link,
	useNavigate,
} from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { useCallback, useState } from "react";

import type { LibraryRow, SavedPage } from "@/components/library/types";
import type { ReadLaterSearch } from "@/lib/library-search";

import { savedTime } from "@/components/cards/utils";
import { LibraryFrame } from "@/components/library/library-frame";
import {
	EmptyState,
	ListFailed,
	LoadingRows,
	LoadMore,
	SEARCH_HOST,
} from "@/components/library/list-parts";
import { RowList } from "@/components/library/row-list";
import { TagSide } from "@/components/library/tag-side";

const PAGE_SIZE = 50;
/** The most the server reads at once. */
const MAX_ITEMS = 500;

export function ReadLaterPage(search: ReadLaterSearch) {
	const [text] = useSearchText();
	const me = useQuery(api.users.getMe);
	if (text.trim()) {
		return (
			<LibraryFrame>
				<SearchResults host={SEARCH_HOST} mine readerId={me?._id} />
			</LibraryFrame>
		);
	}
	return (
		<CatchBoundary
			errorComponent={ReadingListFailed}
			getResetKey={() => "read-later"}
		>
			<ReadingList {...search} />
		</CatchBoundary>
	);
}

function ReadingListFailed({ reset }: ErrorComponentProps) {
	return (
		<LibraryFrame>
			<ListFailed reset={reset} />
		</LibraryFrame>
	);
}

function ReadingList({ tag, oldest }: ReadLaterSearch) {
	const navigate = useNavigate({ from: "/read-later" });
	const [limit, setLimit] = useState(PAGE_SIZE);
	const [last, setLast] = useState<ReturnType<typeof useReadLater>>();
	const result = useReadLater(limit);
	// Raising the limit starts a new query; keep the current rows meanwhile.
	if (result && result !== last) setLast(result);
	const data = result ?? last;

	const isCut = data !== undefined && data.total > MAX_ITEMS;
	const hasMore =
		data !== undefined &&
		data.items.length < Math.min(data.total, MAX_ITEMS) &&
		limit <= MAX_ITEMS;
	const loadNext = useCallback(() => {
		setLimit((current) => current + PAGE_SIZE);
	}, []);

	const rows = (data?.items ?? [])
		.filter(({ tags }) => !tag || tags.some(({ name }) => name === tag))
		.map(toRow);
	// Both need the whole list, which loads a page at a time while the end of
	// it is on screen.
	const isPartial = hasMore && (oldest || tag !== undefined);

	return (
		<LibraryFrame
			controls={
				data && data.total > 1 ? (
					<label className="flex items-center gap-2.5 text-sm">
						<span className="sr-only">Order</span>
						<select
							className="g-field w-auto"
							onChange={({ target }) =>
								void navigate({
									search: (current) => ({
										...current,
										oldest: target.value === "oldest" || undefined,
									}),
									replace: true,
								})
							}
							value={oldest ? "oldest" : "newest"}
						>
							<option value="newest">Newest first</option>
							<option value="oldest">Oldest first</option>
						</select>
					</label>
				) : undefined
			}
			side={
				<TagSide
					selected={tag}
					tags={data && listTags(data.items)}
					to="/read-later"
				/>
			}
		>
			{!data || isPartial ? (
				<LoadingRows />
			) : (
				<RowList
					empty={hasMore ? null : <NothingToRead tag={tag} />}
					key={tag}
					list="/read-later"
					rows={oldest ? rows.toReversed() : rows}
				/>
			)}
			{isCut && !hasMore && (
				<p className="g-details py-6">
					These are the {MAX_ITEMS} you added last, of{" "}
					{data.total.toLocaleString()}. Marking some as read makes room for the
					rest.
				</p>
			)}
			{hasMore && (
				<LoadMore isLoading={result === undefined} onLoad={loadNext} />
			)}
		</LibraryFrame>
	);
}

function useReadLater(limit: number) {
	return useQuery(api.bookmarks.listReadLater, { limit });
}

type ReadLaterItem = NonNullable<
	ReturnType<typeof useReadLater>
>["items"][number];

function toRow({ passage, ...bookmark }: ReadLaterItem): LibraryRow {
	return {
		urlHash: bookmark.urlHash,
		url: bookmark.url,
		title: bookmark.title,
		favicon: bookmark.favicon,
		savedAt: savedTime(bookmark),
		bookmark,
		highlights: { items: [], total: 0 },
		friends: passage && { text: passage.text, person: passage.user, total: 1 },
	};
}

/** Tags of what is loaded, most used first. Uncounted, as there may be more. */
function listTags(items: Pick<SavedPage, "tags">[]) {
	const uses = new Map<string, number>();
	for (const { name } of items.flatMap(({ tags }) => tags)) {
		if (name !== "to-read") uses.set(name, (uses.get(name) ?? 0) + 1);
	}
	return [...uses]
		.toSorted(([, a], [, b]) => b - a)
		.map(([name]) => ({ name }));
}

function NothingToRead({ tag }: { tag: string | undefined }) {
	return tag ? (
		<EmptyState
			action={
				<Link className="g-button" to="/read-later">
					Show the whole list
				</Link>
			}
		>
			Nothing on your reading list is tagged “{tag}”.
		</EmptyState>
	) : (
		<EmptyState
			action={
				<Link className="g-button" to="/library">
					Find a page in your library
				</Link>
			}
		>
			Pages you mark “Read later” wait here until you get to them.
		</EmptyState>
	);
}
