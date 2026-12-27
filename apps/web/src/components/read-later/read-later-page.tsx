import { api } from "@convex/_generated/api";
import { useQuery } from "convex/react";
import { ArrowDown, ArrowUp, Clock, Search } from "lucide-react";
import { useCallback, useState } from "react";

import { BookmarkCard } from "@/components/cards";
import { BookmarkActions } from "@/components/library/item-actions";
import {
	EmptyState,
	LoadMore,
	SearchField,
} from "@/components/library/list-parts";
import { usePendingDeletes } from "@/components/library/pending-deletes";
import Loader from "@/components/loader";
import { Button } from "@/components/ui/button";

const PAGE_SIZE = 50;

export function ReadLaterPage() {
	const [search, setSearch] = useState("");
	const [oldestFirst, setOldestFirst] = useState(false);

	return (
		<main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 sm:py-10">
			<div className="mb-6 flex items-center justify-between gap-4">
				<h1 className="text-lg font-medium text-foreground">Read later</h1>
				<Button
					className="text-muted-foreground"
					onClick={() => setOldestFirst((current) => !current)}
					size="sm"
					variant="ghost"
				>
					{oldestFirst ? <ArrowUp /> : <ArrowDown />}
					{oldestFirst ? "Oldest first" : "Newest first"}
				</Button>
			</div>
			<SearchField label="Search your reading list" onSearch={setSearch} />
			<div className="-mx-4 mt-4 sm:mx-0">
				<ReadLaterList oldestFirst={oldestFirst} search={search} />
			</div>
		</main>
	);
}

function ReadLaterList({
	oldestFirst,
	search,
}: {
	oldestFirst: boolean;
	search: string;
}) {
	const hidden = usePendingDeletes();
	const [limit, setLimit] = useState(PAGE_SIZE);
	const [last, setLast] = useState<ReturnType<typeof useReadLater>>();
	const result = useReadLater(limit);
	// Raising the limit starts a new query; keep the current rows meanwhile.
	if (result && result !== last) setLast(result);
	const data = result ?? last;

	const isLoadingMore = result === undefined;
	const hasMore = data ? data.items.length < data.total : false;
	const loadNext = useCallback(() => {
		setLimit((current) => current + PAGE_SIZE);
	}, []);

	if (!data) return <Loader />;

	const query = search.toLowerCase();
	const matches = data.items.filter(
		(item) =>
			!hidden.has(item._id) &&
			(!query ||
				[item.title, item.description, item.url].some((field) =>
					field?.toLowerCase().includes(query)
				))
	);
	// Searching and oldest-first both need the whole list, which loads a page
	// at a time while the sentinel stays on screen.
	const needsAll = Boolean(query) || oldestFirst;
	const items = oldestFirst ? matches.toReversed() : matches;

	if (items.length === 0 && !hasMore) {
		return query ? (
			<EmptyState icon={Search} title={`Nothing matches “${search}”`} />
		) : (
			<EmptyState icon={Clock} title="Your reading list is empty">
				Use the clock on any bookmark in your library, or in the extension, to
				save it for later.
			</EmptyState>
		);
	}

	return (
		<>
			{!(needsAll && hasMore) && (
				<ul>
					{items.map((item) => (
						<li key={item._id}>
							<BookmarkCard
								actions={<BookmarkActions bookmark={item} />}
								bookmark={item}
							/>
						</li>
					))}
				</ul>
			)}
			{hasMore && <LoadMore isLoading={isLoadingMore} onLoad={loadNext} />}
		</>
	);
}

function useReadLater(limit: number) {
	return useQuery(api.bookmarks.listReadLater, { limit });
}
