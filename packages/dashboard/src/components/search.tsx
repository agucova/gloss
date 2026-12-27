/** @jsxImportSource react */
// The combobox pattern needs listbox and option roles on rich links, which
// `<datalist>` and `<option>` cannot hold.
/* oxlint-disable jsx-a11y/prefer-tag-over-role */
import { Search as SearchIcon } from "lucide-react";
import {
	type KeyboardEvent,
	type ReactNode,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";

import type { HomeHost } from "../types";

import { useSearch } from "../hooks/use-search";
import { cn } from "../utils/cn";
import { personHue } from "../utils/person-tint";
import { moveActive, type SearchHit } from "../utils/search-results";
import { HighlightedText } from "./highlighted-text";

interface SearchProps {
	host: HomeHost;
	readerId: string | undefined;
	enabled: boolean;
	/** The page itself, replaced while there is a query. */
	children: ReactNode;
}

function isTypingTarget(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			target.matches("input, textarea, select, [role=textbox]"))
	);
}

function HitBody({ hit }: { hit: SearchHit }) {
	const meta = [
		hit.kind === "comment" ? "Comment" : undefined,
		hit.author,
		hit.domain,
	]
		.filter(Boolean)
		.join(" · ");
	return (
		<>
			{hit.kind === "highlight" ? (
				<HighlightedText
					className="line-clamp-3 text-body leading-[1.7]"
					hue={hit.personId ? personHue(hit.personId) : undefined}
					text={hit.text}
				/>
			) : (
				<span className="line-clamp-3 text-body leading-snug font-medium text-foreground">
					{hit.text}
				</span>
			)}
			{hit.context && (
				<span className="mt-1 line-clamp-1 text-sm text-muted-foreground">
					on “{hit.context}”
				</span>
			)}
			<span className="mt-1 block truncate text-meta text-muted-foreground">
				{meta}
			</span>
		</>
	);
}

export function Search({ host, readerId, enabled, children }: SearchProps) {
	const [value, setValue] = useState("");
	const [active, setActive] = useState(-1);
	const inputRef = useRef<HTMLInputElement>(null);
	const listId = useId();

	const typed = value.trim();
	const { hits, upToDate } = useSearch(typed, readerId, enabled);

	useEffect(() => {
		function onKeyDown(event: globalThis.KeyboardEvent) {
			if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey)
				return;
			if (isTypingTarget(event.target)) return;
			event.preventDefault();
			inputRef.current?.focus();
		}
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, []);

	function clear() {
		setValue("");
		setActive(-1);
	}

	function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.key === "Escape") {
			event.preventDefault();
			if (value) clear();
			else inputRef.current?.blur();
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			if (hits.length === 0) return;
			event.preventDefault();
			const next = moveActive(
				active,
				event.key === "ArrowDown" ? 1 : -1,
				hits.length
			);
			setActive(next);
			document
				.getElementById(`${listId}-${next}`)
				?.scrollIntoView({ block: "nearest" });
			return;
		}
		// Only act on results for what is typed, never a stale list.
		if (event.key === "Enter" && upToDate && !event.nativeEvent.isComposing) {
			document.getElementById(`${listId}-${Math.max(active, 0)}`)?.click();
		}
	}

	const searching = typed.length > 0;
	const status = enabled
		? upToDate
			? hits.length === 0
				? `Nothing matches “${typed}”.`
				: `${hits.length} ${hits.length === 1 ? "result" : "results"}`
			: ""
		: "Search needs a connection.";

	return (
		<>
			<div className="flex h-12 items-center gap-3 rounded-lg border border-border bg-background px-4 transition-colors focus-within:border-foreground/40 hover:border-foreground/25">
				<SearchIcon
					aria-hidden="true"
					className="size-4 shrink-0 text-muted-foreground"
				/>
				<input
					aria-activedescendant={
						active >= 0 && searching ? `${listId}-${active}` : undefined
					}
					aria-autocomplete="list"
					aria-controls={listId}
					aria-expanded={searching && hits.length > 0}
					aria-label="Search highlights, bookmarks and comments"
					autoComplete="off"
					className="h-full min-w-0 flex-1 bg-transparent text-body text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
					onChange={(event) => {
						setValue(event.target.value);
						setActive(-1);
					}}
					onKeyDown={onKeyDown}
					placeholder="Search Gloss"
					ref={inputRef}
					role="combobox"
					spellCheck={false}
					type="search"
					value={value}
				/>
				{searching ? (
					<button
						className="shrink-0 cursor-pointer text-meta text-muted-foreground hover:text-foreground"
						onClick={() => {
							clear();
							inputRef.current?.focus();
						}}
						type="button"
					>
						Clear
					</button>
				) : (
					<kbd
						aria-hidden="true"
						className="hidden size-5 shrink-0 items-center justify-center rounded border border-border font-sans text-xs text-muted-foreground pointer-fine:flex"
					>
						/
					</kbd>
				)}
			</div>

			{searching ? (
				<div className="mt-8 max-w-[68ch] wrap-anywhere">
					<p
						aria-live="polite"
						className="min-h-5 text-meta text-muted-foreground"
					>
						{status}
					</p>
					<div
						aria-label="Search results"
						className="-mx-3 mt-2"
						id={listId}
						role="listbox"
					>
						{hits.map((hit, index) => (
							<a
								aria-selected={index === active}
								className={cn(
									"group/passage block rounded-lg px-3 py-3 hover:bg-muted/60",
									index === active && "bg-muted"
								)}
								href={hit.href}
								id={`${listId}-${index}`}
								key={hit.id}
								rel="noopener noreferrer"
								role="option"
								tabIndex={-1}
								target={host.pageTarget}
							>
								<HitBody hit={hit} />
							</a>
						))}
					</div>
				</div>
			) : (
				children
			)}
		</>
	);
}
