import { applyReleaseEnv } from "@gloss/config/release-env.mjs";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import solid from "vite-plugin-solid";
import { defineConfig, type UserManifest } from "wxt";

// Ensure dev browser profile directories exist so chrome-launcher doesn't fail
for (const dir of [".dev-chrome-profile", ".dev-firefox-profile"]) {
	mkdirSync(dir, { recursive: true });
}

/**
 * Base64-encoded DER of an RSA public key. Chrome hashes it to derive the
 * extension ID `hkbgoegikcjdlbffdclhgeppefbekjpo`, which pins the
 * `chrome-extension://…` origin across profiles, machines, and unpacked
 * reloads. That origin must appear in the Convex deployment's
 * `EXTENSION_ORIGINS` for the Better-Auth cross-domain handshake to survive
 * CORS (see `convex/auth.ts`), so it cannot be allowed to drift.
 *
 * The Chrome Web Store assigned this key to the listing, so store, local and
 * test builds share one ID. The store holds the private key.
 */
const CHROME_MANIFEST_KEY =
	"MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAw6ETOoscuOaPe1CVUe9R4ky3KK4syVazr/MhtrskHnenG2Uw50qw1fZaZ76YfpaONGKYsdrxjCcSLUA4sy4D8A3uHK4eyxB1X4Rt0KXXhurJiRBlZrYg+9C4gkBQkywJQ6rtrMXZADCvVqwUzfPvnxflAXS9LtEQ4GkA1lvHKFb6kyBd76zDbG0TJe9MYQApyH0jM5hFFxLkjvHTWu7WAnkaVmcPSbodrvJ+U4VUFuJPJn8f7wQgVflJ6W0Y0GP0wJBmeE3J/xCK8tZzBQX8CnLfNE3QTBGtMGBlMSHhwClq5tumEBg8FIM/8G2OvDhgKwuj1v4Qe7KVJOlDH0W6/QIDAQAB";

/**
 * Drops `key` from the Chrome manifest when set to `"true"`. The Chrome Web
 * Store is reported to reject the first upload of a new listing whose manifest
 * carries a `key` field; the store signs uploads with its own key and assigns
 * the published ID itself, so the field earns nothing there. Every other build
 * keeps `key`, because an unpacked local install has to land on the pinned ID
 * for `EXTENSION_ORIGINS` to match.
 *
 *   GLOSS_OMIT_MANIFEST_KEY=true bun run zip:ext
 */
const OMIT_MANIFEST_KEY = process.env.GLOSS_OMIT_MANIFEST_KEY === "true";

/**
 * Whether to drop the new tab override.
 *
 * Chrome treats replacing an override page as a distinct purpose: an
 * extension that does it "may not provide any other functionality", and the
 * guidance is to ship the new tab page as its own extension. Gloss's purpose
 * is highlighting, so the override is omitted from store builds and the
 * dashboard is reached at the web app instead. It stays in local builds,
 * where the policy does not apply and it is useful while developing.
 *
 *   GLOSS_OMIT_NEWTAB=true bun run zip:ext
 */
const OMIT_NEWTAB = process.env.GLOSS_OMIT_NEWTAB === "true";

/**
 * Firefox ignores `key` and identifies add-ons by this ID instead, which is
 * what AMO binds the listing to. It does not fix the runtime origin: Firefox
 * derives a fresh random UUID for `moz-extension://` on every installation,
 * independently of this id, which is why convex/auth.ts resolves trusted
 * origins per request rather than from a fixed list.
 */
const FIREFOX_ADDON_ID = "gloss@gloss.space";

/**
 * Firefox's data-collection consent prompt. AMO rejects a submission without
 * this key outright, and Mozilla's guidance is that a wrong classification is
 * itself grounds for rejection, so each entry names something the extension
 * genuinely does:
 *
 * - `personallyIdentifyingInfo` — profile name, avatar and username.
 * - `authenticationInfo` — the Gloss session, and the Curius login of people
 *   who choose to connect Curius.
 * - `browsingActivity` — the address of each page that is saved, highlighted or
 *   commented on. Other pages are looked up by a short code that many
 *   addresses share (`utils/page-lookup.ts`), which is still activity.
 * - `websiteContent` — the highlighted text itself.
 *
 * Nothing is listed as optional: `technicalAndInteraction` would mean
 * analytics or usage metrics, and Gloss collects neither, so declaring it
 * would contradict the privacy policy.
 */
const FIREFOX_DATA_COLLECTION = {
	required: [
		"personallyIdentifyingInfo",
		"authenticationInfo",
		"browsingActivity",
		"websiteContent",
	],
};

