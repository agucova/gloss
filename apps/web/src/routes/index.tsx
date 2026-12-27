import type { HomeHost } from "@gloss/dashboard";

import { api } from "@convex/_generated/api";
import { createFileRoute } from "@tanstack/react-router";
import { Authenticated, Unauthenticated, useQuery } from "convex/react";
import { lazy, Suspense } from "react";

import { Landing } from "@/components/landing/landing";

const Home = lazy(() =>
	import("@gloss/dashboard").then((m) => ({ default: m.Home }))
);

const HOST: HomeHost = { webUrl: "", pageTarget: "_blank" };

export const Route = createFileRoute("/")({
	component: RouteComponent,
});

function SignedInHome() {
	const me = useQuery(api.users.getMe);
	return <Home host={HOST} userId={me?._id} />;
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
