import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { CuriusPeople } from "@/components/profile/curius-people";
import { PersonRow } from "@/components/profile/person-row";
import { RelationshipActions } from "@/components/profile/relationship-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/friends")({
	component: FriendsPage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Friends · Gloss" }] }),
});

const MIN_QUERY_LENGTH = 2;

function FriendsPage() {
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
		<div className="mx-auto w-full max-w-page px-4 py-8 sm:px-6">
			<h1 className="text-xl font-medium text-foreground">Friends</h1>
			<p className="mt-1 text-sm text-muted-foreground">
				Friends see each other's highlights on the pages they both read.
			</p>

			<search className="relative mt-6 block">
				<Search
					aria-hidden="true"
					className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
				/>
				<Input
					aria-label="Find people"
					autoComplete="off"
					className="h-11 bg-muted/30 pl-10"
					onChange={(event) => setInput(event.target.value)}
					placeholder="Find people by name, username or email"
					type="search"
					value={input}
				/>
			</search>

			{searching ? (
				<PeopleResults query={query} />
			) : (
				<div className="mt-10 space-y-10">
					{incoming && incoming.length > 0 && (
						<PeopleSection title="Waiting for your reply">
							{incoming.map(
								({ _id, requester }) =>
									requester && (
										<PersonRow key={_id} person={requester}>
											<RelationshipActions
												friendshipId={_id}
												name={requester.name}
												relationship="incoming"
												userId={requester._id}
											/>
										</PersonRow>
									)
							)}
						</PeopleSection>
					)}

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

					{friends && friends.length > 0 && (
						<PeopleSection title="Your friends">
							{friends.map((friend) => (
								<PersonRow key={friend._id} person={friend}>
									<RelationshipActions
										friendshipId={null}
										name={friend.name}
										relationship="friends"
										userId={friend._id}
									/>
								</PersonRow>
							))}
						</PeopleSection>
					)}

					<CuriusPeople knownIds={knownIds} profileUrl={profileUrl} />

					{me && (
						<InviteLink
							isFirstFriend={friends?.length === 0}
							url={profileUrl}
						/>
					)}
				</div>
			)}
		</div>
	);
}

function PeopleResults({ query }: { query: string }) {
	const people = useQuery(
		api.users.searchPeople,
		query.length >= MIN_QUERY_LENGTH ? { q: query } : "skip"
	);

	return (
		<div aria-live="polite" className="mt-6">
			{people === undefined && (
				<p className="text-sm text-muted-foreground">Searching…</p>
			)}
			{people?.length === 0 && (
				<p className="text-sm text-muted-foreground">
					We couldn't find “{query}”. For an email address, enter all of it.
					Private profiles don't show up here.
				</p>
			)}
			{people && people.length > 0 && (
				<ul className="divide-y divide-border/60">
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
			<h2 className="mb-2 text-sm text-muted-foreground">{title}</h2>
			<ul className="divide-y divide-border/60">{children}</ul>
		</section>
	);
}

function InviteLink({
	isFirstFriend,
	url,
}: {
	isFirstFriend: boolean;
	url?: string;
}) {
	async function copy(link: string) {
		try {
			await navigator.clipboard.writeText(link);
			toast.success("Link copied");
		} catch {
			toast.error("Couldn't copy the link. Select it and copy it instead.");
		}
	}

	return (
		<section className="rounded-xl border border-border p-5">
			<h2 className="text-sm font-medium text-foreground">
				{isFirstFriend ? "Invite your first friend" : "Invite someone"}
			</h2>
			<p className="mt-1 text-sm text-muted-foreground">
				Send them your profile. They can add you from there.
			</p>
			{url ? (
				<div className="mt-4 flex gap-2">
					<Input
						aria-label="Your profile link"
						onFocus={(event) => event.target.select()}
						readOnly
						value={url}
					/>
					<Button onClick={() => copy(url)} variant="outline">
						Copy link
					</Button>
				</div>
			) : (
				<Link
					className="mt-3 inline-block text-sm text-foreground underline underline-offset-4"
					to="/u/setup"
				>
					Choose a username first
				</Link>
			)}
		</section>
	);
}
