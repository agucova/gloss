import type { ReactNode } from "react";

import { Link } from "@tanstack/react-router";
import { useConvexConnectionState } from "convex/react";
import { useEffect, useState } from "react";

const TABS = [
	{ to: "/library", label: "All" },
	{ to: "/read-later", label: "To read" },
	{ to: "/tags", label: "Tags" },
] as const;

interface LibraryFrameProps {
	/** The setting or two that change what the list shows. */
	controls?: ReactNode;
	/** Beside the list, or above it where there's no room. */
	side?: ReactNode;
	children: ReactNode;
}

/** The title, the three screens it covers, and whatever they show. */
export function LibraryFrame({ controls, side, children }: LibraryFrameProps) {
	return (
		<main className="mx-auto w-full max-w-[1120px] px-5 pt-8.5 pb-13 min-[760px]:px-7">
			<h1 className="text-[2rem] leading-[1.14]">Library</h1>
			<div className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-rule">
				<nav aria-label="Library" className="flex gap-6">
					{TABS.map(({ to, label }) => (
						<Link
							activeOptions={{ includeSearch: false }}
							activeProps={{
								className: "border-ink font-semibold text-ink",
							}}
							className="-mb-px flex min-h-11 items-center border-b-2 text-body"
							inactiveProps={{
								className: "border-transparent text-soft hover:text-ink",
							}}
							key={to}
							to={to}
						>
							{label}
						</Link>
					))}
				</nav>
				{controls && (
					<div className="flex min-h-11 items-center gap-4 pb-1.5">
						{controls}
					</div>
				)}
			</div>
			<OfflineNotice />
			{side ? (
				<div className="mt-5 grid gap-x-13 gap-y-3 min-[920px]:grid-cols-[176px_minmax(0,1fr)]">
					{side}
					<div className="min-w-0">{children}</div>
				</div>
			) : (
				<div className="mt-5">{children}</div>
			)}
		</main>
	);
}

/** Longer than reconnecting takes when a laptop wakes or a network changes. */
const OFFLINE_AFTER_MS = 3000;

function OfflineNotice() {
	const { isWebSocketConnected } = useConvexConnectionState();
	const [isOffline, setIsOffline] = useState(false);

	useEffect(() => {
		const timer = setTimeout(
			() => setIsOffline(!isWebSocketConnected),
			isWebSocketConnected ? 0 : OFFLINE_AFTER_MS
		);
		return () => clearTimeout(timer);
	}, [isWebSocketConnected]);

	return (
		<div aria-live="polite">
			{isOffline && (
				<p className="g-notice mt-5">
					You're offline. Changes you make here wait until you're back.
				</p>
			)}
		</div>
	);
}
