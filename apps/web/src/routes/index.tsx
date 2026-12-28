import type { HomeHost } from "@gloss/dashboard";

import { api } from "@convex/_generated/api";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import { lazy, Suspense, useState } from "react";

import { Landing } from "@/components/landing/landing";
import { isSettingUp, setSettingUp } from "@/lib/onboarding";

const Home = lazy(() =>
	import("@gloss/dashboard").then((m) => ({ default: m.Home }))
);

const HOST: HomeHost = { webUrl: "", pageTarget: "_blank" };

export const Route = createFileRoute("/")({
	component: RouteComponent,
});

function SignedInHome() {
	const me = useQuery(api.users.getMe);
	return (
		<>
			<UnfinishedSetup />
			<Home host={HOST} userId={me?._id} />
		</>
	);
}

/** The way back for someone who left the welcome page early. */
function UnfinishedSetup() {
	const [isShown, setIsShown] = useState(isSettingUp);
	if (!isShown) return null;
	return (
		<div className="mx-auto w-full max-w-[70rem] px-5 pt-5 md:px-7">
			<div className="g-notice flex flex-wrap items-center gap-x-5 gap-y-1">
				<p className="flex-1">You haven't finished setting up Gloss.</p>
				<Link className="g-text-button" to="/welcome">
					Continue
				</Link>
				<button
					className="g-text-button"
					onClick={() => {
						setSettingUp(false);
						setIsShown(false);
					}}
					type="button"
				>
					Dismiss
				</button>
			</div>
		</div>
	);
}

function RouteComponent() {
	return (
		<>
			<Authenticated>
				<Suspense fallback={null}>
					<SignedInHome />
				</Suspense>
			</Authenticated>
			<Unauthenticated>
				<Landing />
			</Unauthenticated>
		</>
	);
}
