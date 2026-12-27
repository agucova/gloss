/// <reference types="@cloudflare/workers-types" />

// Cloudflare serves matching static files itself and calls this handler for
// everything else, so it only decides what an unmatched path means: a route
// the app draws in the browser, or a page that does not exist.
// https://developers.cloudflare.com/workers/static-assets/

interface Env {
	ASSETS: Fetcher;
}

/** Mirrors `src/routes`. worker.test.ts fails when the two disagree. */
const APP_ROUTES = [
	/^\/$/,
	/^\/(friends|install|library|login|privacy|profile|read-later|settings|tags|terms|welcome)$/,
	/^\/u\/[^/]+$/,
	/^\/cli\/authorize$/,
	/^\/connect\/curius$/,
];

export function isAppRoute(pathname: string): boolean {
	const path = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
	return APP_ROUTES.some((route) => route.test(path));
}

export default {
	async fetch(request, env) {
		if (request.method !== "GET" && request.method !== "HEAD") {
			return new Response("Method not allowed", { status: 405 });
		}
		const url = new URL(request.url);
		// The app shell also draws the not-found page, under a real 404.
		const shell = await env.ASSETS.fetch(
			new Request(new URL("/", url), request)
		);
		return new Response(shell.body, {
			headers: shell.headers,
			status: isAppRoute(url.pathname) ? shell.status : 404,
		});
	},
} satisfies ExportedHandler<Env>;
