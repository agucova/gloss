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
 * Firefox ignores `key` and identifies add-ons by this ID instead, which AMO
 * binds the listing to and which fixes the `moz-extension://…` origin.
 */
const FIREFOX_ADDON_ID = "gloss@gloss.space";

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
		permissions: ["storage", "activeTab", "offscreen"],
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
			? { browser_specific_settings: { gecko: { id: FIREFOX_ADDON_ID } } }
			: { key: CHROME_MANIFEST_KEY }),
	}),
	// Auto-open browser with extension loaded, navigate to web app
	webExt: {
		startUrls: ["http://localhost:3001"],
		chromiumProfile: ".dev-chrome-profile",
		firefoxProfile: ".dev-firefox-profile",
		keepProfileChanges: true,
	},
});
