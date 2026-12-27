import type { Id } from "@convex/_generated/dataModel";
import type { FunctionReturnType } from "convex/server";

import { api } from "@convex/_generated/api";
import { CatchBoundary } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PersonRow } from "@/components/profile/person-row";
import { RelationshipActions } from "@/components/profile/relationship-actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";

type CuriusPerson = NonNullable<
	FunctionReturnType<typeof api.curius.following>
>["people"][number];

const COLLAPSED_COUNT = 8;

interface CuriusPeopleProps {
	profileUrl?: string;
	/** Friends and open requests, which this page already lists elsewhere. */
	knownIds: ReadonlySet<Id<"users">>;
}

/** The rest of the friends page works without Curius, so it only disappears. */
export function CuriusPeople(props: CuriusPeopleProps) {
	return (
		<CatchBoundary errorComponent={() => null} getResetKey={() => "curius"}>
			<CuriusPeopleSection {...props} />
		</CatchBoundary>
	);
}

/**
 * People the user follows on Curius. `glossUser` is set only for someone who
 * proved the Curius account is theirs by signing in to it. Everyone else has
 * to be looked for and recognised, because anyone can claim a name.
 */
function CuriusPeopleSection({ profileUrl, knownIds }: CuriusPeopleProps) {
	const connected = useQuery(api.curius.getConnectionStatus)?.connected;
	const args = connected ? {} : "skip";
	const people = useQuery(api.curius.following, args)?.people;
	const links = useQuery(api.curius.personLinks, args);
	const refreshFriends = useMutation(api.curius.refreshFriends);
	const [expanded, setExpanded] = useState(false);
	const [finding, setFinding] = useState<CuriusPerson>();
	const sectionRef = useRef<HTMLElement>(null);

	const linked = new Set(links?.map((link) => link.curiusPersonId));
	const remaining = (people ?? [])
		.filter(({ id, glossUser }) =>
			glossUser ? !knownIds.has(glossUser._id) : !linked.has(id)
		)
		.toSorted((a, b) => Number(!a.glossUser) - Number(!b.glossUser));
	const isShown = links !== undefined && remaining.length > 0;

	useEffect(() => {
		if (!connected) return;
		// The list we already have still shows, so a failure needs no message.
		refreshFriends({}).catch((error: unknown) => {
			console.warn("Couldn't refresh people from Curius", error);
		});
	}, [connected, refreshFriends]);

	// "Invite to Gloss" in the reader opens `/friends#curius`.
	useEffect(() => {
		if (isShown && window.location.hash === "#curius") {
			sectionRef.current?.scrollIntoView();
		}
	}, [isShown]);

	if (!isShown) return null;

	const shown = expanded ? remaining : remaining.slice(0, COLLAPSED_COUNT);

	async function invite(url: string) {
		try {
			await navigator.clipboard.writeText(
				`I've moved my reading to Gloss. It brings your Curius library along: ${url}`
			);
			toast.success("Invitation copied. Paste it wherever you two talk.");
		} catch {
			toast.error("Couldn't copy the invitation.");
		}
	}

	return (
		<section
			aria-labelledby="curius-people-heading"
			className="scroll-mt-8"
			id="curius"
			ref={sectionRef}
		>
			<h2
				className="mb-2 text-sm text-muted-foreground"
				id="curius-people-heading"
			>
				People you follow on Curius
			</h2>
			<ul className="divide-y divide-border/60">
				{shown.map((person) =>
					person.glossUser ? (
						<PersonRow
							detail={
								person.glossUser.username
									? `@${person.glossUser.username} on Gloss`
									: "On Gloss"
							}
							key={person.id}
							person={person.glossUser}
						>
							<RelationshipActions
								friendshipId={null}
								name={person.glossUser.name}
								relationship="none"
								userId={person.glossUser._id}
							/>
						</PersonRow>
					) : (
						<PersonRow
							detail={`@${person.handle} on Curius`}
							key={person.id}
							person={{ name: person.name }}
						>
							<div className="flex gap-1">
								<Button
									aria-label={`Find on Gloss: ${person.name}`}
									onClick={() => setFinding(person)}
									size="sm"
									variant="outline"
								>
									Find on Gloss
								</Button>
								{profileUrl && (
									<Button
										aria-label={`Invite: ${person.name}`}
										onClick={() => invite(profileUrl)}
										size="sm"
										variant="ghost"
									>
										Invite
									</Button>
								)}
							</div>
						</PersonRow>
					)
				)}
			</ul>
			{remaining.length > shown.length && (
				<Button
					className="mt-2"
					onClick={() => setExpanded(true)}
					size="sm"
					variant="ghost"
				>
					Show all {remaining.length}
				</Button>
			)}
			<Dialog
				onOpenChange={(open) => !open && setFinding(undefined)}
				open={finding !== undefined}
				title="Is one of these them?"
			>
				{finding && (
					<Matches onDone={() => setFinding(undefined)} person={finding} />
				)}
			</Dialog>
		</section>
	);
}

function Matches({
	person,
	onDone,
}: {
	person: CuriusPerson;
	onDone: () => void;
}) {
	const matches = useQuery(api.users.searchPeople, { q: person.name });
	const linkPerson = useMutation(api.curius.linkPerson);

	async function link(userId: Id<"users">) {
		try {
			await linkPerson({ curiusPersonId: person.id, userId });
			onDone();
		} catch {
			toast.error("Couldn't remember that. Please try again.");
		}
	}

	if (!matches) {
		return <p className="text-sm text-muted-foreground">Searching…</p>;
	}
	if (matches.length === 0) {
		return (
			<p className="text-sm leading-relaxed text-muted-foreground">
				We couldn't find {person.name} by name. They may use another one here,
				or keep their profile private. You can send them an invitation instead.
			</p>
		);
	}
	return (
		<ul className="divide-y divide-border/60">
			{matches.map((match) => (
				<PersonRow key={match._id} person={match}>
					{match.relationship === "none" ||
					match.relationship === "incoming" ? (
						<RelationshipActions
							friendshipId={match.friendshipId}
							name={match.name}
							onConnected={() => void link(match._id)}
							relationship={match.relationship}
							userId={match._id}
						/>
					) : (
						<Button
							aria-label={`This is them: ${match.name}`}
							onClick={() => link(match._id)}
							size="sm"
							variant="outline"
						>
							This is them
						</Button>
					)}
				</PersonRow>
			))}
		</ul>
	);
}
