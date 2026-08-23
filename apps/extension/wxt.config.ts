import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { mkdirSync } from "node:fs";
import path from "node:path";
import solid from "vite-plugin-solid";
import { defineConfig, type UserManifest } from "wxt";

// Ensure dev browser profile directories exist so chrome-launcher doesn't fail
for (const dir of [".dev-chrome-profile", ".dev-firefox-profile"]) {
	mkdirSync(dir, { recursive: true });
}

/**
 * Base64-encoded DER of an RSA public key. Chrome hashes it to derive the
 * extension ID `inklijjmhnlalgejlbidankakioccijc`, which pins the
 * `chrome-extension://…` origin across profiles, machines, and unpacked
 * reloads. That origin must appear in the Convex deployment's
 * `EXTENSION_ORIGINS` for the Better-Auth cross-domain handshake to survive
 * CORS (see `convex/auth.ts`), so it cannot be allowed to drift.
 *
 * The matching private key is not in this repository — it is required only to
 * re-derive this value or to sign a CRX by hand, and the Chrome Web Store
 * signs uploads with its own key.
 */
const CHROME_MANIFEST_KEY =
	"MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAp1sur/8Iu/8agmVz3M+bhk1pT9wqxpiFdYUpaOyq+VZMc4OcGVY4hOFfSFE0e1EFBzqHkvn8bElX2q+9C9glOkn7bSHAfx2EEoUUoR+aCG+8NgdqXo7xHiPWYqAlt2QZycgZCp8IqcrGBV4aVOFNvMb7l+XVDnOFoy0fuLJRXyMEbRwQ4uQNWGesETkqvNyHpSawB/VqIP54h8lijuJ6QX9bJBN2b2Br8II2CVTpUFk+B8rhXzlQrEBfqfDk6mnXmg/xTjAW2R3Rd836KzEMyBhC3XP3EE+gQRMN/kjQ3kZNV0D62wNM4IFMQ9KLf2skZPVLrbQK/ZCx67sDK4v5HQIDAQAB";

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
 * - `authenticationInfo` — Mozilla's taxonomy covers registration information
 *   for extensions offering account-based services, which Gloss is,
 *   independently of the Curius token it can store.
 * - `browsingActivity` — the URL of any page a highlight or bookmark is saved
 *   on.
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

// See https://wxt.dev/api/config.html
export default defineConfig({
	modules: [],
	// Use port 5555 to avoid conflict with API server on port 3000
	dev: {
		server: {
			port: 5555,
		},
	},
	vite: () => ({
		// Load .env from monorepo root (VITE_CONVEX_URL, VITE_CONVEX_SITE_URL, etc.)
		envDir: path.resolve(__dirname, "../.."),
		plugins: [
			{
				name: "gloss:require-convex-env",
				enforce: "pre",
				// `configResolved` sees exactly the env Vite will inline, after
				// .env files, `envDir`, and any inline overrides are merged.
				configResolved(config) {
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
	}),
	manifest: ({ browser }): UserManifest => ({
		name: "Gloss",
		description:
			"Highlight text on any webpage and share with friends. See what your friends are reading and highlighting across the web.",
		version: "0.1.0",
		// `activeTab` is deliberately absent: every tab API this extension calls
		// (`tabs.query`, `get`, `create`, `remove`, `sendMessage`, `onUpdated`)
		// is already authorised by `<all_urls>`, and nothing injects scripts or
		// CSS at runtime. Asking for a permission the code never needs is a
		// common store-review rejection.
		permissions: ["storage", "offscreen"],
		host_permissions: ["<all_urls>"],
		chrome_url_overrides: {
			newtab: "newtab.html",
		},
		// The content UI registers its own faces from these files. A font
		// loaded through the FontFace API is fetched in the host page's
		// context, so the extension origin has to expose them to every page
		// the content script runs on.
		web_accessible_resources: [
			{ resources: ["fonts/*"], matches: ["<all_urls>"] },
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
			: OMIT_MANIFEST_KEY
				? {}
				: { key: CHROME_MANIFEST_KEY }),
	}),
	hooks: {
		/**
		 * WXT registers the new tab override from the presence of the `newtab`
		 * entrypoint, so the declaration cannot be dropped from the manifest
		 * input; it has to be removed once the manifest exists. The page
		 * itself still ships and remains reachable as an extension page.
		 */
		"build:manifestGenerated": (_wxt, manifest) => {
			if (OMIT_NEWTAB) {
				manifest.chrome_url_overrides = undefined;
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
		 * WXT hands this straight to fast-glob as the `cwd`, and fast-glob
		 * follows symlinks. `devenv shell` leaves `.devenv/profile` pointing
		 * into the Nix store, so the walk descends the whole closure and never
		 * terminates. An `excludeSources` entry does not help — it filters
		 * results after the traversal rather than pruning it — so the sources
		 * zip has to be produced with `.devenv` moved aside:
		 *
		 *   mv .devenv /tmp/devenv-bak && bun run zip:ext:firefox
		 *   mv /tmp/devenv-bak .devenv
		 *
		 * `.devenv` is gitignored and `devenv shell` regenerates it.
		 */
		sourcesRoot: path.resolve(__dirname, "../.."),
		/**
		 * Patterns are relative to `sourcesRoot`, and a match here overrides
		 * `excludeSources`. These are the root files a reviewer needs before
		 * `bun install` will even run; the rest of the tree is admitted by the
		 * default `**\/*` sweep, so listing directories here is unnecessary and
		 * would defeat the exclusions below.
		 */
		includeSources: [
			"package.json",
			"bun.lock",
			"turbo.json",
			"tsconfig.json",
			// WXT's defaults drop dot-files, which would take the production
			// client env with them and leave the reviewer's build failing the
			// REQUIRED_ENV assertion above. These are public endpoint URLs
			// present in every shipped bundle, not secrets.
			".env.production",
		],
		/**
		 * WXT's defaults already drop `node_modules`, tests, and dot-files (so
		 * `.output`, `.turbo`, `.wxt` and the `.env` files never enter the
		 * archive). What they miss are the build outputs nested inside sibling
		 * workspaces, which are regenerated by the reviewer's own build and
		 * would otherwise pad the upload.
		 */
		excludeSources: [
			"**/node_modules/**",
			"**/.output/**",
			"**/dist/**",
			"**/coverage/**",
			"**/test-results/**",
			"**/playwright-report/**",
		],
	},
	// Auto-open browser with extension loaded, navigate to web app
	webExt: {
		startUrls: ["http://localhost:3001"],
		chromiumProfile: ".dev-chrome-profile",
		firefoxProfile: ".dev-firefox-profile",
		keepProfileChanges: true,
	},
});
