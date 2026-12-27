import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import { formatRelativeTime } from "@gloss/dashboard";
import { listNames } from "@gloss/dashboard/utils/group-by-page";
import { safeHref } from "@gloss/dashboard/utils/page-url";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
	LoadingRows,
	OfflineNotice,
	Page,
	TEXT_LINK,
	TITLE,
} from "@/components/page";
import { CuriusPeople } from "@/components/profile/curius-people";
import { PersonRow } from "@/components/profile/person-row";
import { RelationshipActions } from "@/components/profile/relationship-actions";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/friends")({
	component: PeoplePage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "People · Gloss" }] }),
});

const MIN_QUERY_LENGTH = 2;

type Requests = NonNullable<
	ReturnType<typeof useQuery<typeof api.friendships.listPending>>
>;
type Friend = NonNullable<
	ReturnType<typeof useQuery<typeof api.friendships.listFriends>>
>[number];

function PeoplePage() {
	const friends = useQuery(api.friendships.listFriends);
	const incoming = useQuery(api.friendships.listPending);
	const sent = useQuery(api.friendships.listSent);
	const me = useQuery(api.users.getMe);
	const profileUrl = me?.username
		? `${window.location.origin}/u/${me.username}`
		: undefined;
	const knownIds = new Set([
		...(friends ?? []).map((friend) => friend._id),
		...(incoming ?? []).map((request) => request.requesterId),
		...(sent ?? []).map((request) => request.addresseeId),
	]);
	const [input, setInput] = useState("");
	const [query, setQuery] = useState("");

	useEffect(() => {
		const timer = setTimeout(() => setQuery(input.trim()), 200);
		return () => clearTimeout(timer);
	}, [input]);

	const searching = input.trim().length >= MIN_QUERY_LENGTH;

	return (
		<Page>
			<OfflineNotice />
			<h1 className={TITLE}>People</h1>
			{incoming && !searching && <IncomingRequests requests={incoming} />}

			<search className="relative mt-7 block max-w-md">
				<Search
					aria-hidden="true"
					className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-soft"
				/>
				<Input
					aria-label="Find people"
					autoComplete="off"
					className="h-11 pl-9.5"
					onChange={(event) => setInput(event.target.value)}
					placeholder="Name, username or email"
					type="search"
					value={input}
				/>
			</search>

			{searching ? (
				<PeopleResults query={query} />
			) : (
				<div className="mt-9 space-y-13">
					<Friends friends={friends} />

					{sent && sent.length > 0 && (
						<PeopleSection title="Requests you sent">
							{sent.map(
								({ _id, addressee }) =>
									addressee && (
										<PersonRow key={_id} person={addressee}>
											<RelationshipActions
												friendshipId={_id}
												name={addressee.name}
												relationship="outgoing"
												userId={addressee._id}
											/>
										</PersonRow>
									)
							)}
						</PeopleSection>
					)}

					<CuriusPeople knownIds={knownIds} profileUrl={profileUrl} />

					{me && <InviteLink url={profileUrl} />}
				</div>
			)}
		</Page>
	);
}

/** Leads the page while there is one. The first is the one to answer. */
function IncomingRequests({ requests }: { requests: Requests }) {
	const [first, ...others] = requests;
	if (!first?.requester) return null;
	const { requester } = first;

	return (
		<section aria-label="Waiting for your reply" className="mt-5">
			<div className="flex flex-wrap items-center gap-x-5 gap-y-4 border-b border-rule pt-1 pb-5">
				<Avatar
					image={requester.image}
					name={requester.name}
					personId={requester._id}
					size="md"
				/>
				<div className="min-w-0 flex-1 basis-52">
					<h2 className="font-display text-xl leading-[1.3] font-medium wrap-anywhere">
						{requester.username ? (
							<Link
								className="underline-offset-4 hover:underline"
								params={{ username: requester.username }}
								to="/u/$username"
							>
								{requester.name}
							</Link>
						) : (
							requester.name
						)}{" "}
						wants to be friends
					</h2>
					<p className="mt-0.5 text-body text-soft">
						{first.mutualFriends.length > 0 &&
							`Friends with ${listNames(first.mutualFriends)}. `}
						You'll see each other's highlights on the pages you both read.
					</p>
				</div>
				<RelationshipActions
					friendshipId={first._id}
					isMain
					name={requester.name}
					relationship="incoming"
					userId={requester._id}
				/>
			</div>
			{others.length > 0 && (
				<ul>
					{others.map(
						({ _id, requester: person }) =>
							person && (
								<PersonRow key={_id} person={person}>
									<RelationshipActions
										friendshipId={_id}
										name={person.name}
										relationship="incoming"
										userId={person._id}
									/>
								</PersonRow>
							)
					)}
				</ul>
			)}
		</section>
	);
}

