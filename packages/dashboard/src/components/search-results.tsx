/** @jsxImportSource react */
import { type KeyboardEvent, useMemo } from "react";

import type { HomeHost } from "../types";

import { PersonColorsContext } from "../hooks/use-person-colors";
import { useSearch } from "../hooks/use-search";
import { cn } from "../utils/cn";
import { listNames } from "../utils/group-by-page";
import { personColors } from "../utils/person-color";
import {
	arrangeResults,
	type Line,
	markMatches,
	type PageResult,
	type SearchHit,
	searchWords,
} from "../utils/search-results";
import { useSearchText } from "../utils/search-text";
import { ErrorBoundary } from "./error-boundary";
import { Face } from "./face";
import { currentResults, focusSearchField } from "./search-focus";
import { Skeleton } from "./skeleton";

const MATCH =
	"bg-transparent font-medium text-ink underline decoration-act decoration-2 underline-offset-4";

interface SearchResultsProps {
	host: HomeHost;
	readerId: string | undefined;
	/** Only what the reader saved themselves. */
	mine?: boolean;
	/** Signed in, and online as far as is known. */
	enabled?: boolean;
}

function Marked({ text, words }: { text: string; words: readonly string[] }) {
	let position = 0;
	return markMatches(text, words).map((piece) => {
		const key = position;
		position += piece.text.length;
		return piece.isMatch ? (
			<mark className={MATCH} key={key}>
				{piece.text}
			</mark>
		) : (
			piece.text
		);
	});
}

function HitFace({ hit, className }: { hit: SearchHit; className: string }) {
	if (!hit.person) return <span />;
	return (
		<span className={cn("pl-0.5", className)} title={hit.person.name}>
			<Face
				color={hit.isOwn ? "you" : undefined}
				person={hit.person}
				size={16}
			/>
		</span>
	);
}

/** Every row's match starts at the same place, so the eye can run down it. */
function LineRow({ line, host }: { line: Line; host: HomeHost }) {
	const { hit, others, before, match, after } = line;
	const by = hit.isOwn ? "you" : hit.person?.name;
	return (
		<li className="relative grid grid-cols-[26px_minmax(0,1fr)_minmax(0,1.4fr)] items-baseline border-b border-rule py-2 font-display text-[15.5px]/[1.5] text-soft hover:bg-wash hover:text-ink min-[761px]:grid-cols-[28px_minmax(0,1fr)_minmax(0,1.3fr)_220px] min-[761px]:text-reading/[1.5] pointer-coarse:py-2.5">
			<HitFace className="self-center" hit={hit} />
			{/* `after:` makes the whole row the link's target. */}
			<a
				className="col-span-2 grid grid-cols-subgrid outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:outline-ink"
				data-result
				href={hit.href}
				rel="noopener noreferrer"
				target={host.pageTarget}
			>
				<span className="flex justify-end overflow-hidden mask-[linear-gradient(90deg,transparent,#000_28px)] whitespace-pre">
					<span className="shrink-0">{before}</span>
				</span>
				<span className="truncate whitespace-pre">
					<mark className={MATCH}>{match}</mark>
					{after}
				</span>
			</a>
			<span className="g-details pointer-events-none relative hidden truncate pl-5 min-[761px]:block">
				{others > 0 && `${others + 1} people, `}
				{hit.title}
				{by && <span className="sr-only">, marked by {by}</span>}
			</span>
		</li>
	);
}

interface PageRowProps {
	page: PageResult;
	words: readonly string[];
	host: HomeHost;
}

