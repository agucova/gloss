/** @jsxImportSource react */
import { Search, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef } from "react";

import { setSearchText, useSearchText } from "../utils/search-text";
import { currentResults, SEARCH_FIELD_ID } from "./search-focus";

function isTypingTarget(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			target.matches("input, textarea, select, [role=textbox]"))
	);
}

interface SearchFieldProps {
	label?: string;
	placeholder?: string;
}

/** Fills its container. What is typed is shown by `SearchResults`. */
export function SearchField({
	label = "Search titles, highlights, comments and tags",
	placeholder = "Find anything",
}: SearchFieldProps) {
	const [text, setText] = useSearchText();
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		function onKeyDown(event: globalThis.KeyboardEvent) {
			if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey)
				return;
			if (isTypingTarget(event.target)) return;
			event.preventDefault();
			inputRef.current?.focus();
			inputRef.current?.select();
		}
		document.addEventListener("keydown", onKeyDown);
		return () => {
			document.removeEventListener("keydown", onKeyDown);
			// An old search shouldn't greet anyone on the next page.
			setSearchText("");
		};
	}, []);

	function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.nativeEvent.isComposing) return;
		if (event.key === "Escape") {
			event.preventDefault();
			if (text) setText("");
			else inputRef.current?.blur();
		} else if (event.key === "ArrowDown") {
			const [first] = currentResults();
			if (!first) return;
			event.preventDefault();
			first.focus();
		} else if (event.key === "Enter") {
			// Nothing while the results still answer an earlier search.
			currentResults(text.trim())[0]?.click();
		}
	}

	return (
		<div className="flex h-10 w-full items-center gap-2.5 rounded-full border border-field bg-bg pr-1.5 pl-3.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink hover:border-soft pointer-coarse:h-11">
			<Search aria-hidden="true" className="size-4 shrink-0 text-soft" />
			<input
				aria-label={label}
				autoComplete="off"
				className="h-full min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-soft pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
				id={SEARCH_FIELD_ID}
				onChange={(event) => setText(event.target.value)}
				onKeyDown={onKeyDown}
				placeholder={placeholder}
				ref={inputRef}
				spellCheck={false}
				type="search"
				value={text}
			/>
			{text ? (
				<button
					aria-label="Clear search"
					className="g-icon-button size-7 rounded-full"
					onClick={() => {
						setText("");
						inputRef.current?.focus();
					}}
					type="button"
				>
					<X aria-hidden="true" className="size-4" />
				</button>
			) : (
				<kbd
					aria-hidden="true"
					className="mr-1.5 hidden size-5 shrink-0 place-items-center rounded-sm border border-edge font-sans text-meta text-soft min-[761px]:pointer-fine:grid"
				>
					/
				</kbd>
			)}
		</div>
	);
}