/**
 * Firefox renders its built-in data-collection consent UI from 140 onward.
 * Below that a user would see no prompt at all, which puts the burden of
 * building an equivalent consent screen back on the extension.
 */
const FIREFOX_MIN_VERSION = "140.0";

/**
 * Convex endpoints the extension talks to. Vite inlines them into every bundle
 * at build time (see `utils/env.ts`), so a build that runs without them
 * produces an artifact with no way to reach a backend — and, worse, one that
 * would silently use any fallback default baked into the source. Failing here
 * keeps that mistake from ever reaching a store upload.
 */
const REQUIRED_ENV = ["VITE_CONVEX_URL", "VITE_CONVEX_SITE_URL"];

/** The typefaces, which the build copies in. */
const FONTS_DIR = path.resolve(__dirname, "../../packages/fonts");

/** Top-level paths that play no part in building the extension. */
const NOT_BUILD_INPUTS = /^(\.|e2e\/|docs\/|apps\/web\/public\/)/;

/**
 * The files an add-on reviewer needs to rebuild this extension: everything git
 * knows about, tracked or new, that isn't ignored. `.env.production` is the
 * one dot-file among them. It holds public endpoint URLs, and without it the
 * reviewer's build stops at the REQUIRED_ENV check above.
 */
function listSources(root: string): string[] {
	const listed = execFileSync(
		"git",
		["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
		{ cwd: root, encoding: "utf8" }
	);
	return [...new Set(listed.split("\0"))].filter(
		(file) =>
			file !== "" &&
			(file === ".env.production" || !NOT_BUILD_INPUTS.test(file)) &&
			!/\.test\.tsx?$/.test(file) &&
			// Listed until the deletion is committed.
			existsSync(path.join(root, file))
	);
}

// See https://wxt.dev/api/config.html
export default defineConfig({
	modules: [],
	// Lets parallel test runs build into separate directories.
	outDir: process.env.GLOSS_EXT_OUT_DIR ?? ".output",
	// Use port 5555 to avoid conflict with API server on port 3000
	dev: {
		server: {
			port: 5555,
		},
	},
	vite: ({ mode }) => {
		applyReleaseEnv(mode);
		return {
			// Load .env from monorepo root (VITE_CONVEX_URL, VITE_CONVEX_SITE_URL, etc.)
			envDir: path.resolve(__dirname, "../.."),
			plugins: [
				{
					// The extension serves its fonts from `/fonts`, where the UI
					// on other people's pages can reach them too.
					name: "gloss:font-paths",
					enforce: "pre",
					transform(code, id) {
						if (!id.startsWith(path.join(FONTS_DIR, "fonts.css"))) return;
						return {
							code: code.replaceAll('url("./', 'url("/fonts/'),
							map: null,
						};
					},
				},
				{
					name: "gloss:require-convex-env",
					enforce: "pre",
					// `configResolved` sees exactly the env Vite will inline, after
					// .env files, `envDir`, and any inline overrides are merged.
					configResolved(config) {
						// WXT also resolves a throwaway server config, with no env
						// files, just to import entrypoint definitions.
						if (config.command !== "build") return;
						const missing = REQUIRED_ENV.filter((name) => !config.env[name]);
						if (missing.length > 0) {
							throw new Error(
								`Extension build is missing ${missing.join(" and ")}. ` +
									`Set them in the monorepo root .env (see .env.example) or pass them inline, ` +
									`e.g. VITE_CONVEX_URL=https://<slug>.convex.cloud VITE_CONVEX_SITE_URL=https://<slug>.convex.site bun run build:ext`
							);
						}
					},
				},
				tailwindcss(),
				solid({
					// Content-UI and popup use Solid
					include: [/content-ui\/.*\.tsx$/, /entrypoints\/popup\/.*\.tsx$/],
				}),
				react({
					// Newtab uses React (via @gloss/dashboard)
					include: [/entrypoints\/newtab\/.*\.tsx$/, /components\/.*\.tsx$/],
				}),
			],
		};
	},
	manifest: ({ browser }): UserManifest => ({
		name: "Gloss",
		description:
			"Highlight text on any webpage and share with friends. See what your friends are reading and highlighting across the web.",
		// `activeTab` is deliberately absent: every tab API this extension calls
		// (`tabs.query`, `get`, `create`, `remove`, `sendMessage`, `onUpdated`)
		// is already authorised by `<all_urls>`, and nothing injects scripts or
		// CSS at runtime. Asking for a permission the code never needs is a
		// common store-review rejection.
		// `cookies` hands a Curius login to our server when the user connects
		// Curius. Chrome grants it at that moment. Firefox would need the click
		// to happen on an extension page, and grants it without a prompt either
		// way, so there it is requested up front. `offscreen` is Chrome's alone.
		...(browser === "firefox"
			? { permissions: ["storage", "cookies"] }
			: {
					permissions: ["storage", "offscreen"],
					optional_permissions: ["cookies"],
				}),
		host_permissions: ["<all_urls>"],
		chrome_url_overrides: {
			newtab: "newtab.html",
		},
		// The content UI registers its own faces from these files. A font
		// loaded through the FontFace API is fetched in the host page's
		// context, so the extension origin has to expose them to every page
		// the content script runs on.
		web_accessible_resources: [
			{ resources: ["fonts/instrument-sans/*"], matches: ["<all_urls>"] },
		],
		// Each browser reads only its own identity field, and Chrome rejects a
		// manifest carrying `browser_specific_settings`, so they stay split.
		...(browser === "firefox"
			? {
					// WXT's manifest types predate data_collection_permissions,
					// which AMO now rejects submissions for omitting, so the
					// gecko block is asserted rather than the whole manifest.
					browser_specific_settings: {
						gecko: {
							id: FIREFOX_ADDON_ID,
							strict_min_version: FIREFOX_MIN_VERSION,
							data_collection_permissions: FIREFOX_DATA_COLLECTION,
						},
					} as UserManifest["browser_specific_settings"],
				}
			: {
					// `getContexts` and the CSS Custom Highlight API need this.
					minimum_chrome_version: "116",
					...(OMIT_MANIFEST_KEY ? {} : { key: CHROME_MANIFEST_KEY }),
				}),
	}),
	hooks: {
		// Shared with the web app. Each LICENSE has to ship beside its fonts.
		"build:publicAssets": (_wxt, files) => {
			for (const entry of readdirSync(FONTS_DIR, { recursive: true })) {
				const file = String(entry);
				if (!/\.woff2$|LICENSE$/.test(file)) continue;
				files.push({
					absoluteSrc: path.join(FONTS_DIR, file),
					relativeDest: path.join("fonts", file),
				});
			}
		},
		"zip:sources:start": (wxt) => {
			wxt.config.zip.includeSources = listSources(wxt.config.zip.sourcesRoot);
			wxt.config.zip.excludeSources = [];
		},
		/**
		 * WXT registers the new tab override from the presence of the `newtab`
		 * entrypoint, so the declaration cannot be dropped from the manifest
		 * input; it has to be removed once the manifest exists. The page
		 * itself still ships and remains reachable as an extension page.
		 */
		"build:manifestGenerated": (wxt, manifest) => {
			if (OMIT_NEWTAB) {
				manifest.chrome_url_overrides = undefined;
			}
			// Chrome swaps the icon at runtime instead; see
			// `background/toolbar-icon.ts`. "light" means light icon artwork.
			if (manifest.browser_action && wxt.config.browser === "firefox") {
				manifest.browser_action.theme_icons = [16, 32].map((size) => ({
					size,
					light: `icon-dark/${size}.png`,
					dark: `icon/${size}.png`,
				}));
			}
			// The web bridge has to name every origin the web app runs on, but
			// a release only ever talks to the public one.
			if (wxt.config.mode === "production") {
				for (const script of manifest.content_scripts ?? []) {
					script.matches = script.matches?.filter(
						(pattern) => !pattern.includes("localhost")
					);
				}
			}
		},
	},
	zip: {
		/**
		 * AMO reviewers rebuild the add-on from the submitted sources and diff
		 * the result against the uploaded artifact, so the archive has to be a
		 * buildable tree. This extension is one workspace of a monorepo — it
		 * resolves `@gloss/anchoring`, `@gloss/curius` and `@gloss/dashboard`
		 * through `workspace:*` and imports `../../../convex/_generated/api` —
		 * so the archive is rooted at the repo root rather than at
		 * `apps/extension`, and carries the root lockfile that pins every
		 * version the build resolves.
		 *
		 * Which files go in is decided by `listSources`, not by a directory
		 * walk: the walk would follow the `.devenv/profile` symlink into the
		 * Nix store and never finish.
		 */
		sourcesRoot: path.resolve(__dirname, "../.."),
	},
	// Auto-open browser with extension loaded, navigate to web app
	webExt: {
		startUrls: ["http://localhost:3001"],
		chromiumProfile: ".dev-chrome-profile",
		firefoxProfile: ".dev-firefox-profile",
		keepProfileChanges: true,
	},
});
