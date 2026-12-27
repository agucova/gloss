/** @jsxImportSource react */
import { useEffect, useMemo } from "react";

import type { HomeData, HomeHost, HomeSnapshot } from "../types";

import { useHomeActions } from "../hooks/use-home-actions";
import { useHomeData } from "../hooks/use-home-data";
import { useMessage } from "../hooks/use-message";
import { useOnline } from "../hooks/use-online";
import { usePageKeys } from "../hooks/use-page-keys";
import { PersonColorsContext } from "../hooks/use-person-colors";
import { personColors } from "../utils/person-color";
import { useSearchText } from "../utils/search-text";
import { writeSnapshot } from "../utils/snapshot";
import { CuriusNotice } from "./curius-notice";
import { ErrorBoundary } from "./error-boundary";
import { ForYou } from "./for-you";
import { FriendsPages } from "./friends-pages";
import { MessageBar } from "./message-bar";
import { SearchResults } from "./search-results";
import { Skeleton } from "./skeleton";
import { ToRead } from "./to-read";

interface HomeProps {
	host: HomeHost;
	/** Signed in and able to query. */
	live?: boolean;
	/** Signed-in user, when the host already knows it. */
	userId?: string;
	/** Previous content to show until live data arrives. */
	snapshot?: HomeSnapshot | null;
	/** Keep what is shown for the next visit. Needs `userId`. */
	persist?: boolean;
	offline?: boolean;
}

const LOADING_LINES = [
	"h-9 w-4/5",
	"w-2/5",
	"mt-8 w-11/12",
	"w-5/6",
	"mt-14 h-6 w-3/5",
	"w-3/4",
];

/** Pinned below the page, so finding out late never moves what is read. */
function OfflineLine({ hasContent }: { hasContent: boolean }) {
	return (
		<output className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-wash px-5 py-2 text-center text-meta">
			{hasContent
				? "You’re offline. This is how things were last time."
				: "You’re offline. Gloss will load when you reconnect."}
		</output>
	);
}

interface ContentProps {
	data: HomeData;
	host: HomeHost;
	/** Showing current data, and online. */
	live: boolean;
}

function Content({ data, host, live }: ContentProps) {
	const { say, ...bar } = useMessage();
	const actions = useHomeActions(say);
	const allowed = live ? actions : undefined;
	usePageKeys();

	const { notes, pages, requests } = data;
	const colors = useMemo(() => {
		const people = [
			...pages.flatMap(({ markers, savers }) => [...markers, ...savers]),
			...notes.map(({ author }) => author),
			...requests.map(({ from }) => from),
		];
		return personColors(people.map(({ _id }) => _id));
	}, [notes, pages, requests]);

	return (
		<PersonColorsContext value={colors}>
			<CuriusNotice host={host} live={live} status={data.curius} />
			<div className="grid grid-cols-[minmax(0,1fr)] gap-y-[34px] min-[921px]:grid-cols-[minmax(0,1fr)_272px] min-[921px]:grid-rows-[auto_1fr] min-[921px]:gap-x-16 min-[921px]:pt-4">
				{/* First in reading order on small screens, at the side on others. */}
				<div className="min-w-0 empty:hidden min-[921px]:col-start-2">
					<ForYou
						actions={allowed}
						host={host}
						me={data.me}
						notes={data.notes}
						requests={data.requests}
					/>
				</div>
				<div className="min-w-0 min-[921px]:col-start-1 min-[921px]:row-span-2 min-[921px]:row-start-1">
					<FriendsPages data={data} host={host} />
				</div>
				<div className="min-w-0 min-[921px]:col-start-2">
					<ToRead
						actions={allowed}
						host={host}
						pages={data.readLater}
						total={data.readLaterTotal}
					/>
				</div>
			</div>
			<MessageBar {...bar} />
		</PersonColorsContext>
	);
}

function HomeContent({
	host,
	live = true,
	userId,
	snapshot,
	persist = false,
	offline = false,
}: HomeProps) {
	const fresh = useHomeData(live);
	const data = fresh ?? snapshot ?? undefined;

	useEffect(() => {
		if (persist && userId && fresh) writeSnapshot({ ...fresh, userId });
	}, [fresh, persist, userId]);

	return (
		<>
			{data ? (
				<Content
					data={data}
					host={host}
					live={fresh !== undefined && !offline}
				/>
			) : (
				!offline && <Skeleton label="Loading" lines={LOADING_LINES} />
			)}
			{offline && <OfflineLine hasContent={data !== undefined} />}
		</>
	);
}

/**
 * The Gloss homepage, shared by the web app and the extension's new tab page:
 * the page most friends marked, others worth reading, and what is waiting for
 * the reader. Search results take its place while something is typed.
 */
export function Home({ offline: isUnreachable = false, ...props }: HomeProps) {
	const [text] = useSearchText();
	const offline = !useOnline() || isUnreachable;
	const isSearching = text.trim() !== "";
	return (
		<div className="mx-auto w-full max-w-[70rem] px-5 pt-5 pb-24 md:px-7 md:pt-[18px]">
			<ErrorBoundary message="Your homepage didn’t load.">
				{/* Kept while searching, so clearing the search brings back the same
				    page at once. */}
				<div hidden={isSearching}>
					<HomeContent {...props} offline={offline} />
				</div>
			</ErrorBoundary>
			{isSearching && (
				<div className="min-[921px]:pt-4">
					<SearchResults
						enabled={(props.live ?? true) && !offline}
						host={props.host}
						readerId={props.userId}
					/>
				</div>
			)}
		</div>
	);
}
