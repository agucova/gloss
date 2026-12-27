/** @jsxImportSource react */
import type { HomeHost, Person } from "@gloss/dashboard";

import { Face, Home, readSnapshot, SearchField } from "@gloss/dashboard";
import { useConvexAuth, useQuery } from "convex/react";
import { useState } from "react";

import { api } from "../../../../convex/_generated/api";
import { Logo } from "../../components/logo";
import { useSession } from "./session";
import { SettingsSync } from "./settings-sync";

const WEB_URL = import.meta.env.VITE_WEB_URL || "http://localhost:3001";
const HOST: HomeHost = { webUrl: WEB_URL, pageTarget: "_self" };

const NAV = [
	{ label: "Home", href: WEB_URL, isCurrent: true },
	{ label: "Library", href: `${WEB_URL}/library`, isCurrent: false },
	{ label: "People", href: `${WEB_URL}/friends`, isCurrent: false },
];

/** Looks like the web app's, which is where its links lead. */
function Header({ me }: { me: Person | undefined }) {
	return (
		<header className="mx-auto flex w-full max-w-[70rem] flex-wrap items-center gap-x-4 gap-y-1 px-5 pt-3 md:gap-x-6 md:px-7 md:pt-5">
			<a aria-label="Gloss" className="-ml-1.5 shrink-0" href={WEB_URL}>
				<Logo className="h-7 w-auto" />
			</a>
			{me && (
				<>
					<nav aria-label="Main" className="flex flex-1 gap-3.5 md:gap-5">
						{NAV.map(({ label, href, isCurrent }) => (
							<a
								aria-current={isCurrent ? "page" : undefined}
								className="flex min-h-11 items-center text-body text-soft hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink"
								href={href}
								key={label}
							>
								{label}
							</a>
						))}
					</nav>
					<div className="order-last w-full md:order-none md:w-[290px]">
						<SearchField />
					</div>
					<a
						aria-label="Your profile"
						className="rounded-full p-0.5"
						href={me.username ? `${WEB_URL}/u/${me.username}` : WEB_URL}
					>
						<Face color="you" person={me} size={32} />
					</a>
				</>
			)}
		</header>
	);
}

function SignedOut() {
	return (
		<div className="mx-auto w-full max-w-[70rem] px-5 pt-[16vh] md:px-7">
			<h1 className="max-w-[22em] text-[29px]/[1.14] text-balance min-[761px]:text-[36px]/[1.12]">
				Read closely, together
			</h1>
			<p className="mt-3 max-w-[56ch] text-pretty text-soft">
				Sign in to see what your friends are marking, what you meant to read,
				and everything you’ve highlighted.
			</p>
			<a className="g-button g-button-main mt-6" href={`${WEB_URL}/login`}>
				Sign in
			</a>
		</div>
	);
}

export default function App() {
	const [cached] = useState(readSnapshot);
	const session = useSession();
	const { isAuthenticated } = useConvexAuth();

	const signedOut = session.status === "signed-out";
	const userId = "userId" in session ? session.userId : undefined;
	// Another account may have signed in since the snapshot was taken.
	const snapshot =
		signedOut || (userId && cached?.userId !== userId) ? null : cached;

	const live = session.status === "signed-in" && isAuthenticated;
	const me = useQuery(api.users.getMe, live ? {} : "skip") ?? snapshot?.me;

	return (
		<div className="min-h-screen">
			{live && <SettingsSync />}
			<Header me={signedOut ? undefined : me} />
			<main>
				{signedOut ? (
					<SignedOut />
				) : (
					(snapshot || session.status !== "checking") && (
						<Home
							host={HOST}
							live={live}
							offline={session.status === "unreachable"}
							persist
							snapshot={snapshot}
							userId={userId}
						/>
					)
				)}
			</main>
		</div>
	);
}
