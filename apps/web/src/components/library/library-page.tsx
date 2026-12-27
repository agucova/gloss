import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { SearchResults, useSearchText } from "@gloss/dashboard";
import { CatchBoundary, Link, useNavigate } from "@tanstack/react-router";
import { usePaginatedQuery, useQuery } from "convex/react";
import { useCallback } from "react";

import type { LibrarySearch } from "@/lib/library-search";

import { LibraryFrame } from "./library-frame";
import {
	EmptyState,
	ListFailed,
	LoadingRows,
	LoadMore,
	SEARCH_HOST,
} from "./list-parts";
import { RowList } from "./row-list";
import { tagLabel, TagSide } from "./tag-side";

const PAGE_SIZE = 30;

export function LibraryPage({ tag, friends: showFriends }: LibrarySearch) {
	const friends = showFriends === true;
	const navigate = useNavigate({ from: "/library" });
	const [text] = useSearchText();
	const me = useQuery(api.users.getMe);
	const tags = useQuery(api.bookmarks.listTags, {});

	if (text.trim()) {
		return (
			<LibraryFrame>
				<SearchResults host={SEARCH_HOST} mine readerId={me?._id} />
			</LibraryFrame>
		);
	}

	const sideTags = tags
		?.filter(
			({ name, bookmarkCount }) => bookmarkCount > 0 && name !== "to-read"
		)
		.map(({ name, bookmarkCount }) => ({ name, count: bookmarkCount }));
	const tagId = tags?.find(({ name }) => name === tag)?._id;

	return (
		<LibraryFrame
			controls={
				<label className="flex cursor-pointer items-center gap-2.5 text-sm">
					Friends' highlights too
					<input
						aria-checked={friends}
						checked={friends}
						className="g-switch"
						onChange={({ target }) =>
							void navigate({
								search: (current) => ({
									...current,
									friends: target.checked || undefined,
								}),
								replace: true,
							})
						}
						role="switch"
						type="checkbox"
					/>
				</label>
			}
			side={<TagSide selected={tag} tags={sideTags} to="/library" />}
		>
			<CatchBoundary
				errorComponent={ListFailed}
				getResetKey={() => `${tag}:${friends}`}
			>
				{tag && !tags ? (
					<LoadingRows />
				) : tag && !tagId ? (
					<NothingTagged tag={tag} />
				) : (
					<LibraryRows friends={friends} tag={tag} tagId={tagId} />
				)}
			</CatchBoundary>
		</LibraryFrame>
	);
}

function LibraryRows({
	tag,
	tagId,
	friends,
}: {
	tag: string | undefined;
	tagId: Id<"tags"> | undefined;
	friends: boolean;
}) {
	const { results, status, loadMore } = usePaginatedQuery(
		api.library.pages,
		{ tagId, withFriends: friends },
		{ initialNumItems: PAGE_SIZE }
	);
	const loadNext = useCallback(() => loadMore(PAGE_SIZE), [loadMore]);

	if (status === "LoadingFirstPage") return <LoadingRows />;
	const hasMore = status !== "Exhausted";

	return (
		<>
			<RowList
				empty={
					hasMore ? null : tag ? <NothingTagged tag={tag} /> : <NothingSaved />
				}
				// Selecting is per list, so it starts over in another one.
				key={tag}
				list="/library"
				rows={results}
			/>
			{hasMore && (
				<LoadMore isLoading={status === "LoadingMore"} onLoad={loadNext} />
			)}
		</>
	);
}

function NothingSaved() {
	return (
		<EmptyState
			action={
				<Link className="g-button" to="/install">
					Get the extension
				</Link>
			}
		>
			Pages you save and passages you highlight will be here.
		</EmptyState>
	);
}

function NothingTagged({ tag }: { tag: string }) {
	return (
		<EmptyState
			action={
				<Link className="g-button" to="/library">
					Show every page
				</Link>
			}
		>
			{tag === "favorites"
				? "None of your pages are favorites."
				: `None of your pages are tagged “${tagLabel(tag)}”.`}
		</EmptyState>
	);
}
