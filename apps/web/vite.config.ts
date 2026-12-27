import { applyReleaseEnv } from "@gloss/config/release-env.mjs";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { defineConfig, type Plugin, type ResolvedConfig } from "vite";
import lucidePreprocess from "vite-plugin-lucide-preprocess";

import { CONTACT_EMAIL } from "./src/lib/contact";

/**
 * The two legal documents that get a static twin in `dist/`. `source` is
 * resolved against the Vite root (`apps/web`); the same files back the in-app
 * `/privacy` and `/terms` routes via `?raw` imports, so the two views can
 * never drift.
 */
const LEGAL_PAGES = [
	{
		route: "privacy",
		source: "../../docs/legal/privacy-policy.md",
		eyebrow: "Privacy",
		title: "Privacy Policy",
		description:
			"How Gloss collects, uses, and protects the data you create while highlighting webpages.",
	},
	{
		route: "terms",
		source: "../../docs/legal/terms-of-service.md",
		eyebrow: "Terms",
		title: "Terms of Service",
		description:
			"The terms that govern your use of the Gloss browser extension, website, and CLI.",
	},
] as const;

const SITE_ORIGIN = "https://gloss.space";

/** Public pages worth listing for crawlers. */
const SITEMAP_PATHS = ["/", "/install", "/privacy", "/terms"];

/**
 * Styling for the static twins. It leans on the custom properties the app's
 * own stylesheet already publishes on `:root` (warm paper surface, warm ink,
 * Satoshi/Gambarino) so the page matches the in-app view, and carries literal
 * fallbacks so it stays readable if that stylesheet ever fails to load.
 */
const LEGAL_PAGE_CSS = `
	.legal-static {
		box-sizing: border-box;
		max-width: 720px;
		margin: 0 auto;
		padding: 3rem 1.5rem 4rem;
		font-family: var(--font-sans, "Satoshi", ui-sans-serif, system-ui, sans-serif);
		color: var(--landing-ink, #2b2724);
		line-height: 1.75;
	}
	body {
		background: var(--landing-surface, #fbfaf6);
	}
	.legal-static a {
		color: inherit;
		text-decoration: underline;
		text-decoration-color: var(--landing-rule, #e4ded2);
		text-underline-offset: 3px;
	}
	.legal-static a:hover {
		text-decoration-color: currentColor;
	}
	.legal-static__home {
		display: inline-block;
		font-size: 1.0625rem;
		font-weight: 500;
		letter-spacing: -0.01em;
		text-decoration: none;
	}
	.legal-static__eyebrow {
		margin: 5rem 0 1.25rem;
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: var(--landing-ink-muted, #6b645c);
	}
	.legal-static h1 {
		margin: 0 0 1.25rem;
		font-family: var(--font-display, "Gambarino", Georgia, serif);
		font-size: clamp(2.25rem, 5vw, 3.5rem);
		font-weight: 400;
		line-height: 1.08;
		letter-spacing: -0.015em;
	}
	.legal-static__lead {
		max-width: 58ch;
		margin: 0 0 2.5rem;
		font-size: 1rem;
		color: var(--landing-ink-muted, #6b645c);
	}
	.legal-static__prose {
		font-size: 0.96875rem;
		color: var(--landing-ink-muted, #6b645c);
	}
	.legal-static__prose h2 {
		margin: 3.5rem 0 1.25rem;
		font-family: var(--font-display, "Gambarino", Georgia, serif);
		font-size: clamp(1.5rem, 3vw, 2rem);
		font-weight: 400;
		line-height: 1.2;
		letter-spacing: -0.015em;
		color: var(--landing-ink, #2b2724);
	}
	.legal-static__prose h3 {
		margin: 2.5rem 0 0.75rem;
		font-size: 1.0625rem;
		font-weight: 500;
		color: var(--landing-ink, #2b2724);
	}
	.legal-static__prose h4 {
		margin: 2rem 0 0.5rem;
		font-size: 0.9375rem;
		font-weight: 500;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: var(--landing-ink-muted, #6b645c);
	}
	.legal-static__prose p {
		margin: 1rem 0;
	}
	.legal-static__prose strong {
		font-weight: 500;
		color: var(--landing-ink, #2b2724);
	}
	.legal-static__prose ul {
		margin: 1.25rem 0;
		padding-left: 0;
		list-style: none;
	}
	.legal-static__prose ol {
		margin: 1.25rem 0;
		padding-left: 1.5rem;
		list-style: decimal;
	}
	/* A short rule in place of a bullet, matching the in-app list marker. */
	.legal-static__prose li {
		position: relative;
		margin: 0.5rem 0;
		padding-left: 1.5rem;
	}
	.legal-static__prose li::before {
		content: "";
		position: absolute;
		top: 0.9em;
		left: 0;
		width: 0.75rem;
		height: 1px;
		background: var(--landing-rule, #e4ded2);
	}
	.legal-static__prose hr {
		margin: 3.5rem 0;
		border: 0;
		border-top: 1px solid var(--landing-rule, #e4ded2);
	}
	.legal-static__prose code {
		padding: 0.1em 0.35em;
		border-radius: 3px;
		background: var(--landing-surface-2, #f2eee4);
		font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
		font-size: 0.88em;
		color: var(--landing-ink, #2b2724);
	}
	.legal-static__prose blockquote {
		margin: 2rem 0;
		padding: 1rem 1rem 1rem 1.25rem;
		border-left: 2px solid var(--highlight-own, #f6e7ae);
		background: var(--landing-surface-2, #f2eee4);
	}
	/* \`display: block\` lets a wide table scroll inside the column instead of
	   pushing the page sideways on narrow screens. */
	.legal-static__prose table {
		display: block;
		max-width: 100%;
		margin: 1.75rem 0;
		overflow-x: auto;
		border-collapse: collapse;
		font-size: 0.875rem;
	}
	.legal-static__prose th {
		padding: 0.75rem;
		border-bottom: 1px solid var(--landing-rule, #e4ded2);
		text-align: left;
		font-size: 0.6875rem;
		font-weight: 500;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--landing-ink-muted, #6b645c);
	}
	.legal-static__prose td {
		padding: 0.75rem;
		border-top: 1px solid var(--landing-rule, #e4ded2);
		vertical-align: top;
	}
	.legal-static__footer {
		margin-top: 4rem;
		padding-top: 1.5rem;
		border-top: 1px solid var(--landing-rule, #e4ded2);
		font-size: 0.875rem;
		color: var(--landing-ink-muted, #6b645c);
	}
	.legal-static__footer a + a {
		margin-left: 1.25rem;
	}
`;

