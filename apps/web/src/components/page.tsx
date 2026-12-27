import type { ReactNode } from "react";

import { cn } from "@gloss/dashboard";
import { useConvexConnectionState } from "convex/react";
import { useEffect, useState } from "react";

/** Literata, for the one title a screen leads with. */
export const TITLE = "text-[2rem] leading-[1.14] text-balance wrap-anywhere";
/** A sentence or two under a title. */
export const LEAD =
	"font-display text-lg leading-[1.55] text-pretty text-soft sm:text-xl";
export const TEXT_LINK =
	"text-act underline decoration-1 underline-offset-[3px] hover:decoration-2";

/** Lines up with the header, and keeps text to a readable width. */
export function Page({
	children,
	className,
}: {
	children: ReactNode;
	className?: string;
}) {
	return (
		<main className="mx-auto w-full max-w-page px-5 pt-9 pb-24 md:px-7">
			<div className={cn("max-w-[820px]", className)}>{children}</div>
		</main>
	);
}

/** Long enough for a normal reconnection to go unmentioned. */
const OFFLINE_AFTER_MS = 2500;

function useIsOffline(): boolean {
	const { isWebSocketConnected } = useConvexConnectionState();
	const [isOffline, setIsOffline] = useState(false);

	useEffect(() => {
		if (isWebSocketConnected) return;
		const timer = setTimeout(() => setIsOffline(true), OFFLINE_AFTER_MS);
		return () => {
			clearTimeout(timer);
			setIsOffline(false);
		};
	}, [isWebSocketConnected]);

	return isOffline;
}

/** Says why nothing new arrives. What is already here stays on screen. */
export function OfflineNotice() {
	const isOffline = useIsOffline();
	return (
		<div aria-live="polite">
			{isOffline && (
				<p className="g-notice mb-6">
					You're offline. This will catch up when you're back.
				</p>
			)}
		</div>
	);
}

/** Grey lines in the shape of a list, once loading has taken a moment. */
export function LoadingRows({
	rows = 4,
	withFaces = false,
}: {
	rows?: number;
	withFaces?: boolean;
}) {
	return (
		<div className="animate-in delay-200 duration-150 fill-mode-both fade-in">
			<output className="sr-only">Loading</output>
			<div aria-hidden="true">
				{Array.from({ length: rows }, (_, row) => (
					<div
						className="flex items-center gap-4 border-b border-rule py-4"
						key={row}
					>
						{withFaces && (
							<span className="size-8 shrink-0 rounded-full bg-wash" />
						)}
						<span className="flex-1 space-y-2.5">
							<span
								className="block h-3.5 rounded-sm bg-wash"
								style={{ width: `${52 - (row % 3) * 9}%` }}
							/>
							<span
								className="block h-3 rounded-sm bg-wash"
								style={{ width: `${30 + (row % 2) * 12}%` }}
							/>
						</span>
					</div>
				))}
			</div>
		</div>
	);
}
