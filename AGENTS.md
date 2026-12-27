# AGENTS.md

This file provides guidance to AI coding assistants when working with code in this repository.

## Project Overview

Gloss is a browser extension + web app for highlighting text on web pages and sharing those highlights with friends (a spiritual successor to Curius). Users install the extension, highlight text while browsing, and see their friends' highlights overlaid on pages they visit.

## Commands

### Development

```bash
bun run dev              # convex dev + web (:3001) + extension (:5555)
bun run dev:web          # convex dev + web only
bun run dev:ext          # extension only
```

### First-time Setup

```bash
bun install
bunx convex dev          # Links/creates a dev deployment; writes .env.local
# Then set server-side secrets on the Convex backend:
bunx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
bunx convex env set SITE_URL http://localhost:3001
bunx convex env set EXTENSION_ORIGINS chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo
bunx convex env set ALLOW_DEV_MINT true   # Dev only: enables seeding and e2e users
bun run convex:seed      # Optional: seed sample data (seed:run internal mutation)
```

### Convex backend

```bash
bun run convex:dev       # Watcher: pushes schema + function changes on save
bun run convex:deploy    # Push to the production deployment
bun run convex:seed      # Run convex/seed.ts (internal mutation)
bunx convex env list     # Inspect backend env vars
bunx convex data <table> # Peek table contents
```

Schema changes are applied automatically by `convex dev` when editing `convex/schema.ts`. No manual migration step.

### Testing

```bash
bun run test             # All unit tests
bun run test:convex      # convex-test via Vitest (edge-runtime)
bun run test:packages    # anchoring, curius, cli, dashboard (bun test)
bun run test:apps        # extension and web helpers (bun test)
bun run e2e:web          # Playwright; starts the web dev server if needed
bun run e2e:extension    # Builds the development extension first
bun run e2e:cli
```

Unit tests live alongside Convex functions (`convex/*.test.ts`). They must pass `import.meta.glob(["./**/*.ts", "./**/*.js", "!./**/*.test.ts"])` as the second arg to `convexTest` so the package can find `_generated/` under Bun's hoisted `node_modules`.

E2E tests run against the Convex dev deployment, so push function changes (`convex dev`) before running them. Conventions:

- Create users with the `newUser` fixture and put data in place with `e2e/fixtures/data.ts`, which calls Convex as that user. Never depend on seed data or live third-party sites; `articleUrl()` gives each test its own page.
- Sign in with the `signIn` fixture. It stores the session once, so signing out can be tested.
- Highlights are painted with `CSS.highlights` and have no elements. Use `e2e/fixtures/highlights.ts` to read, create and open them.
- No test may reach the real curius.app. The server answers Curius requests of `.test` users from a stand-in, set up per user with `curius()` or `connectCurius()` in `e2e/fixtures/curius.ts`; `timings` there shortens waits such as the 30-second hold. In extension tests curius.app itself resolves to a local login page, and a test fails if the browser calls Curius' API.
- To show that something is not sent, save a control item after it and wait for that one.
- Find elements by role and accessible name, and wait on assertions rather than timeouts.
- `GLOSS_EXT_OUT_DIR=.output-x` on both the build and the test run keeps parallel extension builds apart.

### Code Quality

```bash
bun run lint             # oxlint
bun run lint:fix         # oxlint --fix + oxfmt --write
bun run format           # oxfmt --write
bun run format:check     # oxfmt --check
bun run check-types      # tsc --noEmit across workspaces (TypeScript 7)
```

### Browser Extension (WXT)

```bash
bun run dev:ext          # Dev mode with hot reload (port 5555, Chrome)
bun run dev:ext:firefox
bun run build:ext        # Release build for Chrome (production backend)
bun run build:ext:firefox
bun run build:ext:dev    # Development build (dev backend), used by e2e
bun run zip:ext:store    # Chrome Web Store package
bun run zip:ext:firefox  # Firefox Add-ons package and sources
```

`wxt.config.ts` sets `envDir` to the monorepo root, so development builds read `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL` from `.env` and release builds from `.env.production`. Both are required: the config asserts them before Vite bundles and aborts the build if either is missing, and `apps/extension/utils/env.ts` re-checks at module load. Nothing falls back to a default deployment — every surface (background, popup, newtab, auth client) resolves its backend through `utils/env.ts`.

