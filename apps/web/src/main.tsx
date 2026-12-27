// Must come first: it reads the URL before anything rewrites it.
import "./lib/sign-in-return";
import { ConvexBetterAuthProvider } from "@convex-dev/better-auth/react";
import { createRouter, RouterProvider } from "@tanstack/react-router";
import ReactDOM from "react-dom/client";

import Loader from "./components/loader";
import { NotFound, RouteError } from "./components/route-states";
import { authClient } from "./lib/auth-client";
import { routeTree } from "./routeTree.gen";
import { convex } from "./utils/api";

/** Set once per tab so a chunk that is really missing cannot loop reloads. */
const RELOADED_KEY = "gloss.reloaded-for-update";

// A deploy replaces the hashed chunks, so a tab opened before it can ask for a
// file that no longer exists. Reloading picks up the new version.
window.addEventListener("vite:preloadError", (event) => {
	if (sessionStorage.getItem(RELOADED_KEY)) return;
	event.preventDefault();
	sessionStorage.setItem(RELOADED_KEY, "1");
	window.location.reload();
});

const router = createRouter({
	routeTree,
	defaultPreload: "intent",
	defaultPendingComponent: () => <Loader />,
	defaultNotFoundComponent: NotFound,
	defaultErrorComponent: RouteError,
	scrollRestoration: true,
	context: {},
});

declare module "@tanstack/react-router" {
	interface Register {
		router: typeof router;
	}
}

const rootElement = document.getElementById("app");

if (!rootElement) {
	throw new Error("Root element not found");
}

ReactDOM.createRoot(rootElement).render(
	<ConvexBetterAuthProvider authClient={authClient} client={convex}>
		<RouterProvider router={router} />
	</ConvexBetterAuthProvider>
);
