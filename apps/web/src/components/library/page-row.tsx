import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import { cn, formatRelativeTime, HighlightedText } from "@gloss/dashboard";
import { AUDIENCES } from "@gloss/dashboard/utils/audience";
import {
	getDomain,
	passageHref,
	safeHref,
	titleFromUrl,
} from "@gloss/dashboard/utils/page-url";
import { personColor } from "@gloss/dashboard/utils/person-color";
import { Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Globe, Lock } from "lucide-react";
import { useState } from "react";

import { savedTime } from "@/components/cards/utils";
import { Avatar } from "@/components/ui/avatar";

import type {
	FriendPassage,
	LibraryRow,
	OwnHighlight,
	SavedPage,
} from "./types";

import { HighlightActions } from "./item-actions";
import { copyStatus, type CuriusAccess, useCuriusAccess } from "./on-curius";
import { usePendingDeletes } from "./pending-deletes";
import { PrivateNote } from "./private-note";
import { tagLabel } from "./tag-side";

const MAX_TAGS = 3;

interface PageRowProps {
	row: LibraryRow;
	/** Which screen the row's tags filter. */
	list: "/library" | "/read-later";
	/** Absent for pages that are only highlighted, which have no audience. */
	selection?: { isSelected: boolean; isActive: boolean; onToggle: () => void };
	actions: ReactNode;
	isOpen: boolean;
	onOpenChange: (isOpen: boolean) => void;
}

export function PageRow({
	row,
	list,
	selection,
	actions,
	isOpen,
	onOpenChange,
}: PageRowProps) {
	const { bookmark, highlights, friends, url } = row;
	const access = useCuriusAccess();
	const domain = getDomain(url);
	const title = row.title || titleFromUrl(url);
	const [firstHighlight] = highlights.items;
	const passageStatus =
		firstHighlight && highlightStatus(firstHighlight, access);

	const isPrivate = bookmark
		? bookmark.visibility === "private"
		: highlights.items.every(({ visibility }) => visibility === "private");
	// Imports were always on Curius, which is only worth saying beside a lock.
	const status =
		bookmark && (isPrivate || bookmark.importSource !== "curius")
			? copyStatus(bookmark, access)
			: undefined;
	const tags = (bookmark?.tags ?? []).filter(({ name }) => name !== "to-read");

	return (
		<article
			className={cn(
				"group relative isolate grid grid-cols-[24px_minmax(0,1fr)_auto] gap-x-3 border-b border-rule py-4",
				// Wider than the text, which stays in line with the rest of the page.
				selection?.isSelected &&
					"before:absolute before:-inset-x-3 before:inset-y-0 before:-z-1 before:bg-wash"
			)}
			data-library-row={row.urlHash}
			data-selected={selection?.isSelected}
		>
			<RowMark favicon={row.favicon} selection={selection} title={title} />
			<h2 className="font-display text-[1.03125rem] leading-[1.35] font-medium wrap-anywhere">
				<a
					className="line-clamp-2 underline-offset-4 hover:underline"
					data-row-title
					href={safeHref(url)}
					rel="noopener noreferrer"
					target="_blank"
				>
					{title}
				</a>
			</h2>
			<div className="-my-1.5 -mr-2 flex shrink-0 self-start pointer-coarse:-my-2.5">
				{actions}
			</div>
			<div className="col-start-2 -col-end-1 min-w-0 min-[760px]:col-end-3">
				<div className="g-details mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
					{title !== domain && (
						<span className="max-w-full truncate">{domain}</span>
					)}
					<time dateTime={new Date(row.savedAt).toISOString()}>
						{formatRelativeTime(row.savedAt)}
					</time>
					{bookmark?.held ? (
						<OnHold held={bookmark.held} toCurius={bookmark.toCurius} />
					) : (
						isPrivate && <OnlyMe />
					)}
					{status && <span>{status}</span>}
					{tags.slice(0, MAX_TAGS).map((tag) => (
						<Link
							className="g-tag min-h-6 max-w-40 px-2 text-meta group-data-[selected=true]:bg-rule hover:bg-rule"
							key={tag._id}
							search={{ tag: tag.name }}
							to={list}
						>
							<span className="truncate">{tagLabel(tag.name)}</span>
						</Link>
					))}
					{tags.length > MAX_TAGS && <span>+{tags.length - MAX_TAGS}</span>}
				</div>
			</div>
			{/* On phones, text to read gets the whole width of the row. */}
			<div className="col-span-full min-w-0 min-[760px]:col-start-2 min-[760px]:col-end-3">
				{isOpen ? (
					<AllHighlights
						onClose={() => onOpenChange(false)}
						row={row}
						url={url}
					/>
				) : (
					firstHighlight && (
						<div className="mt-2 flex flex-col items-start gap-x-3 min-[760px]:flex-row min-[760px]:items-baseline">
							<a
								className="min-w-0"
								href={passageHref(url, firstHighlight.text)}
								rel="noopener noreferrer"
								target="_blank"
							>
								<HighlightedText
									className="g-passage-row line-clamp-2 leading-[1.65] min-[760px]:line-clamp-1 [&_mark]:py-0"
									text={firstHighlight.text}
								/>
							</a>
							{highlights.total > 1 && (
								<button
									aria-expanded={false}
									aria-label={`${highlights.total - 1} more on ${title}`}
									className="g-text-button min-h-6 shrink-0 text-meta pointer-coarse:min-h-11"
									onClick={() => onOpenChange(true)}
									type="button"
								>
									{highlights.total - 1} more
								</button>
							)}
						</div>
					)
				)}
				{!isOpen && passageStatus && (
					<p className="g-details mt-1">{passageStatus}</p>
				)}
				{friends && <FriendsMarked friends={friends} url={url} />}
				{bookmark?.note && <PrivateNote note={bookmark.note} />}
			</div>
		</article>
	);
}

