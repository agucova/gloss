import type { HomeHost } from "@gloss/dashboard";
import type { ErrorComponentProps } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { cn } from "@gloss/dashboard";
import { useEffect, useRef } from "react";

export const SEARCH_HOST: HomeHost = { webUrl: "", pageTarget: "_blank" };

/** One sentence and one way on. */
export function EmptyState({
	children,
	action,
}: {
	children: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div className="py-13">
			<p className="mb-4 max-w-[44ch] text-body text-pretty">{children}</p>
			{action}
		</div>
	);
}

export function ListFailed({ reset }: Pick<ErrorComponentProps, "reset">) {
	return (
		<div className="py-13" role="alert">
			<p className="mb-4 max-w-[44ch] text-body text-pretty">
				This list didn't load. Everything in it is safe.
			</p>
			<button className="g-button" onClick={reset} type="button">
				Try again
			</button>
		</div>
	);
}

/** Loads the next page as the end of the list approaches the viewport. */
export function LoadMore({
	isLoading,
	onLoad,
}: {
	isLoading: boolean;
	onLoad: () => void;
}) {
	const ref = useRef<HTMLDivElement>(null);

	useEffect(() => {
		const element = ref.current;
		if (!element || isLoading) return;
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry?.isIntersecting) onLoad();
			},
			{ rootMargin: "600px" }
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, [isLoading, onLoad]);

	return (
		<div className="py-6" ref={ref}>
			<LoadingLines label="Loading more">
				<GreyLine className="w-2/5" />
			</LoadingLines>
		</div>
	);
}

/**
 * Grey lines in the shape of what is loading. They wait 200ms, so that a fast
 * answer doesn't flash.
 */
export function LoadingLines({
	label,
	children,
}: {
	label: string;
	children: ReactNode;
}) {
	return (
		<div className="animate-in delay-200 duration-150 fade-in-0 fill-mode-backwards motion-reduce:duration-0">
			<output className="sr-only">{label}</output>
			<div aria-hidden="true">{children}</div>
		</div>
	);
}

export function GreyLine({ className }: { className?: string }) {
	return <div className={cn("h-4 rounded-sm bg-wash", className)} />;
}

export function LoadingRows() {
	return (
		<LoadingLines label="Loading">
			{["w-3/5", "w-2/5", "w-1/2", "w-2/3", "w-2/5", "w-1/2"].map(
				(width, index) => (
					// oxlint-disable-next-line react/no-array-index-key -- never reordered
					<div className="border-b border-rule py-4 pl-9" key={index}>
						<GreyLine className={width} />
						<GreyLine className="mt-2 h-3 w-32" />
						<GreyLine className="mt-3 w-4/5" />
					</div>
				)
			)}
		</LoadingLines>
	);
}
