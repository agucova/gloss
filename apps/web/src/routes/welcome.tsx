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
import { pingExtension } from "@/lib/extension-bridge";
import {
	markWelcomeDone,
	saysNoCurius,
	setNoCurius,
	setSettingUp,
} from "@/lib/onboarding";
import { requireSession } from "@/lib/require-session";
import { detectStore, STORES } from "@/lib/stores";

export const Route = createFileRoute("/welcome")({
	component: WelcomePage,
	beforeLoad: requireSession,
	head: () => ({ meta: [{ title: "Welcome · Gloss" }] }),
});

const EXTENSION_POLL_MS = 3000;
const STEPS = ["extension", "curius", "highlight", "friends"] as const;
const PRACTICE_URL = "https://en.wikipedia.org/wiki/Marginalia";

function WelcomePage() {
	const navigate = useNavigate();
	const { isAuthenticated } = useConvexAuth();
	const profile = useQuery(api.users.getMe, isAuthenticated ? {} : "skip");
	const curius = useQuery(
		api.curius.getConnectionStatus,
		isAuthenticated ? {} : "skip"
	);
	const hasExtension = useExtensionPresence();
	// Imports keep their own dates, so one just made is among the newest.
	const latest = useQuery(
		api.highlights.listMine,
		isAuthenticated ? { paginationOpts: { numItems: 5, cursor: null } } : "skip"
	)?.page;
	const [noCurius, setNoCuriusState] = useState(saysNoCurius);

	useEffect(() => setSettingUp(true), []);

	if (!profile || curius === undefined || latest === undefined) {
		return (
			<Page>
				<OfflineNotice />
				<LoadingRows rows={3} />
			</Page>
		);
	}
	if (!profile.username) return <Navigate replace to="/u/setup" />;

	const isDone = {
		extension: hasExtension === true,
		curius: curius?.connected === true || noCurius,
		highlight: latest?.some(({ importSource }) => !importSource) === true,
		friends: profile.friendCount > 0,
	};
	const allDone = Object.values(isDone).every(Boolean);
	// The first one left gets the filled button.
	const current = STEPS.find((step) => !isDone[step]);
	const variant = (step: (typeof STEPS)[number]) =>
		step === current ? "default" : "outline";

	function skipCurius(value: boolean) {
		setNoCurius(value);
		setNoCuriusState(value);
	}

	function finish() {
		markWelcomeDone();
		// Otherwise the homepage offers the way back here.
		if (allDone) setSettingUp(false);
		void navigate({ to: "/" });
	}

	return (
		<Page className="max-w-[640px]">
			<h1 className={TITLE}>Read something, and write in the margin</h1>
			<p className={`mt-3 ${LEAD}`}>
				Welcome, {profile.name || profile.username}. Four short steps, and this
				page keeps your place.
			</p>

			<ol className="mt-8 border-t border-rule">
				<Step
					isDone={isDone.extension}
					title={isDone.extension ? "Extension added" : "Add the extension"}
				>
					{isDone.extension ? (
						"Gloss is in your browser."
					) : (
						<InstallStep
							isChecking={hasExtension === null}
							variant={variant("extension")}
						/>
					)}
				</Step>

				<Step
					isDone={isDone.curius}
					title={
						curius?.connected
							? "Curius connected"
							: noCurius
								? "No Curius library"
								: "Bring your Curius library"
					}
				>
					{curius?.connected ? (
						<>
							Your library and the people you follow come along.{" "}
							<Link className={TEXT_LINK} hash="curius" to="/settings">
								See how it's going
							</Link>
						</>
					) : noCurius ? (
						<button
							className="g-text-button"
							onClick={() => skipCurius(false)}
							type="button"
						>
							I do use Curius
						</button>
					) : (
						<>
							Your pages, highlights and tags come to Gloss, and you keep seeing
							what people you follow there highlight.
							{hasExtension === false && " You need the extension first."}
							<div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
								{hasExtension && (
									<Link
										className={buttonVariants({ variant: variant("curius") })}
										to="/connect/curius"
									>
										Connect Curius
									</Link>
								)}
								<button
									className="g-text-button"
									onClick={() => skipCurius(true)}
									type="button"
								>
									I don't use Curius
								</button>
							</div>
						</>
					)}
				</Step>

				<Step
					isDone={isDone.highlight}
					title={
						isDone.highlight
							? "First sentence highlighted"
							: "Highlight a sentence"
					}
				>
					{isDone.highlight ? (
						<>
							It's in{" "}
							<Link className={TEXT_LINK} to="/library">
								your library
							</Link>
							, and on the page when you go back.
						</>
					) : (
						<>
							Open something to read, select a sentence and press Highlight.
							{hasExtension && (
								<div className="mt-3">
									<a
										className={buttonVariants({
											variant: variant("highlight"),
										})}
										href={PRACTICE_URL}
										rel="noopener"
										target="_blank"
									>
										Try it on an article about margins
									</a>
								</div>
							)}
						</>
					)}
				</Step>

				<Step
					isDone={isDone.friends}
					title={isDone.friends ? "You've added a friend" : "Find friends"}
				>
					Friends see each other's highlights on pages they both read.
					{curius?.connected && (
						<>
							{" "}
							<Link className={TEXT_LINK} hash="curius" to="/friends">
								See who you follow on Curius
							</Link>
						</>
					)}
					<FriendSearch />
				</Step>
			</ol>

			<Button
				className="mt-8"
				onClick={finish}
				size="lg"
				variant={allDone ? "default" : "outline"}
			>
				{allDone ? "Go to your homepage" : "Finish later"}
			</Button>
		</Page>
	);
}

/** Opens the store in its own tab, so that this page stays where it is. */
function InstallStep({
	isChecking,
	variant,
}: {
	isChecking: boolean;
	variant: "default" | "outline";
}) {
	const [detected] = useState(() => detectStore(navigator.userAgent));
	if (isChecking) return "Looking for it…";
	if (!detected) {
		return "Gloss works in Firefox and Chrome on a computer. Open gloss.space there, and carry on from here.";
	}
	const { name, url } = STORES[detected];
	return (
		<>
			{url
				? "It's what lets you highlight on the pages you read. Once it's added, you'll come back here."
				: `Gloss is coming to the ${name}. Until then, you can load it yourself.`}
			<div className="mt-3">
				<a
					className={buttonVariants({ variant })}
					href={url ?? "/install"}
					rel="noopener"
					target="_blank"
				>
					{url ? `Get it from ${name}` : "See how"}
				</a>
			</div>
		</>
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
