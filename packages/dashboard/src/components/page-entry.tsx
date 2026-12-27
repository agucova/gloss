/** @jsxImportSource react */
import { useState } from "react";

import type { HomeHost, Person } from "../types";
import type { PageGroup, Passage } from "../utils/group-by-page";
import type { PersonColors } from "../utils/shared-colors";

import { usePersonColors } from "../hooks/use-person-colors";
import { cn } from "../utils/cn";
import { listNames } from "../utils/group-by-page";
import { passageHref, safeHref } from "../utils/page-url";
import { relativeDay } from "../utils/relative-day";
import { Face, FaceStack } from "./face";
import { HighlightedText } from "./highlighted-text";
import { PersonName } from "./person-name";

interface PassageRowProps {
	passage: Passage;
	page: PageGroup;
	host: HomeHost;
	colors: PersonColors;
	isLead: boolean;
}

/** A passage, with whoever marked it beside it like a note in the margin. */
function PassageRow({ passage, page, host, colors, isLead }: PassageRowProps) {
	const [first, second, ...rest] = passage.people;
	const href = passageHref(page.url, passage.text);
	const { comment, commentCount } = passage;
	return (
		<li className="grid gap-x-8 gap-y-2 min-[761px]:grid-cols-[minmax(0,1fr)_196px]">
			<a
				className="block hover:[&_mark]:decoration-3"
				href={href}
				rel="noopener noreferrer"
				target={host.pageTarget}
			>
				<HighlightedText
					className={cn(
						"g-passage line-clamp-5",
						isLead && "text-[18px]/[1.6] min-[761px]:text-[20px]/[1.6]"
					)}
					friendColor={colors.get(first?._id) ?? 0}
					text={passage.text}
				/>
			</a>
			{first && (
				<div className="grid grid-cols-[26px_minmax(0,1fr)] content-start gap-x-2 pt-1 pl-0.5 text-sm wrap-anywhere">
					<Face color={colors.get(first._id)} person={first} />
					<div>
						<p className="mt-0.5">
							<PersonName host={host} person={first} />
							{second && rest.length === 0 && (
								<>
									{" and "}
									<PersonName host={host} person={second} />
								</>
							)}
							{rest.length > 0 && (
								<b className="font-semibold">
									{` and ${rest.length + 1} others`}
								</b>
							)}
						</p>
						{comment && (
							<p className="mt-1 line-clamp-5 text-[14.5px]/[1.45] text-soft">
								{comment.content}
							</p>
						)}
						{commentCount > (comment ? 1 : 0) && (
							<a
								className="g-details mt-0.5 inline-block text-ink underline underline-offset-3 hover:decoration-2"
								href={href}
								rel="noopener noreferrer"
								target={host.pageTarget}
							>
								{commentCount === 1 ? "1 comment" : `${commentCount} comments`}
							</a>
						)}
					</div>
				</div>
			)}
		</li>
	);
}

function summarize(people: readonly Person[], verb: string): string {
	return people.length < 3
		? `${listNames(people.map(({ name }) => name))} ${verb} this`
		: `${people.length} friends ${verb} this`;
}

interface PageEntryProps {
	page: PageGroup;
	host: HomeHost;
	/** The one page the screen leads with. */
	isLead?: boolean;
}

/** A page friends found worth keeping, with what they marked in it. */
export function PageEntry({ page, host, isLead = false }: PageEntryProps) {
	const [isOpen, setIsOpen] = useState(false);
	const { markers, passages, savers } = page;
	const everyone = [...markers, ...savers];
	const colors = usePersonColors(everyone.map(({ _id }) => _id));

	const shown = isLead ? 2 : 1;
	const hidden = passages.length - shown;
	// In the list, whoever marked a passage is beside it already.
	const isMarked = isLead && markers.length > 1;
	const people = isMarked ? markers : isLead ? everyone : savers;
	const summary = summarize(people, isMarked ? "marked" : "saved");

	return (
		<article
			className={cn(
				"border-t border-rule py-6 wrap-anywhere first-of-type:border-0 first-of-type:pt-0",
				isLead && "pb-[34px]"
			)}
		>
			<h2
				className={cn(
					"max-w-[26em] font-display text-xl/[1.3] font-medium text-balance",
					isLead &&
						"text-[29px]/[1.12] tracking-[-0.018em] min-[761px]:text-[36px]/[1.12]"
				)}
			>
				<a
					className="decoration-1 underline-offset-4 hover:underline"
					data-page-link
					href={safeHref(page.url)}
					rel="noopener noreferrer"
					target={host.pageTarget}
				>
					{page.title}
				</a>
			</h2>
			<p className="g-details mt-1.5 flex flex-wrap gap-x-2.5">
				{page.title !== page.domain && <span>{page.domain}</span>}
				<time dateTime={new Date(page.time).toISOString()}>
					{relativeDay(page.time)}
				</time>
			</p>

			{people.length > 0 && (
				<p
					className={cn(
						"mt-3 flex items-center gap-2.5 text-sm",
						isLead && "mt-4 text-body font-medium"
					)}
				>
					<FaceStack colors={colors} people={people} />
					<span>{summary}</span>
				</p>
			)}

			{passages.length > 0 && (
				<ul className={cn("mt-4 space-y-6", isLead && "mt-6")}>
					{passages.slice(0, isOpen ? undefined : shown).map((passage) => (
						<PassageRow
							colors={colors}
							host={host}
							isLead={isLead}
							key={passage.id}
							page={page}
							passage={passage}
						/>
					))}
				</ul>
			)}
			{hidden > 0 && (
				<button
					aria-expanded={isOpen}
					className="g-text-button mt-2 min-h-6 text-sm pointer-coarse:min-h-11"
					onClick={() => setIsOpen(!isOpen)}
					type="button"
				>
					{isOpen
						? "Show fewer"
						: `${hidden} more ${hidden === 1 ? "highlight" : "highlights"}`}
				</button>
			)}
		</article>
	);
}
