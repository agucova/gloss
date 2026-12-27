/** @jsxImportSource react */
import { useMutation } from "convex/react";
import { useEffect } from "react";

import type { Id } from "../../../../convex/_generated/dataModel";
import type { HomeHost, HomeSnapshot } from "../types";

import { api } from "../../../../convex/_generated/api";
import { useHomeData } from "../hooks/use-home-data";
import { cn } from "../utils/cn";
import { writeSnapshot } from "../utils/snapshot";
import { NoticeLine } from "./notice-line";
import { Search } from "./search";
import { Shelf } from "./shelf";
import { Stream } from "./stream";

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

/**
 * The Gloss homepage, shared by the web app and the extension's new tab page:
 * what friends found worth marking, what you meant to read, and a way back to
 * what you saved.
 */
export function Home({
	host,
	live = true,
	userId,
	snapshot,
	persist = false,
	offline = false,
}: HomeProps) {
	const fresh = useHomeData(live);
	const markRead = useMutation(api.bookmarks.toggleReadLater);
	const data = fresh ?? snapshot ?? undefined;

	useEffect(() => {
		if (persist && userId && fresh) writeSnapshot({ ...fresh, userId });
	}, [fresh, persist, userId]);

	async function onRead(id: string) {
		try {
			await markRead({ id: id as Id<"bookmarks"> });
		} catch (error) {
			// The page stays on the list, which is what the reader sees.
			console.warn("[Gloss] Could not mark as read:", error);
		}
	}

	return (
		<div className="mx-auto w-full max-w-4xl px-4 pt-6 pb-24 sm:px-6 sm:pt-10">
			<Search enabled={live && !offline} host={host} readerId={userId}>
				<NoticeLine
					hasContent={Boolean(data)}
					host={host}
					live={live}
					offline={offline}
				/>
				{/* Nothing is drawn while waiting: a blank moment is calmer than
				    placeholders that turn into something else. */}
				<div
					className={cn(
						"grid gap-x-14 gap-y-16 md:grid-cols-[minmax(0,1fr)_15rem] lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-x-16",
						!data && "invisible"
					)}
				>
					{data && (
						<>
							<Stream data={data} host={host} />
							<Shelf
								data={data}
								host={host}
								onRead={fresh && !offline ? onRead : undefined}
							/>
						</>
					)}
				</div>
			</Search>
		</div>
	);
}