The manifest pins the extension's identity so the origin stays stable across profiles and machines: `key` (Chrome, ID `hkbgoegikcjdlbffdclhgeppefbekjpo`) and `browser_specific_settings.gecko.id` (Firefox, `gloss@gloss.space`). The Convex backend allowlists `chrome-extension://<id>` in `EXTENSION_ORIGINS` for the Better-Auth CORS handshake, so changing `key` invalidates every deployment's allowlist.

## Architecture

### Monorepo Structure (Turborepo + Bun workspaces)

```
apps/
  web/          # React 19 SPA — Vite + TanStack Router + Tailwind 4, port 3001
                # Deployed to Cloudflare Workers (apps/web/wrangler.toml)
  extension/    # WXT browser extension; content-script UI in Solid.js

convex/         # Convex backend: schema, queries/mutations/actions, HTTP routes, seed, tests
  _generated/   # Generated by `convex dev` — checked in so tests run without a live backend
  lib/          # auth / cascade / friends / url helpers
  *.test.ts     # convex-test unit tests

packages/
  anchoring/    # W3C Web Annotation selectors (range/text-position/text-quote)
  cli/          # @gloss-space/cli + MCP server (tsup build, read-only API key access)
  config/       # Shared tsconfig and release-build env handling
  curius/       # Reverse-engineered Curius client (highlight import)
  dashboard/    # Shared dashboard UI components
  fonts/        # Literata and Instrument Sans, each with its license

e2e/            # Playwright: web/, extension/, cli/, fixtures/
```

### Data Flow

1. **Web → Convex**: `ConvexReactClient` (`apps/web/src/utils/api.ts`), `useQuery`/`useMutation` from `convex/react`
2. **Extension → Convex**: Same client model; background script mediates messages from content scripts
3. **Auth**: Better-Auth via `@convex-dev/better-auth`. The component mounts routes at `<CONVEX_SITE_URL>/api/auth/*` (see `convex/http.ts`). Client uses `createAuthClient` in `apps/web/src/lib/auth-client.ts` with `baseURL: VITE_CONVEX_SITE_URL`. The web app wraps its tree in `<ConvexBetterAuthProvider>`
4. **CLI**: Obtains an API key via OAuth + PKCE against Convex HTTP actions (`convex/http.ts`, `convex/apiKeys.ts`, table `cliAuthPending`). All read/write uses the `Authorization: Bearer <key>` header

### Adding Convex Functions

Queries / mutations / actions go in `convex/<module>.ts`:

```typescript
import { v } from "convex/values";

import { query, mutation } from "./_generated/server";
import { requireAuth } from "./lib/auth";

export const list = query({
	args: { limit: v.optional(v.number()) },
	handler: async (ctx, args) => {
		const { userId } = await requireAuth(ctx);
		return await ctx.db
			.query("highlights")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.take(args.limit ?? 50);
	},
});
```

Call from React: `useQuery(api.highlights.list, { limit: 20 })`.

### Adding Tables / Schema

1. Extend `convex/schema.ts` with `defineTable({...}).index(...)` (+ `.searchIndex(...)` for FTS)
2. Save — `convex dev` pushes the change automatically. No migration file

Internal-only mutations (seeds, admin tools) use `internalMutation` from `_generated/server` and are invoked via `bunx convex run <module>:<fn>`.

### Adding HTTP Actions

Edit `convex/http.ts` (router). Use `httpAction` for the handler; CORS helpers are already defined in that file.

## Environment Variables

Client env (web + extension) is split across two places:

- `.env` — development values, shape in `.env.example`. `VITE_WEB_URL` lives here
- `.env.production` — committed, public production URLs. Release builds use only these: `packages/config/release-env.mjs` discards inherited `VITE_*` values, because devenv and bun export `.env` into the shell. `GLOSS_ENV_FROM_SHELL=true` opts out
- `.env.local` — auto-generated by `convex dev`, holds `CONVEX_URL`, `CONVEX_SITE_URL`, `CONVEX_DEPLOYMENT`. Do NOT commit

Web clients and the extension read `VITE_CONVEX_URL` and `VITE_CONVEX_SITE_URL` (Vite replaces at build time). Because they are inlined, the built artifact has no runtime override — a build run against the wrong `.env` ships an extension permanently wired to that deployment, which is why both are hard requirements rather than defaulted.

Convex backend env is NOT in `.env` — set with `bunx convex env set NAME value`:

