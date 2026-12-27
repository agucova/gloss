import type { ReactNode } from "react";

import { api } from "@convex/_generated/api";
import { cn } from "@gloss/dashboard";
import {
	createFileRoute,
	Link,
	Navigate,
	useNavigate,
} from "@tanstack/react-router";
import { useConvexAuth, useQuery } from "convex/react";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";

import {
	LEAD,
	LoadingRows,
	OfflineNotice,
	Page,
	TEXT_LINK,
	TITLE,
} from "@/components/page";
import { PersonRow } from "@/components/profile/person-row";
import { RelationshipActions } from "@/components/profile/relationship-actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hasSeenCurius, pingExtension } from "@/lib/extension-bridge";
import { markWelcomeDone } from "@/lib/onboarding";
import { requireSession } from "@/lib/require-session";

export const Route = createFileRoute("/welcome")({
	component: WelcomePage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Welcome · Gloss" }] }),
});

const EXTENSION_POLL_MS = 3000;

function WelcomePage() {
	const navigate = useNavigate();
	const { isAuthenticated } = useConvexAuth();
	const profile = useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
	const curius = useQuery(
		api.curius.getConnectionStatus,
		isAuthenticated ? {} : "skip"
	);
	const hasExtension = useExtensionPresence();
	const [hasCurius, setHasCurius] = useState(false);

	useEffect(() => {
		if (!hasExtension) return;
		let cancelled = false;
		void (async () => {
			const seen = await hasSeenCurius();
			if (!cancelled) setHasCurius(seen);
		})();
		return () => {
			cancelled = true;
		};
	}, [hasExtension]);

	if (!profile) {
		return (
			<Page>
				<OfflineNotice />
				<LoadingRows rows={3} />
			</Page>
		);
	}
	if (!profile.username) return <Navigate replace to="/u/setup" />;

	function finish() {
		markWelcomeDone();
		void navigate({ to: "/" });
	}

	return (
		<Page className="max-w-[640px]">
			<h1 className={TITLE}>Read something, and write in the margin</h1>
			<p className={`mt-3 ${LEAD}`}>
				Welcome, {profile.name || profile.username}. Set these up in any order,
				or come back to them later.
			</p>

			<ol className="mt-8 border-t border-rule">
				<Step
					isDone={hasExtension === true}
					title={hasExtension ? "Extension installed" : "Install the extension"}
				>
					{hasExtension
						? "Select a sentence on any page to highlight it."
						: "It's what lets you highlight on the pages you read."}
					{hasExtension === false && (
						<div className="mt-3">
							<Link
								className={buttonVariants({ variant: "outline" })}
								to="/install"
							>
								Get the extension
							</Link>
						</div>
					)}
				</Step>

				<Step
					isDone={profile.friendCount > 0}
					title={
						profile.friendCount > 0 ? "You've added a friend" : "Find friends"
					}
				>
					Friends see each other's highlights on pages they both read.
					<FriendSearch />
				</Step>

				{(curius?.connected || hasCurius) && (
					<Step
						isDone={curius?.connected === true}
						title={
							curius?.connected
								? "Curius connected"
								: "Bring your Curius library"
						}
					>
						{curius?.connected ? (
							"Your pages and highlights are coming over. You can follow along in settings."
						) : (
							<>
								Your pages and highlights come to Gloss, and your friends'
								highlights show up as you read.
								<div className="mt-3">
									<Link
										className={buttonVariants({ variant: "outline" })}
										to="/connect/curius"
									>
										Connect Curius
									</Link>
								</div>
							</>
						)}
					</Step>
				)}
			</ol>

			<Button className="mt-8" onClick={finish} size="lg">
				Go to your homepage
			</Button>

			{curius && !curius.connected && !hasCurius && (
				<p className="mt-7 text-body text-soft">
					Have a Curius library?{" "}
					<Link className={TEXT_LINK} to="/connect/curius">
						Connect it any time
					</Link>
					.
				</p>
			)}
		</Page>
	);
}

/** Null until known. Keeps checking, so installing in another tab registers. */
function useExtensionPresence(): boolean | null {
	const [isPresent, setIsPresent] = useState<boolean | null>(null);

	useEffect(() => {
		if (isPresent) return;
		let cancelled = false;
		const check = async () => {
			const present = await pingExtension(EXTENSION_POLL_MS - 500);
			if (!cancelled) setIsPresent(present);
		};
		void check();
		const timer = setInterval(() => void check(), EXTENSION_POLL_MS);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	}, [isPresent]);

	return isPresent;
}

function Step({
	title,
	isDone,
	children,
}: {
	title: string;
	isDone: boolean;
	children: ReactNode;
}) {
	return (
		<li className="flex gap-4 border-b border-rule py-5">
			<span
				aria-hidden="true"
				className={cn(
					"mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border",
					isDone ? "border-press bg-press text-on-press" : "border-field"
				)}
			>
				{isDone && <Check className="size-3" />}
			</span>
			<div className="min-w-0 flex-1">
				<h2 className="font-display text-[1.125rem] leading-[1.3] font-medium">
					{title}
					{isDone && <span className="sr-only"> (done)</span>}
				</h2>
				<div className="mt-1 text-body text-soft">{children}</div>
			</div>
		</li>
	);
}

function FriendSearch() {
	const [input, setInput] = useState("");
	const [query, setQuery] = useState("");

	useEffect(() => {
		const timer = setTimeout(() => setQuery(input.trim()), 250);
		return () => clearTimeout(timer);
	}, [input]);

	const people = useQuery(
		api.users.searchPeople,
		query.length >= 2 ? { q: query } : "skip"
	);
	const others = people?.filter((person) => person.relationship !== "self");

	return (
		<div className="mt-3">
			<Input
				aria-label="Find people"
				autoComplete="off"
				onChange={(event) => setInput(event.target.value)}
				placeholder="Name, username or email"
				type="search"
				value={input}
			/>
			<div aria-live="polite">
				{others && others.length > 0 && (
					<ul className="mt-1 text-ink">
						{others.slice(0, 5).map((person) => (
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
				{others?.length === 0 && (
					<p className="mt-2">
						We couldn't find anyone by that name. You can invite them from the{" "}
						<Link className={TEXT_LINK} to="/friends">
							People page
						</Link>
						.
					</p>
				)}
			</div>
		</div>
	);
}