function Friends({ friends }: { friends: Friend[] | undefined }) {
	return (
		<section aria-labelledby="friends-heading">
			<h2 className="g-label mb-1" id="friends-heading">
				Friends
			</h2>
			{friends === undefined && <LoadingRows withFaces />}
			{friends?.length === 0 && (
				<p className="mt-2 max-w-[52ch] text-body text-soft">
					No friends yet. Find someone above, or send them your profile link
					below.
				</p>
			)}
			{friends && friends.length > 0 && (
				<ul>
					{friends.map((friend) => (
						<PersonRow
							aside={<LastRead lastRead={friend.lastRead} />}
							key={friend._id}
							person={friend}
						>
							<RelationshipActions
								friendshipId={null}
								isCompact
								name={friend.name}
								relationship="friends"
								userId={friend._id}
							/>
						</PersonRow>
					))}
				</ul>
			)}
		</section>
	);
}

function LastRead({ lastRead }: { lastRead: Friend["lastRead"] }) {
	if (!lastRead) return "Nothing shared with you yet";
	return (
		<>
			<a
				className="block truncate text-body text-ink underline-offset-[3px] hover:underline"
				href={safeHref(lastRead.url)}
				rel="noopener noreferrer"
				target="_blank"
			>
				{lastRead.title}
			</a>
			<time dateTime={new Date(lastRead.savedAt).toISOString()}>
				{formatRelativeTime(lastRead.savedAt)}
			</time>
		</>
	);
}

function PeopleResults({ query }: { query: string }) {
	const people = useQuery(
		api.users.searchPeople,
		query.length >= MIN_QUERY_LENGTH ? { q: query } : "skip"
	);

	return (
		<div aria-live="polite" className="mt-6">
			{people === undefined && <LoadingRows rows={3} withFaces />}
			{people?.length === 0 && (
				<p className="max-w-[52ch] text-body text-soft">
					We couldn't find “{query}”. For an email address, enter all of it.
					Private profiles don't show up here.
				</p>
			)}
			{people && people.length > 0 && (
				<ul>
					{people.map((person) => (
						<PersonRow key={person._id} person={person}>
							<RelationshipActions
								friendshipId={person.friendshipId}
								name={person.name}
								relationship={person.relationship}
								userId={person._id}
							/>
						</PersonRow>
					))}
				</ul>
			)}
		</div>
	);
}

function PeopleSection({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	return (
		<section>
			<h2 className="g-label mb-1">{title}</h2>
			<ul>{children}</ul>
		</section>
	);
}

function InviteLink({ url }: { url?: string }) {
	async function copy(link: string) {
		try {
			await navigator.clipboard.writeText(link);
			toast.success("Link copied");
		} catch {
			toast.error("Couldn't copy the link. Select it and copy it instead.");
		}
	}

	return (
		<section aria-labelledby="invite-heading">
			<h2 className="g-label" id="invite-heading">
				Invite someone
			</h2>
			<p className="mt-1 text-body text-soft">
				Send them your profile. They can add you from there.
			</p>
			{url ? (
				<div className="mt-3 flex max-w-md gap-2">
					<Input
						aria-label="Your profile link"
						onFocus={(event) => event.target.select()}
						readOnly
						value={url}
					/>
					<Button onClick={() => copy(url)} size="lg" variant="outline">
						Copy link
					</Button>
				</div>
			) : (
				<Link className={`mt-2 inline-block ${TEXT_LINK}`} to="/u/setup">
					Choose a username first
				</Link>
			)}
		</section>
	);
}