- `BETTER_AUTH_SECRET` (required, ≥32 chars)
- `SITE_URL` (required — Better-Auth CORS origin)
- `EXTENSION_ORIGINS` (required for extension auth — comma-separated extension origins, e.g. `chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo`)
- `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (optional)
- `APPLE_CLIENT_ID` / `APPLE_CLIENT_SECRET` (optional)
- `RESEND_API_KEY` / `EMAIL_FROM` (optional — magic-link email)
- `CURIUS_SESSION_KEYS` (required to connect Curius — encrypts stored Curius logins. Comma-separated `version:key` pairs, each key 32 random bytes in base64, e.g. `v1:<key>`; the last one encrypts. Never reuse a key between deployments)
- `ALLOW_DEV_MINT` (dev and CI previews only — enables seeding and the `/api/_dev/*` test endpoints; never set it in production)

---

## Code Standards

This project uses **oxlint** for linting and **oxfmt** for formatting (both from the OXC project). Most lint issues are auto-fixable with `bun run lint:fix`.

### React & JSX

- Use function components, call hooks at the top level only
- Specify all dependencies in hook dependency arrays correctly
- Use the `key` prop for elements in iterables (prefer unique IDs over array indices)
- Don't define components inside other components
- Use semantic HTML and ARIA attributes for accessibility:
  - Provide meaningful alt text for images
  - Use proper heading hierarchy
  - Add labels for form inputs
  - Include keyboard event handlers alongside mouse events
  - Use semantic elements (`<button>`, `<nav>`, etc.) instead of divs with roles
- **React 19+**: Use ref as a prop instead of `React.forwardRef`

### Async & Promises

- Always `await` promises - don't forget to use the return value
- Use `async/await` syntax instead of promise chains
- Handle errors appropriately with try-catch blocks

### Security

- Add `rel="noopener"` when using `target="_blank"` on links
- Avoid `dangerouslySetInnerHTML` unless absolutely necessary
- Don't use `eval()` or assign directly to `document.cookie`
- Validate and sanitize user input (especially in content scripts)

### Testing

- Write assertions inside `it()` or `test()` blocks
- Avoid done callbacks in async tests - use async/await instead
- Don't use `.only` or `.skip` in committed code

### Formatting

- Tab indentation, double quotes
- Tailwind class sorting (via `cn`, `clsx`, `cva` functions) — built into oxfmt
- Import sorting — built into oxfmt
- Lefthook runs oxfmt + oxlint on pre-commit

---

## Design Context

### Users

Knowledge workers—researchers, writers, analysts—who highlight text for retention and reference. They're browsing the web with intention, often reading long-form content, and want to capture what resonates. The interface should feel like a tool that respects their focus and gets out of the way.

### Brand Personality

**Minimal, calm, focused.** Gloss should feel like a quiet companion rather than an attention-seeking app. The interface recedes when not needed and surfaces information without friction. Think library, not social feed.

### Aesthetic Direction

- **Primary reference**: Are.na / Cosmos—gallery-like presentation, artistic sensibility, community without noise
- **Visual tone**: Understated, spacious, considered. Every element earns its place.
- **Typography**: Literata for what people read, Instrument Sans for what they operate
- **Color**: Warm paper and ink. Yellow is only for your own highlights; each friend has a color for their underlines and face. See `docs/design-system.md`
- **Theme**: Both light and dark modes, respecting system preference with manual toggle
- **Density**: Spacious—generous whitespace, breathing room, one thing at a time

### Anti-References (What to Avoid)

- **Corporate SaaS**: No gradient CTAs, generic dashboards, or startup-y enthusiasm
- **Social media**: No feed-like density, engagement metrics, or notification pressure
- **Academic/utilitarian**: No dry, unstyled, purely functional interfaces
- **Overly whimsical**: No mascots, excessive illustrations, or forced playfulness

### Design Principles

1. **Invisible until needed** — The best interface is one you forget is there. Highlights should feel native to the page, not overlaid. Controls appear contextually.

2. **Content is the hero** — Highlighted text and the pages it lives on matter most. UI chrome should be minimal; let the words breathe.

3. **Warmth through restraint** — Friendliness comes from thoughtful spacing and soft highlight colors, not from visual busyness or emoji.

4. **Respect the reader's context** — Users are mid-thought when highlighting. Interactions should be fast, quiet, and non-disruptive.

5. **Gallery over feed** — When displaying highlights, prefer considered curation (cards, collections) over infinite scroll. Quality of attention over quantity.

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->
