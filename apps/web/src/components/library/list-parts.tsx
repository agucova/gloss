import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import Loader from "@/components/loader";
import { Input } from "@/components/ui/input";

export function EmptyState({
	icon: Icon,
	title,
	children,
}: {
	icon: LucideIcon;
	title: string;
	children?: ReactNode;
}) {
	return (
		<div className="py-16 text-center">
			<Icon className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
			<p className="text-sm text-foreground">{title}</p>
			{children && (
				<div className="mx-auto mt-1 max-w-[42ch] text-sm text-muted-foreground">
					{children}
				</div>
			)}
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
		<div aria-live="polite" className="flex justify-center py-6" ref={ref}>
			<Loader className="size-5 text-muted-foreground" inline />
			<span className="sr-only">Loading more</span>
		</div>
	);
}

/** Reports the query once typing pauses. Escape clears it. */
export function SearchField({
	label,
	onSearch,
}: {
	label: string;
	onSearch: (query: string) => void;
}) {
	const [value, setValue] = useState("");

	useEffect(() => {
		const timer = setTimeout(() => onSearch(value.trim()), value ? 250 : 0);
		return () => clearTimeout(timer);
	}, [value, onSearch]);

	return (
		<div className="relative">
			<Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
			<Input
				aria-label={label}
				className="h-10 rounded-md border-border/60 bg-muted/30 pr-10 pl-9 focus-visible:bg-background"
				onChange={(event) => setValue(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") setValue("");
				}}
				placeholder={label}
				value={value}
			/>
			{value && (
				<button
					aria-label="Clear search"
					className="absolute top-1/2 right-1 -translate-y-1/2 rounded p-2 text-muted-foreground transition-colors hover:text-foreground"
					onClick={() => setValue("")}
					type="button"
				>
					<X className="h-4 w-4" />
				</button>
			)}
		</div>
	);
}
