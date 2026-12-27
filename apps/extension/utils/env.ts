/**
 * Backend endpoints shared by every extension surface — background service
 * worker, content scripts, popup, newtab, and the Better-Auth client.
 *
 * WXT/Vite inlines `import.meta.env.*` at build time, so whatever these
 * resolve to is frozen into the packaged artifact: a build has no runtime
 * knob to point the extension at a different Convex deployment. That makes a
 * fallback default actively dangerous — a store upload produced without the
 * variables set would read and write whichever deployment the default named.
 * So both are required, and a missing one throws the moment the module is
 * evaluated instead of degrading quietly.
 *
 * `wxt.config.ts` asserts the same two variables before Vite starts bundling,
 * which is where a misconfigured build should normally fail; this check is the
 * backstop for anything that reaches these bundles another way.
 *
 * Both values come from the monorepo root `.env` (see `envDir` in
 * `wxt.config.ts`), which `bunx convex dev` populates for local work and the
 * release build supplies for store uploads.
 */
function required(name: string, value: string | undefined): string {
	if (!value) {
		throw new Error(
			`${name} is not configured, so the extension cannot resolve its Convex backend. Set it in the monorepo root .env (see .env.example) and rebuild.`
		);
	}
	return value;
}

/**
 * Convex deployment URL (`https://<slug>.convex.cloud`) — the endpoint for
 * queries, mutations, and actions.
 */
export const CONVEX_URL = required(
	"VITE_CONVEX_URL",
	import.meta.env.VITE_CONVEX_URL as string | undefined
);

/**
 * Convex site URL (`https://<slug>.convex.site`) — the HTTP router, which
 * serves the Better-Auth routes mounted in `convex/http.ts`.
 */
export const CONVEX_SITE_URL = required(
	"VITE_CONVEX_SITE_URL",
	import.meta.env.VITE_CONVEX_SITE_URL as string | undefined
);

/** Origin of the Gloss web app, where people sign in. */
export const WEB_URL = new URL(
	(import.meta.env.VITE_WEB_URL as string | undefined) ??
		"http://localhost:3001"
).origin;