function PageRow({ page, words, host }: PageRowProps) {
	const details = [
		page.title !== page.domain && page.domain,
		page.savedBy.length > 0 && `saved by ${listNames(page.savedBy)}`,
	].filter(Boolean);
	return (
		<li className="border-b border-rule py-4 wrap-anywhere">
			<h3 className="max-w-[40em] font-display text-xl/[1.3] font-medium">
				<a
					className="decoration-1 underline-offset-4 hover:underline"
					data-result
					href={page.href}
					rel="noopener noreferrer"
					target={host.pageTarget}
				>
					<Marked text={page.title} words={words} />
				</a>
			</h3>
			{details.length > 0 && (
				<p className="g-details mt-1">{details.join(", ")}</p>
			)}
			{page.hits.length > 0 && (
				<ul className="mt-2 space-y-2">
					{page.hits.map(({ hit, others }) => (
						<li
							className="grid max-w-[68ch] grid-cols-[26px_minmax(0,1fr)] items-baseline"
							key={hit.id}
						>
							<HitFace className="self-start pt-0.5" hit={hit} />
							<a
								className={
									hit.kind === "highlight"
										? "line-clamp-3 font-display text-body hover:underline"
										: "line-clamp-3 text-[14.5px]/[1.45] text-soft hover:underline"
								}
								data-result
								href={hit.href}
								rel="noopener noreferrer"
								target={host.pageTarget}
							>
								{hit.kind === "comment" && (
									<span className="sr-only">Comment: </span>
								)}
								<Marked text={hit.text} words={words} />
								{others > 0 && (
									<span className="g-details ml-2">{others + 1} people</span>
								)}
							</a>
						</li>
					))}
				</ul>
			)}
		</li>
	);
}

function onKeyDown(event: KeyboardEvent) {
	if (event.key === "Escape") {
		event.preventDefault();
		focusSearchField();
		return;
	}
	const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
	if (!step) return;
	const links = currentResults();
	const at = links.indexOf(document.activeElement as HTMLElement);
	if (at < 0) return;
	event.preventDefault();
	if (at + step < 0) focusSearchField();
	else links[at + step]?.focus();
}

function Results({
	host,
	readerId,
	mine = false,
	enabled = true,
}: SearchResultsProps) {
	const [text] = useSearchText();
	const typed = text.trim();
	const { hits, query, isComplete } = useSearch(typed, {
		readerId,
		mine,
		enabled,
	});
	const { lines, pages } = useMemo(
		() => arrangeResults(hits, query ?? ""),
		[hits, query]
	);
	const colors = useMemo(
		() => personColors(hits.flatMap(({ person }) => person?._id ?? [])),
		[hits]
	);
	const words = useMemo(() => searchWords(query ?? ""), [query]);

	if (!enabled) return <p>Search needs a connection.</p>;
	if (query === undefined) {
		return <Skeleton label="Searching" lines={["w-5/6", "w-4/6", "w-11/12"]} />;
	}

	const count = lines.length + pages.length;
	const isEmpty = count === 0;
	return (
		// Arrow keys move between the links inside, which are focusable already.
		// oxlint-disable-next-line jsx-a11y/no-static-element-interactions
		<div data-search-query={query} onKeyDown={onKeyDown}>
			<output className={isEmpty ? "sr-only" : "g-details block"}>
				{isEmpty
					? `Nothing with “${query}”`
					: isComplete
						? `${count} ${count === 1 ? "result" : "results"}`
						: `Nothing has every word of “${query}”. These come closest.`}
			</output>
			{isEmpty && (
				<>
					<h1 className="max-w-[24em] text-[29px]/[1.14] text-balance wrap-anywhere min-[761px]:text-[32px]/[1.14]">
						Nothing with “{query}”
					</h1>
					<p className="mt-3 max-w-[60ch] text-pretty text-soft">
						We looked in titles, highlights, comments and tags,{" "}
						{mine ? "in your library." : "yours and your friends’."}
					</p>
				</>
			)}
			<PersonColorsContext value={colors}>
				{lines.length > 0 && (
					<section className="mt-6">
						<h2 className="g-label mb-2">Highlights</h2>
						<ul className="border-t border-rule">
							{lines.map((line) => (
								<LineRow host={host} key={line.hit.id} line={line} />
							))}
						</ul>
					</section>
				)}
				{pages.length > 0 && (
					<section className="mt-6">
						<h2 className="g-label">Pages</h2>
						<ul>
							{pages.map((page) => (
								<PageRow host={host} key={page.key} page={page} words={words} />
							))}
						</ul>
					</section>
				)}
			</PersonColorsContext>
		</div>
	);
}

/** What matches the text in `SearchField`, in place of the page's own content. */
export function SearchResults(props: SearchResultsProps) {
	const [text] = useSearchText();
	return (
		<ErrorBoundary message="Search didn’t work." resetOn={text}>
			<Results {...props} />
		</ErrorBoundary>
	);
}