/** The site's icon, giving way to a checkbox once there's reason to select. */
function RowMark({
	favicon,
	title,
	selection,
}: Pick<PageRowProps, "selection"> & {
	favicon?: string;
	title: string;
}) {
	const [broken, setBroken] = useState<string>();
	const icon =
		favicon && favicon !== broken ? (
			<img
				alt=""
				className="size-4 rounded-sm"
				loading="lazy"
				onError={() => setBroken(favicon)}
				referrerPolicy="no-referrer"
				src={favicon}
			/>
		) : (
			<Globe aria-hidden="true" className="size-4 text-soft/60" />
		);
	if (!selection) {
		return <span className="grid size-6 place-items-center">{icon}</span>;
	}
	const { isSelected, isActive, onToggle } = selection;
	return (
		<label className="grid size-6 cursor-pointer place-items-center *:[grid-area:1/1]">
			<span
				className={cn(
					isActive
						? "opacity-0"
						: "group-focus-within:opacity-0 pointer-fine:group-hover:opacity-0"
				)}
			>
				{icon}
			</span>
			<input
				aria-label={`Select ${title}`}
				checked={isSelected}
				className={cn(
					"z-1 size-4 cursor-pointer accent-ink",
					!isActive &&
						"opacity-0 group-focus-within:opacity-100 pointer-fine:group-hover:opacity-100"
				)}
				data-key="x"
				onChange={onToggle}
				type="checkbox"
			/>
		</label>
	);
}

function OnlyMe() {
	return (
		<span title="Only me">
			<Lock aria-hidden="true" className="size-3.5" />
			<span className="sr-only">Only me</span>
		</span>
	);
}

function OnHold({
	held,
	toCurius = false,
}: {
	held: NonNullable<SavedPage["held"]>;
	toCurius?: boolean;
}) {
	const time = new Date(held.until).toLocaleTimeString(undefined, {
		timeStyle: "short",
	});
	const audience = AUDIENCES.find(
		(option) =>
			option.visibility === held.visibility && option.toCurius === toCurius
	);
	return (
		<span className="inline-flex items-center gap-1">
			<Lock aria-hidden="true" className="size-3.5" />
			Only me until {time}, then {audience?.label}
		</span>
	);
}

function AllHighlights({
	row,
	url,
	onClose,
}: {
	row: LibraryRow;
	url: string;
	onClose: () => void;
}) {
	const { items, total } = row.highlights;
	const hidden = usePendingDeletes();
	const all = useQuery(
		api.library.pageHighlights,
		total > items.length ? { urlHash: row.urlHash } : "skip"
	);
	const shown = (all ?? items).filter(({ _id }) => !hidden.has(_id));

	return (
		<>
			<ul className="mt-3 space-y-4">
				{shown.map((highlight) => (
					<FullPassage highlight={highlight} key={highlight._id} url={url} />
				))}
			</ul>
			<button
				aria-expanded
				className="g-text-button mt-2 min-h-6 text-meta pointer-coarse:min-h-11"
				onClick={onClose}
				type="button"
			>
				Show less
			</button>
		</>
	);
}

/** Imports were always on Curius, which is only worth saying beside a lock. */
function highlightStatus(highlight: OwnHighlight, access: CuriusAccess) {
	return highlight.visibility === "private" ||
		highlight.importSource !== "curius"
		? copyStatus(highlight, access)
		: undefined;
}

function FullPassage({
	highlight,
	url,
}: {
	highlight: OwnHighlight;
	url: string;
}) {
	const access = useCuriusAccess();
	const isPrivate = highlight.visibility === "private";
	const status = highlightStatus(highlight, access);
	return (
		<li className="group/passage relative">
			<div className="min-w-0 min-[760px]:pr-12">
				<a
					className="block max-w-[68ch]"
					href={passageHref(url, highlight.text)}
					rel="noopener noreferrer"
					target="_blank"
				>
					<HighlightedText className="g-passage-row" text={highlight.text} />
				</a>
				<p className="g-details mt-1 flex min-h-6 flex-wrap items-center gap-x-2 pr-12 pointer-coarse:min-h-11">
					{formatRelativeTime(savedTime(highlight))}
					{isPrivate && <OnlyMe />}
					{status && <span>{status}</span>}
				</p>
			</div>
			{/* Beside the date on phones, where a column of its own costs too much. */}
			<div className="absolute right-0 bottom-0 min-[760px]:top-0 min-[760px]:bottom-auto">
				<HighlightActions highlight={highlight} />
			</div>
		</li>
	);
}

function FriendsMarked({
	friends,
	url,
}: {
	friends: FriendPassage;
	url: string;
}) {
	const { person, text, total } = friends;
	return (
		<div className="mt-2.5 flex items-start gap-2.5">
			<Avatar
				className="mt-0.5"
				image={person.image}
				name={person.name}
				personId={person._id}
				size="xs"
			/>
			<div className="min-w-0">
				<a
					className="block"
					href={passageHref(url, text)}
					rel="noopener noreferrer"
					target="_blank"
				>
					<HighlightedText
						className="g-passage-row line-clamp-2 pb-1 leading-[1.65]"
						friendColor={personColor(person._id)}
						text={text}
					/>
				</a>
				<p className="g-details">
					{person.name}
					{total > 1 && `, and ${total - 1} more from friends`}
				</p>
			</div>
		</div>
	);
}
