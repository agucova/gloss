import {
	createRootRouteWithContext,
	HeadContent,
	Outlet,
	useLocation,
} from "@tanstack/react-router";
import { Authenticated, Unauthenticated } from "convex/react";
import { lazy, Suspense } from "react";

import { ExtensionSettingsSync } from "@/components/extension-settings-sync";
import { PublicHeader } from "@/components/public-header";
import { ThemeSync } from "@/components/theme-provider";
import { Toaster } from "@/components/ui/sonner";

import "../index.css";

// Its menus carry the popup library, which signed-out visitors never need.
const Header = lazy(() => import("@/components/header"));

// Never in production, nor over what tests and screenshots look at.
const TanStackRouterDevtools =
	import.meta.env.PROD || navigator.webdriver
		? () => null
		: lazy(() =>
				import("@tanstack/react-router-devtools").then((m) => ({
					default: m.TanStackRouterDevtools,
				}))
			);

export const Route = createRootRouteWithContext()({
	component: RootComponent,
	head: () => ({
		meta: [
			{
				title: "Gloss",
			},
			{
				name: "description",
				content: "Highlight text on any webpage and share with friends",
			},
		],
	}),
});

function RootComponent() {
	const isProfile = useLocation({
		select: ({ pathname }) =>
			pathname.startsWith("/u/") && pathname !== "/u/setup",
	});

	return (
		<>
			<HeadContent />
			<a
				className="sr-only z-50 rounded-md bg-background px-3 py-2 text-sm text-foreground ring-2 ring-ring focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
				href="#content"
			>
				Skip to content
			</a>
			<div className="flex min-h-svh flex-col">
				<Authenticated>
					<ThemeSync />
					<ExtensionSettingsSync />
					<Suspense fallback={<div className="h-14 md:h-16" />}>
						<Header />
					</Suspense>
				</Authenticated>
				{isProfile && (
					<Unauthenticated>
						<PublicHeader />
					</Unauthenticated>
				)}
				<div className="min-w-0 flex-1 outline-none" id="content" tabIndex={-1}>
					<Outlet />
				</div>
			</div>
			<Toaster />
			<Suspense fallback={null}>
				<TanStackRouterDevtools position="bottom-right" />
			</Suspense>
		</>
	);
}
