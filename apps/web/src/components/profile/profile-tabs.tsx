import type { Id } from "@convex/_generated/dataModel";

import { Tabs } from "@base-ui/react/tabs";
import { api } from "@convex/_generated/api";
import {
	type PaginationStatus,
	usePaginatedQuery,
	useQuery,
} from "convex/react";
import { Search } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { BookmarkCard, HighlightCard } from "@/components/cards";
import { HighlightActions } from "@/components/library/item-actions";
import { usePendingDeletes } from "@/components/library/pending-deletes";
import Loader from "@/components/loader";
import { PersonRow } from "@/components/profile/person-row";
import { TagFilterPills } from "@/components/profile/tag-filter-pills";
import { Input } from "@/components/ui/input";

const PAGE_SIZE = 20;
const TAB_CLASS =
	"px-3 py-2.5 text-sm text-muted-foreground transition-colors outline-none first:pl-0 hover:text-foreground focus-visible:text-foreground focus-visible:underline focus-visible:underline-offset-4 data-active:font-medium data-active:text-foreground";

interface ProfileTabsProps {
	profile: {
		_id: Id<"users">;
		name: string;
		isOwnProfile: boolean;
		canViewBookmarks: boolean;
	};
	isSignedIn: boolean;
}

export function ProfileTabs({ profile, isSignedIn }: ProfileTabsProps) {
	return (
		<Tabs.Root className="min-w-0" defaultValue="highlights">
			<Tabs.List
				activateOnFocus
				aria-label={`${profile.name}'s profile`}
				className="flex gap-2 border-b border-border"
			>
				<Tabs.Tab className={TAB_CLASS} value="highlights">
					Highlights
				</Tabs.Tab>
				{profile.canViewBookmarks && (
					<Tabs.Tab className={TAB_CLASS} value="bookmarks">
						Bookmarks
					</Tabs.Tab>
				)}
				{isSignedIn && (
					<Tabs.Tab className={TAB_CLASS} value="friends">
						Friends
					</Tabs.Tab>
				)}
			</Tabs.List>
			<Tabs.Panel className="pt-4 outline-none" value="highlights">
				<HighlightsPanel profile={profile} />
			</Tabs.Panel>
			{profile.canViewBookmarks && (
				<Tabs.Panel className="pt-4 outline-none" value="bookmarks">
					<BookmarksPanel profile={profile} />
				</Tabs.Panel>
			)}
			{isSignedIn && (
				<Tabs.Panel className="pt-4 outline-none" value="friends">
					<FriendsPanel profile={profile} />
				</Tabs.Panel>
			)}
		</Tabs.Root>
	);
}

type PanelProps = Pick<ProfileTabsProps, "profile">;

function HighlightsPanel({ profile }: PanelProps) {
	const search = useDebouncedSearch();
	const pendingDeletes = usePendingDeletes();
	const { results, status, loadMore } = usePaginatedQuery(
		api.users.getUserHighlights,
		{
			userId: profile._id,
			...(search.query ? { search: search.query } : {}),
		},
		{ initialNumItems: PAGE_SIZE }
	);

	return (
		<>
			<SearchField label="Search highlights" search={search} />
			<PagedList
				empty={
					search.query
						? `No highlights match “${search.query}”.`
						: profile.isOwnProfile
							? "Text you highlight while reading will collect here."
							: "No highlights you can see yet."
				}
				loadMore={loadMore}
				status={status}
			>
				{results
					.filter((highlight) => !pendingDeletes.has(highlight._id))
					.map((highlight) => (
						<li key={highlight._id}>
							<HighlightCard
								actions={
									profile.isOwnProfile && (
										<HighlightActions highlight={highlight} />
									)
								}
								highlight={highlight}
							/>
						</li>
					))}
			</PagedList>
		</>
	);
}

function BookmarksPanel({ profile }: PanelProps) {
	const search = useDebouncedSearch();
	const [tagId, setTagId] = useState<string | null>(null);
	const tags = useQuery(api.users.getUserTags, { userId: profile._id });
	const { results, status, loadMore } = usePaginatedQuery(
		api.users.getUserBookmarks,
		{
			userId: profile._id,
			...(search.query ? { search: search.query } : {}),
			...(tagId ? { tagId: tagId as Id<"tags"> } : {}),
		},
		{ initialNumItems: PAGE_SIZE }
	);

	return (
		<>
			<SearchField label="Search bookmarks" search={search} />
			<TagFilterPills
				isLoading={tags === undefined}
				onSelectTag={setTagId}
				selectedTagId={tagId}
				tags={tags ?? []}
			/>
			<PagedList
				empty={
					search.query
						? `No bookmarks match “${search.query}”.`
						: tagId
							? "No bookmarks with this tag."
							: profile.isOwnProfile
								? "Pages you save will collect here."
								: "No bookmarks yet."
				}
				loadMore={loadMore}
				status={status}
			>
				{results.map((bookmark) => (
					<li key={bookmark._id}>
						<BookmarkCard bookmark={bookmark} />
					</li>
				))}
			</PagedList>
		</>
	);
}

function FriendsPanel({ profile }: PanelProps) {
	const friends = useQuery(api.users.getUserFriends, { userId: profile._id });

	if (friends === undefined) {
		return (
			<div className="flex justify-center py-12">
				<Loader />
			</div>
		);
	}
	if (friends.length === 0) {
		return (
			<p className="py-12 text-center text-sm text-muted-foreground">
				No friends to show yet.
			</p>
		);
	}
	return (
		<ul className="divide-y divide-border/60">
			{friends.map((friend) => (
				<PersonRow key={friend._id} person={friend} />
			))}
		</ul>
	);
}

interface PagedListProps {
	status: PaginationStatus;
	loadMore: (count: number) => void;
	empty: string;
	children: ReactNode[];
}

/**
 * Loads the next page as the end of the list scrolls near. Pages are filtered
 * by visibility after they are read, so one may come back empty while more
 * remain; the list only counts as empty once it is exhausted.
 */
function PagedList({ status, loadMore, empty, children }: PagedListProps) {
	const endRef = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const end = endRef.current;
		if (!end || status !== "CanLoadMore") return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry?.isIntersecting) loadMore(PAGE_SIZE);
			},
			{ rootMargin: "400px" }
		);
		observer.observe(end);
		return () => observer.disconnect();
	}, [status, loadMore]);

	if (status === "Exhausted" && children.length === 0) {
		return (
			<p className="py-12 text-center text-sm text-muted-foreground">{empty}</p>
		);
	}

	return (
		<>
			<ul className="space-y-2">{children}</ul>
			<div className="flex min-h-px justify-center" ref={endRef}>
				{status !== "Exhausted" && (
					<div className="py-8">
						<Loader />
					</div>
				)}
			</div>
		</>
	);
}

interface DebouncedSearch {
	input: string;
	query: string;
	setInput: (value: string) => void;
}

function useDebouncedSearch(): DebouncedSearch {
	const [input, setInput] = useState("");
	const [query, setQuery] = useState("");

	useEffect(() => {
		const timer = setTimeout(() => setQuery(input.trim()), 250);
		return () => clearTimeout(timer);
	}, [input]);

	return { input, query, setInput };
}

function SearchField({
	label,
	search,
}: {
	label: string;
	search: DebouncedSearch;
}) {
	return (
		<search className="relative mb-4 block">
			<Search
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
			/>
			<Input
				aria-label={label}
				className="bg-muted/30 pl-9"
				onChange={(event) => search.setInput(event.target.value)}
				placeholder={label}
				type="search"
				value={search.input}
			/>
		</search>
	);
}
