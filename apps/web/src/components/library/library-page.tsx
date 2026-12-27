import type { Id } from "@convex/_generated/dataModel";

import { api } from "@convex/_generated/api";
import { cn } from "@gloss/dashboard";
import { usePaginatedQuery, useQuery } from "convex/react";
import { Library, Search } from "lucide-react";
import { useCallback, useMemo, useState } from "react";

import { BookmarkCard, HighlightCard } from "@/components/cards";
import Loader from "@/components/loader";
import { TagFilterPills } from "@/components/profile/tag-filter-pills";

import { BookmarkActions, HighlightActions } from "./item-actions";
import { EmptyState, LoadMore, SearchField } from "./list-parts";
import { mergePages } from "./merge-pages";
import { usePendingDeletes } from "./pending-deletes";

type ContentType = "all" | "bookmarks" | "highlights";

const TABS: Array<{ value: ContentType; label: string }> = [
	{ value: "all", label: "All" },
	{ value: "bookmarks", label: "Bookmarks" },
	{ value: "highlights", label: "Highlights" },
];
const PAGE_SIZE = 30;

export function LibraryPage() {
	const [search, setSearch] = useState("");
	const [contentType, setContentType] = useState<ContentType>("all");
	const [tagId, setTagId] = useState<Id<"tags"> | null>(null);
	const user = useQuery(api.users.getMe);
	const tags = useQuery(api.bookmarks.listTags, {});

	return (
		<main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
			<h1 className="sr-only">Library</h1>
			<SearchField label="Search your library" onSearch={setSearch} />

			<fieldset className="mt-6 flex gap-1 border-b border-border">
				<legend className="sr-only">Show</legend>
				{TABS.map(({ value, label }) => (
					<button
						aria-pressed={contentType === value}
						className={cn(
							"-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors outline-none focus-visible:bg-muted/50",
							contentType === value
								? "border-foreground text-foreground"
								: "border-transparent text-muted-foreground hover:text-foreground"
						)}
						key={value}
						onClick={() => {
							setContentType(value);
							// Only bookmarks carry tags.
							if (value === "highlights") setTagId(null);
						}}
						type="button"
					>
						{label}
					</button>
				))}
			</fieldset>

			{contentType !== "highlights" && (
				<div className="mt-4">
					<TagFilterPills
						isLoading={tags === undefined}
						onSelectTag={(id) => setTagId(id as Id<"tags"> | null)}
						selectedTagId={tagId}
						tags={(tags ?? []).filter((tag) => tag.bookmarkCount > 0)}
					/>
				</div>
			)}

			<div className="-mx-4 mt-2 sm:mx-0">
				{user ? (
					<LibraryResults
						contentType={contentType}
						search={search}
						tagId={tagId}
						userId={user._id}
					/>
				) : (
					<Loader />
				)}
			</div>
		</main>
	);
}

function LibraryResults({
	contentType,
	search,
	tagId,
	userId,
}: {
	contentType: ContentType;
	search: string;
	tagId: Id<"tags"> | null;
	userId: Id<"users">;
}) {
	const hidden = usePendingDeletes();
	const showBookmarks = contentType !== "highlights";
	const showHighlights = contentType !== "bookmarks" && !tagId;

	const bookmarks = usePaginatedQuery(
		api.bookmarks.list,
		showBookmarks
			? { ...(search ? { search } : {}), ...(tagId ? { tagId } : {}) }
			: "skip",
		{ initialNumItems: PAGE_SIZE }
	);
	const highlights = usePaginatedQuery(
		api.users.getUserHighlights,
		showHighlights ? { userId, ...(search ? { search } : {}) } : "skip",
		{ initialNumItems: PAGE_SIZE }
	);

	const items = useMemo(
		() =>
			mergePages(
				{
					items: showBookmarks
						? bookmarks.results.map((b) => ({
								...b,
								kind: "bookmark" as const,
							}))
						: [],
					hasMore: showBookmarks && bookmarks.status !== "Exhausted",
				},
				{
					items: showHighlights
						? highlights.results.map((h) => ({
								...h,
								kind: "highlight" as const,
							}))
						: [],
					hasMore: showHighlights && highlights.status !== "Exhausted",
				}
			).filter((item) => !hidden.has(item._id)),
		[
			bookmarks.results,
			bookmarks.status,
			highlights.results,
			highlights.status,
			hidden,
			showBookmarks,
			showHighlights,
		]
	);

	const active = [
		...(showBookmarks ? [bookmarks] : []),
		...(showHighlights ? [highlights] : []),
	];
	const isLoadingFirst = active.some((q) => q.status === "LoadingFirstPage");
	const isLoadingMore = active.some((q) => q.status === "LoadingMore");
	const canLoadMore = active.some((q) => q.status === "CanLoadMore");

	const { loadMore: loadBookmarks } = bookmarks;
	const { loadMore: loadHighlights } = highlights;
	// Each is a no-op unless that query can load more.
	const loadNext = useCallback(() => {
		loadBookmarks(PAGE_SIZE);
		loadHighlights(PAGE_SIZE);
	}, [loadBookmarks, loadHighlights]);

	if (isLoadingFirst) return <Loader />;

	if (items.length === 0 && !canLoadMore && !isLoadingMore) {
		if (search) {
			return <EmptyState icon={Search} title={`Nothing matches “${search}”`} />;
		}
		if (tagId)
			return <EmptyState icon={Library} title="Nothing has this tag" />;
		return (
			<EmptyState icon={Library} title="Nothing saved yet">
				Highlight a passage or save a page with the browser extension and it
				will show up here.
			</EmptyState>
		);
	}

	return (
		<>
			<ul>
				{items.map((item) => (
					<li key={item._id}>
						{item.kind === "bookmark" ? (
							<BookmarkCard
								actions={<BookmarkActions bookmark={item} />}
								bookmark={item}
							/>
						) : (
							<HighlightCard
								actions={<HighlightActions highlight={item} />}
								highlight={item}
							/>
						)}
					</li>
				))}
			</ul>
			{(canLoadMore || isLoadingMore) && (
				<LoadMore isLoading={isLoadingMore} onLoad={loadNext} />
			)}
		</>
	);
}
