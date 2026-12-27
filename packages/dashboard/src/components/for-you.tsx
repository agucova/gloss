/** @jsxImportSource react */
import { X } from "lucide-react";
import { useState } from "react";

import type { HomeActions } from "../hooks/use-home-actions";
import type { FriendRequest, HomeHost, Note, Person } from "../types";

import { cn } from "../utils/cn";
import { listNames } from "../utils/group-by-page";
import { passageHref, titleFromUrl } from "../utils/page-url";
import { relativeDay } from "../utils/relative-day";
import { Face } from "./face";
import { PersonName } from "./person-name";
import { Section } from "./section";

const DID = {
	reply: "replied to you",
	mention: "mentioned you",
	comment: "commented on your highlight",
};

const ROW = "grid grid-cols-[36px_minmax(0,1fr)] pl-0.5 text-sm/[1.4]";

/** Yellow is for the reader's own things, and this is their name. */
function NoteText({ note, me }: { note: Note; me: Person }) {
	const name = `@${me.name}`;
	const at = note.content.indexOf(name);
	if (at < 0) return note.content;
	return (
		<>
			{note.content.slice(0, at)}
			<mark className="g-mark-own mx-0">{name}</mark>
			{note.content.slice(at + name.length)}
		</>
	);
}

interface NoteRowProps {
	note: Note;
	me: Person;
	host: HomeHost;
	actions: HomeActions | undefined;
}

function NoteRow({ note, me, host, actions }: NoteRowProps) {
	return (
		<div className={cn(ROW, "group/note relative")}>
			<Face className="mt-1" person={note.author} size={24} />
			<a
				className="block pr-6"
				href={passageHref(note.url, note.passage)}
				onClick={() => actions?.markSeen(note.id)}
				rel="noopener noreferrer"
				target={host.pageTarget}
			>
				<b className="font-semibold">{note.author.name}</b> {DID[note.kind]}
				<span className="line-clamp-3 decoration-1 underline-offset-3 group-hover/note:underline">
					<NoteText me={me} note={note} />
				</span>
				<span className="g-details mt-0.5 line-clamp-2">
					{note.title || titleFromUrl(note.url)}, {relativeDay(note.savedAt)}
				</span>
			</a>
			{actions && (
				<button
					aria-label={`Dismiss what ${note.author.name} wrote`}
					className="g-icon-button absolute -top-1 -right-1.5 size-7 focus-visible:opacity-100 pointer-coarse:-top-2.5 pointer-coarse:-right-3 pointer-coarse:size-11 pointer-fine:opacity-0 pointer-fine:group-hover/note:opacity-100 pointer-fine:focus-visible:opacity-100"
					onClick={() => actions.markSeen(note.id)}
					type="button"
				>
					<X aria-hidden="true" className="size-4" />
				</button>
			)}
		</div>
	);
}

interface RequestRowProps {
	request: FriendRequest;
	host: HomeHost;
	actions: HomeActions | undefined;
}

function RequestRow({ request, host, actions }: RequestRowProps) {
	const { from, mutualFriends } = request;
	return (
		<div className={ROW}>
			<Face className="mt-1" person={from} size={24} />
			<div>
				<p>
					<PersonName host={host} person={from} /> wants to be friends
				</p>
				{mutualFriends.length > 0 && (
					<p className="g-details mt-0.5">
						Friends with {listNames(mutualFriends)}
					</p>
				)}
				<p className="mt-2 flex gap-2">
					<button
						aria-label={`Accept ${from.name}`}
						className="g-button g-button-main g-button-small disabled:opacity-100 pointer-coarse:min-h-11"
						disabled={!actions}
						onClick={() => actions?.accept(request)}
						type="button"
					>
						Accept
					</button>
					<button
						aria-label={`Decline ${from.name}`}
						className="g-button g-button-small disabled:opacity-100 pointer-coarse:min-h-11"
						disabled={!actions}
						onClick={() => actions?.decline(request)}
						type="button"
					>
						Decline
					</button>
				</p>
			</div>
		</div>
	);
}

interface ForYouProps {
	notes: readonly Note[];
	requests: readonly FriendRequest[];
	me: Person;
	host: HomeHost;
	actions: HomeActions | undefined;
}

/** What friends said to the reader, and who asked to be one. */
export function ForYou({ notes, requests, me, host, actions }: ForYouProps) {
	const [isOpen, setIsOpen] = useState(false);
	const rows = [
		...notes.map((note) => ({
			key: note.id,
			row: <NoteRow actions={actions} host={host} me={me} note={note} />,
		})),
		...requests.map((request) => ({
			key: request.id,
			row: <RequestRow actions={actions} host={host} request={request} />,
		})),
	];
	if (rows.length === 0) return null;
	return (
		<Section title="For you">
			<ul>
				{rows.map(({ key, row }, index) => (
					<li
						className={cn(
							"border-t border-rule py-3 first:border-0 first:pt-0",
							// On small screens this is above everything else.
							index > 0 && !isOpen && "max-[920px]:hidden"
						)}
						key={key}
					>
						{row}
					</li>
				))}
			</ul>
			{rows.length > 1 && !isOpen && (
				<button
					className="g-text-button min-h-9 text-sm min-[921px]:hidden pointer-coarse:min-h-11"
					onClick={() => setIsOpen(true)}
					type="button"
				>
					Show {rows.length - 1} more
				</button>
			)}
		</Section>
	);
}