const escapeHtml = (value: string) =>
	value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

/**
 * Renders `docs/legal/*.md` into standalone HTML files in the build output.
 *
 * The app ships as a client-rendered SPA, so a request for `/privacy` that
 * does not execute JavaScript — a Chrome Web Store policy-URL check, a
 * crawler, a `curl` — is answered with an empty `<div id="app">` and no policy
 * text at all. Cloudflare's static-asset handler resolves `/privacy` to
 * `dist/privacy.html` before it reaches the single-page-application fallback,
 * so emitting these two files puts the full text in the initial response.
 *
 * Client-side routing is unaffected: following the footer link inside the app
 * never touches the network and still renders the React `LegalPage`.
 */
function prerenderLegalPages(): Plugin {
	let config: ResolvedConfig;

	return {
		name: "gloss:prerender-legal",
		apply: "build",
		enforce: "post",
		configResolved(resolved) {
			config = resolved;
		},
		async closeBundle() {
			// Imported lazily so the markdown renderer only loads during a
			// build, never when this config is read for `vite dev`.
			const [
				{ renderToStaticMarkup },
				{ default: Markdown },
				{ default: remarkGfm },
			] = await Promise.all([
				import("react-dom/server"),
				import("react-markdown"),
				import("remark-gfm"),
			]);

			const outDir = path.resolve(config.root, config.build.outDir);

			// The hashed stylesheet the SPA shell links. Reusing it gives the
			// static pages the app's fonts and colour tokens for free.
			const shell = await readFile(path.join(outDir, "index.html"), "utf8");
			const stylesheets = [
				...shell.matchAll(/<link[^>]+rel="stylesheet"[^>]*>/g),
			].map((match) => match[0]);

			for (const page of LEGAL_PAGES) {
				const markdown = await readFile(
					path.resolve(config.root, page.source),
					"utf8"
				);
				// The markdown's own H1 duplicates the page header, which is
				// rendered from `page.title` instead.
				const body = markdown.replace(/^#\s+.*\n+/, "");
				const rendered = renderToStaticMarkup(
					createElement(Markdown, { remarkPlugins: [remarkGfm] }, body)
				);

				const html = `<!doctype html>
<html lang="en">
	<head>
		<meta charset="UTF-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1.0" />
		<title>${escapeHtml(page.title)} — Gloss</title>
		<meta name="description" content="${escapeHtml(page.description)}" />
		<link rel="canonical" href="${SITE_ORIGIN}/${page.route}" />
		<link rel="icon" type="image/svg+xml" href="/icon.svg" />
		<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
		${stylesheets.join("\n\t\t")}
		<style>${LEGAL_PAGE_CSS}</style>
	</head>

	<body>
		<main class="legal-static">
			<a class="legal-static__home" href="/">Gloss</a>
			<p class="legal-static__eyebrow">${escapeHtml(page.eyebrow)}</p>
			<h1>${escapeHtml(page.title)}</h1>
			<p class="legal-static__lead">${escapeHtml(page.description)}</p>
			<article class="legal-static__prose">${rendered}</article>
			<footer class="legal-static__footer">
				<a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="mailto:${CONTACT_EMAIL}">Contact</a>
			</footer>
		</main>
	</body>
</html>
`;

				await writeFile(path.join(outDir, `${page.route}.html`), html, "utf8");
				config.logger.info(
					`gloss:prerender-legal  rendered ${page.route}.html (${html.length} bytes)`
				);
			}
		},
	};
}

/**
 * Writes Cloudflare's `_headers`, which covers every response served from the
 * build output, and the sitemap.
 *
 * The CSP names the one Convex deployment this build talks to. Styles stay
 * inline-able because Sonner and Base UI inject them at runtime; scripts do
 * not. Images come from anywhere over HTTPS, since favicons and avatars live
 * on the sites people save.
 */
function deployFiles(): Plugin {
	let config: ResolvedConfig;

	return {
		name: "gloss:deploy-files",
		apply: "build",
		configResolved(resolved) {
			config = resolved;
		},
		generateBundle() {
			const convexUrl = String(config.env.VITE_CONVEX_URL ?? "");
			const convexSiteUrl = String(config.env.VITE_CONVEX_SITE_URL ?? "");
			if (!convexUrl || !convexSiteUrl) {
				this.error(
					"VITE_CONVEX_URL and VITE_CONVEX_SITE_URL must be set to build the web app."
				);
			}
			const csp = [
				"default-src 'self'",
				"script-src 'self'",
				"style-src 'self' 'unsafe-inline'",
				"img-src 'self' https: data: blob:",
				"font-src 'self' data:",
				`connect-src 'self' ${convexUrl} ${convexUrl.replace(/^http/, "ws")} ${convexSiteUrl}`,
				"object-src 'none'",
				"base-uri 'self'",
				"form-action 'self'",
				"frame-ancestors 'none'",
			].join("; ");

			this.emitFile({
				type: "asset",
				fileName: "_headers",
				source: `/*
  Content-Security-Policy: ${csp}
  Strict-Transport-Security: max-age=31536000
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), geolocation=(), microphone=(), payment=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`,
			});
			this.emitFile({
				type: "asset",
				fileName: "sitemap.xml",
				source: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${SITEMAP_PATHS.map((route) => `	<url><loc>${SITE_ORIGIN}${route}</loc></url>`).join("\n")}
</urlset>
`,
			});
		},
	};
}

export default defineConfig(({ mode }) => {
	applyReleaseEnv(mode);
	return {
		plugins: [
			lucidePreprocess(),
			tailwindcss(),
			tanstackRouter({ autoCodeSplitting: true }),
			react(),
			prerenderLegalPages(),
			deployFiles(),
		],
		// Load .env from monorepo root
		envDir: path.resolve(import.meta.dirname, "../.."),
		resolve: {
			alias: {
				"@": path.resolve(import.meta.dirname, "./src"),
				"@convex": path.resolve(import.meta.dirname, "../../convex"),
			},
		},
		build: {
			rolldownOptions: {
				output: {
					// Libraries change far less often than the app, so keeping
					// them apart lets returning visitors reuse the cached copy.
					codeSplitting: {
						groups: [
							{
								name: "react",
								test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
							},
							{
								name: "router",
								test: /node_modules[\\/]@tanstack[\\/](react-router|router-core|history)[\\/]/,
							},
							{
								name: "backend",
								test: /node_modules[\\/](convex|better-auth|@convex-dev|@better-auth|@better-fetch|@simplewebauthn)[\\/]/,
							},
						],
					},
				},
			},
		},
		server: {
			port: 3001,
			watch: {
				// Ignore the auto-generated route tree to prevent infinite reload loops
				ignored: ["**/routeTree.gen.ts"],
			},
		},
	};
});
