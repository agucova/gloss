import type { Id } from "@convex/_generated/dataModel";

import { Tabs } from "@base-ui/react/tabs";
import { api } from "@convex/_generated/api";
import { personColor } from "@gloss/dashboard/utils/person-color";
import {
	type PaginationStatus,
	usePaginatedQuery,
	useQuery,
} from "convex/react";
import { Search } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import type { CuriusFields } from "@/components/cards/utils";

import { HighlightActions } from "@/components/library/item-actions";
import {
	copyStatus,
	type CuriusAccess,
	useCuriusAccess,
} from "@/components/library/on-curius";
import { usePendingDeletes } from "@/components/library/pending-deletes";
import { LoadingRows } from "@/components/page";
import { groupPassages, MarkedPage } from "@/components/profile/marked-page";
import { PersonRow } from "@/components/profile/person-row";
import { SavedPage } from "@/components/profile/saved-page";
import { TagFilterPills } from "@/components/profile/tag-filter-pills";
import { Input } from "@/components/ui/input";

const PAGE_SIZE = 20;
const TAB_CLASS =
	"-mb-px border-b-2 border-transparent py-2.5 text-body text-soft hover:text-ink data-active:border-ink data-active:font-semibold data-active:text-ink";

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
		<Tabs.Root className="mt-8 min-w-0" defaultValue="highlights">
			<Tabs.List
				activateOnFocus
				aria-label={`${profile.name}'s profile`}
				className="flex gap-6 border-b border-rule"
			>
				<Tabs.Tab className={TAB_CLASS} value="highlights">
					Highlights
				</Tabs.Tab>
				{profile.canViewBookmarks && (
					<Tabs.Tab className={TAB_CLASS} value="bookmarks">
						Saved pages
					</Tabs.Tab>
				)}
				{isSignedIn && (
					<Tabs.Tab className={TAB_CLASS} value="friends">
						Friends
					</Tabs.Tab>
				)}
			</Tabs.List>
			<Tabs.Panel className="pt-5" value="highlights">
				<HighlightsPanel profile={profile} />
			</Tabs.Panel>
			{profile.canViewBookmarks && (
				<Tabs.Panel className="pt-5" value="bookmarks">
					<BookmarksPanel profile={profile} />
				</Tabs.Panel>
			)}
			{isSignedIn && (
				<Tabs.Panel className="pt-5" value="friends">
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
	const curiusAccess = useCuriusAccess();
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
				{groupPassages(
					results.filter((highlight) => !pendingDeletes.has(highlight._id))
				).map((passages) => (
					<li key={passages[0]?._id}>
						<MarkedPage
							friendColor={
								profile.isOwnProfile ? undefined : personColor(profile._id)
							}
							passages={passages}
							statusOf={(highlight) =>
								profile.isOwnProfile
									? ownStatus(highlight, curiusAccess)
									: undefined
							}
							renderActions={
								profile.isOwnProfile
									? (highlight) => <HighlightActions highlight={highlight} />
									: undefined
							}
						/>
					</li>
				))}
			</PagedList>
		</>
	);
}

/** What an item's look doesn't say: that it's private, or public elsewhere. */
function ownStatus(
	item: CuriusFields & { visibility?: string },
	access: CuriusAccess
): string | undefined {
	const status = [
		item.visibility === "private" && "Only me",
		// Imports were always there, so only their menu says it.
		item.importSource !== "curius" && copyStatus(item, access),
	];
	return status.filter(Boolean).join(". ") || undefined;
}

function BookmarksPanel({ profile }: PanelProps) {
	const search = useDebouncedSearch();
	const [tagId, setTagId] = useState<string | null>(null);
	const curiusAccess = useCuriusAccess();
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
			<SearchField label="Search saved pages" search={search} />
			<TagFilterPills
				onSelectTag={setTagId}
				selectedTagId={tagId}
				tags={tags ?? []}
			/>
			<PagedList
				empty={
					search.query
						? `No saved pages match “${search.query}”.`
						: tagId
							? "No saved pages with this tag."
							: profile.isOwnProfile
								? "Pages you save will collect here."
								: "No saved pages you can see yet."
				}
				loadMore={loadMore}
				status={status}
			>
				{results.map((bookmark) => (
					<li key={bookmark._id}>
						<SavedPage
							bookmark={bookmark}
							status={
								profile.isOwnProfile
									? ownStatus(bookmark, curiusAccess)
									: undefined
							}
						/>
					</li>
				))}
			</PagedList>
		</>
	);
}

function FriendsPanel({ profile }: PanelProps) {
	const friends = useQuery(api.users.getUserFriends, { userId: profile._id });

	if (friends === undefined) {
		return <LoadingRows withFaces />;
	}
	if (friends.length === 0) {
		return <p className="text-body text-soft">No friends to show yet.</p>;
	}
	return (
		<ul>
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
		return <p className="py-4 text-body text-soft">{empty}</p>;
	}

	return (
		<>
			<ul>{children}</ul>
			<div className="min-h-px" ref={endRef}>
				{status !== "Exhausted" && <LoadingRows rows={3} />}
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
		<search className="relative mb-2 block max-w-md">
			<Search
				aria-hidden="true"
				className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-soft"
			/>
			<Input
				aria-label={label}
				className="pl-9"
				onChange={(event) => search.setInput(event.target.value)}
				placeholder={label}
				type="search"
				value={search.input}
			/>
		</search>
	);
}
