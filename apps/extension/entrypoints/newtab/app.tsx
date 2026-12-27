/** @jsxImportSource react */
import type { HomeHost } from "@gloss/dashboard";

import { Home, readSnapshot } from "@gloss/dashboard";
import { useConvexAuth } from "convex/react";
import { useState } from "react";

import { Logo } from "../../components/logo";
import { useSession } from "./session";

const WEB_URL = import.meta.env.VITE_WEB_URL || "http://localhost:3001";
const HOST: HomeHost = { webUrl: WEB_URL, pageTarget: "_self" };

function Header({ signedIn }: { signedIn: boolean }) {
	return (
		<header className="mx-auto flex h-14 w-full max-w-4xl items-center justify-between px-4 sm:px-6">
			<a href={WEB_URL}>
				<Logo className="-ml-1.5 h-6 w-auto" />
			</a>
			{signedIn && (
				<nav className="flex gap-6 text-sm text-muted-foreground">
					<a className="hover:text-foreground" href={`${WEB_URL}/library`}>
						Library
					</a>
					<a className="hover:text-foreground" href={`${WEB_URL}/friends`}>
						Friends
					</a>
				</nav>
			)}
		</header>
	);
}

function SignedOut() {
	return (
		<div className="mx-auto w-full max-w-4xl px-4 pt-[18vh] sm:px-6">
			<h1 className="text-2xl font-medium tracking-tight text-balance">
				Read closely, together.
			</h1>
			<p className="mt-3 max-w-[46ch] text-body text-pretty text-muted-foreground">
				Sign in to see what your friends are marking up, what you meant to read,
				and everything you've highlighted.
			</p>
			<a
				className="mt-7 inline-flex h-10 items-center rounded-lg bg-foreground px-4 text-sm font-medium text-background transition-opacity hover:opacity-90"
				href={`${WEB_URL}/login`}
			>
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

	return (
		<div className="min-h-screen bg-background">
			<Header signedIn={Boolean(userId ?? snapshot)} />
			<main>
				{signedOut ? (
					<SignedOut />
				) : (
					(snapshot || session.status !== "checking") && (
						<Home
							host={HOST}
							live={session.status === "signed-in" && isAuthenticated}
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
