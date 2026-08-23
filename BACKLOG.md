# Backlog

Audited 2026-08-22 against a fresh clone on a new machine. Every item below was
verified by running the code, not read off the old backlog — the previous P1
section was stale (backend env vars were already set, `env.ts` was already
deleted).

**Baseline health:** typecheck clean across all 6 packages, 233 unit tests
passing, web + extension both build. The problems are not "the code is broken"
— they are configuration gaps that make the shipped artifacts point at the
wrong backend, and two structural bugs in the anchoring lifecycle.

---

## P0 — Ship blockers

Nothing that follows is a polish item. Each one means a released build does not
work at all.

### 1. The production extension is hardcoded to the dev backend

`apps/extension/utils/api.ts` sets
`DEFAULT_CONVEX_URL = "https://glorious-toad-644.convex.cloud"` and never reads
`VITE_CONVEX_URL`. Verified against the real output of `bun run build:ext`:

```
$ grep -roh "glorious-toad-644[a-z.]*" apps/extension/.output/chrome-mv3/
   2 glorious-toad-644.convex.cloud      # background.js, popup chunk
   2 glorious-toad-644.convex.site       # newtab chunk
```

A store upload today would ship an extension that reads and writes the **dev**
deployment. Compounding it: `newtab/main.tsx` _does_ use
`import.meta.env.VITE_CONVEX_URL`, so the extension currently has two disagreeing
sources of truth for the backend URL.

Fix: single `resolveConvexUrl()` helper reading `import.meta.env`, delete the
hardcoded constant, and make the production build **fail loudly** when the var
is unset rather than falling back. Also unblocks the `e2e-extension` CI job,
which is currently commented out at the bottom of `.github/workflows/ci.yml`
for exactly this reason.

### 2. `EXTENSION_ORIGINS` is unset on both deployments — extension auth cannot work

`convex/auth.ts` and `convex/http.ts` build the Better-Auth CORS allowlist from
`SITE_URL` plus a comma-separated `EXTENSION_ORIGINS`. `apps/extension/utils/auth-client.ts`
documents the requirement in its own header comment. But:

```
$ bunx convex env list          # dev
ALLOW_DEV_MINT, BETTER_AUTH_SECRET, EMAIL_FROM, RESEND_API_KEY, SITE_URL
$ bunx convex env list --prod
BETTER_AUTH_SECRET, EMAIL_FROM, RESEND_API_KEY, SITE_URL
```

No `EXTENSION_ORIGINS` anywhere. The extension origin is not in the allowlist,
so the cross-domain session handshake and `/api/auth/convex/token` are rejected.
This is a strong candidate for a chunk of the "extension worked unreliably"
history.

Blocked on **#3** — you cannot allowlist an origin until the ID is stable.

### 3. The extension has no stable ID

Without a `key` in the manifest, the unpacked dev extension gets a new ID per
profile, so `EXTENSION_ORIGINS` cannot be set reliably for local development.
Generate a keypair, add `key` to `wxt.config.ts`'s manifest block, and record
the derived ID. Production gets its ID from the store listing.

### 4. Google / Apple sign-in is dead on both deployments

The code is complete and good — `convex/auth.ts` registers providers,
account-linking is on with `trustedProviders: ["google", "apple"]`, and
`/login` renders both buttons. But the buttons render **unconditionally** while
the backend only registers a provider when its env vars exist. Verified live:

```
POST /api/auth/sign-in/social {"provider":"google"}
→ 404 {"message":"Provider not found","code":"PROVIDER_NOT_FOUND"}
```

`handleSocialLogin` catches this into a generic
`toast.error("Failed to connect. Please try again.")` — so a new user's first
action on the site fails with an error that suggests retrying will help.

Right now the only working sign-in paths are magic link (Resend _is_ configured)
and passkey for existing users.

Fix: create the Google OAuth client and set `GOOGLE_CLIENT_ID` /
`GOOGLE_CLIENT_SECRET` on both deployments. Apple's developer-account setup is
slower — either do it or gate the buttons on a capability flag from the server
so unconfigured providers do not render.

### 5. Reality check on "release tomorrow"

Chrome Web Store review is typically 1–3 days for a new listing with
`<all_urls>` host permissions. The extension cannot be _publicly listed_
tomorrow no matter how much we build. What is achievable tomorrow:

- Web app fully live on `gloss.space`.
- Extension submitted to CWS to start the review clock.
- Signed `.zip` + "load unpacked" instructions for the first wave of Curius
  friends, which is the audience that matters for launch anyway.

Worth deciding early, because it changes what "done" means for the day.

---

## P1 — The core promise is unreliable

This is the "sometimes it anchors, sometimes it doesn't" cluster. Two structural
bugs, both in `packages/anchoring`, plus a race in the content script.

### 6. Anchored highlights are never re-verified after a DOM mutation

`HighlightManager.handleMutation()` calls **only** `reanchorOrphaned()`. Nothing
ever checks whether an _already-anchored_ highlight's `<mark>` elements are
still in the document.

The failure mode: the content script runs at `document_idle`, anchors a
highlight into the article, then the page's framework hydrates and replaces
that subtree. The `<mark>` elements are gone from the page, but the manager
still has the highlight in `this.highlights` and considers it live — so it is
never retried. The highlight is silently lost for the rest of the page view.

This is a **race against hydration**: win it and the highlight sticks, lose it
and it vanishes. That is exactly the intermittency you remember, and it explains
why it feels site-dependent (React/Next-heavy sites lose, static sites win).

Fix: on each mutation tick, sweep live highlights for `elements` that are no
longer `document.contains(...)`, demote those to orphaned, and let the existing
re-anchor path pick them up.

### 7. Two navigation detectors race, and one of them wipes highlights

There are two independent SPA-navigation mechanisms running at once:

- `NavigationObserver` inside the manager → `handleNavigation()` → `this.clear()`.
  It clears **but never reloads** — the manager has no way to refetch.
- `content.ts`'s own `setInterval(..., 500)` polling `location.href` → also
  `manager.clear()`, then reloads.

So a URL change destroys every highlight immediately and reloads them up to
500 ms later — a visible flicker. Worse, `NavigationObserver` fires on
`replaceState` too, which sites use routinely for scroll-position tracking and
filter params _on the same article_. Every one of those wipes the page's
highlights for no reason.

Also: `NavigationObserver`'s History-API patching (Strategy 2) patches
`history.pushState` from the content script's isolated world, which does not
intercept the page's own calls — almost certainly why the polling fallback was
added in the first place. So the manager carries a dead strategy and a
destructive one.

Fix: delete the manager's `NavigationObserver` usage entirely and let
`content.ts` own navigation (it is the only layer that can reload). Compare
normalized URLs so `replaceState` and hash changes on the same document do not
trigger a teardown.

### 8. Re-anchoring is O(orphans × document text) on every mutation tick

`reanchorOrphaned()` calls `anchor()` per orphan, and every `anchor()` call
re-runs `extractText(root)` and `normalizeWithMap(rawText)` over the whole
`document.body`. With 20 orphans on a page that mutates continuously (ads, lazy
images, infinite scroll), that is 20 full-document text extractions every
100 ms debounce tick. On a long article this is enough main-thread jank to make
the extension feel broken, and the debounce keeps resetting so it may never
settle. `anchorAll()` has the same shape.

Fix: hoist the extract+normalize out of the loop and pass the shared
`OffsetMapping` into `anchor()` as an option. One extraction per tick, not N.

### 9. Curius import forces `visibility: "friends"` on everything

`convex/curius.ts:importChunk` hardcodes `visibility: "friends"` for every
imported highlight, ignoring both the user's `highlightsVisibility` preference
and whatever privacy the highlight had in Curius. For a migration tool whose
entire pitch is "bring your library over", silently widening the audience of
previously-private highlights is the one mistake we cannot make. Treat as a
privacy bug, not a default-value nit.

### 10. Curius highlight dedup is global, not per-user

`importChunk` dedups on the `by_importSource_externalId` index, which is
`["importSource", "externalId"]` — no `userId`. If two Gloss accounts ever
import the same Curius `externalId` (same person migrating twice, a shared
account, or an ID collision), the second import silently patches the first
user's row instead of creating its own. Add `userId` to the index and the
lookup.

### 11. The Curius integration has never been verified against live Curius

More complete than you remembered — one-shot import of highlights _and_
bookmarks, `curiusUserMappings`, a live friend-feed bridge with a TTL cache,
JWT expiry tracking with an opportunistic heartbeat on `curius.app`, derived
`"stalled"` status for dead imports, plus onboarding and settings UI. The
architecture is there.

What is missing is evidence that it works. `packages/curius/src/client-e2e.test.ts`
holds **30 tests that are skipped** unless `CURIUS_TOKEN` is set — they cover
the full read path and a write→read→cleanup cycle against the real API. They
have never run.

Fix, and it is cheap: export your own Curius JWT and run
`CURIUS_TOKEN=… bun test packages/curius/src/client-e2e.test.ts`. Then do one
real end-to-end migration with your own account and count the results against
Curius. Highest confidence-per-minute item on this list.

### 12. Import is one-shot, with manual-only recovery

`runCuriusImport` refetches the entire library each run; there is no incremental
sync and no cron (`convex/crons.ts` only sweeps CLI auth rows). Stall detection
exists and the retry is idempotent, but nothing resumes automatically. For users
still dual-running Curius during the transition, new Curius highlights only
appear when they manually re-import. Decide whether launch needs a scheduled
sync or whether the live bridge covers the social half well enough.

---

## P2 — UX and polish

### 13. Landing page ships a placeholder where the demo should be

`landing-demo.tsx` renders a bordered grey box reading
`[placeholder: screen recording drops in here]`. It is above the fold on the
marketing page. Either record 45 seconds of real highlighting or drop the
section — shipping the placeholder is worse than shipping neither.

### 14. The passkey prompt nags on every page

`passkey-prompt.tsx` re-appears across route changes and overlaps content at the
bottom of the viewport (visible in both dashboard and library screenshots).
"Maybe later" should persist.

### 15. The popup is a 1,352-line monolith

`entrypoints/popup/app.tsx` is one file: a 372-line `App()`, plus
`BookmarkSection`, `TagInput`, `DisabledSitesSection`, `CuriusSection`, six
inline SVG icon components, and its own local `Button`, `Logo`, `truncate`,
`getDomain` and `formatRelativeTime` — all of which already exist in
`apps/extension/components/ui/`, `components/logo.tsx`, and
`packages/dashboard/src/utils/`. This is the "menubar UI wasn't well optimized"
item. Split into modules and delete the duplicates.

### 16. Card components are duplicated between web and the shared package

Good news first: **the dashboard split you remembered is already fixed.** Both
`apps/web/routes/index.tsx` and the extension newtab render the same
`<Dashboard>` from `@gloss/dashboard`.

What remains is component-level duplication around it —
`packages/dashboard/src/components/bookmark-card.tsx` vs
`apps/web/src/components/cards/bookmark-card.tsx`, and
`packages/dashboard/src/components/read-later.tsx` vs
`apps/web/src/components/read-later/`. Two implementations that drift.

### 17. `components/bookshelf/` still backs the `/library` route

Pure naming drift from the rename. Cosmetic.

### 18. Web main chunk is 632 kB (200 kB gzipped)

Over Vite's warning threshold. Not a blocker, but it is the first paint for
every visitor.

---

## P3 — Repo hygiene

Everything in this section was **fixed today**; listed so the work is on record.

- **Seed was not idempotent.** Re-running `convex:seed` doubled every table
  except `users` (highlights 19→38, bookmarks 13→26, friendships 9→18) and
  produced visibly duplicated cards in the dashboard. `seed:run` now clears the
  content tables it owns before inserting. Verified: two consecutive runs leave
  exact counts.
- **The extension and dashboard packages were never typechecked.** The
  extension's script was named `compile`, not `check-types`, so turbo skipped
  it; `@gloss/dashboard` had no scripts at all. `bun run check-types` covered
  4 of 8 packages. Now 6 (the other two are config/asset-only). Both were
  already clean — this was a coverage gap, not hidden breakage.
- **49 unit tests never ran in CI.** The 4 extension `utils/*.test.ts` files,
  `apps/web/src/lib/extension-bridge.test.ts`, and the dashboard's
  `merge-feeds.test.ts` were not reachable from `bun run test`. All pass. Suite
  went 184 → 233.
- **`turbo.json` `check-types`/`test` inputs were `src/**`only**, which does
not match the extension's layout — so even a correctly-named task would have
cache-hit incorrectly. Switched to`$TURBO_DEFAULT$`.
- **oxlint was mostly reporting config noise.** 177 errors → 70 real ones, by
  adding the `chrome` global (the extension legitimately uses `chrome.offscreen`),
  ignoring the generated `convex/betterAuth/_generated/`, and disabling
  `rules-of-hooks`/`no-empty-pattern` for `e2e/**` where oxlint mistakes
  Playwright's `use` fixture parameter for a React hook. The remaining 70 are
  genuine (31 non-null assertions, 19 `any`, 4 unused vars, 3 a11y). CI lint is
  still `continue-on-error` — flip it once those are cleared.
- **`format:check` failed on generated files.** Now passes clean.
- **`devenv.nix` still provisioned PostgreSQL + pgvector** and referenced
  `db:init` / `dev:firefox` scripts that no longer exist — leftovers from before
  the Convex migration, actively misleading on a fresh machine. Rewritten around
  the real workflow.
- **`turbo.json` carried 8 dead `db:*` tasks.** Removed.

Not yet done:

- **CLI has still never been run end-to-end.** It builds (`dist/cli.js`,
  `dist/mcp.js` both present) and has CI coverage via `e2e-cli`, but the
  `gloss auth login` → browser callback → `gloss search` path has not been
  walked by hand, and the MCP server has not been started under a real client.

---

## Suggested 24-hour plan

Three tracks. P0 gates everything, so it goes first and alone.

**Morning — unblock (P0, ~3h).** Generate the extension key (#3), fix the
Convex URL resolution (#1), set `EXTENSION_ORIGINS` on dev and prod (#2), create
the Google OAuth client and set the secrets (#4). Decide the Apple question:
configure it or hide the button. Then verify by hand: sign in with Google on the
web, load the unpacked extension, confirm it authenticates and writes to the
right deployment.

**Midday — make highlighting trustworthy (#6, #7, #8, ~4h).** These three are
one coherent change to the anchoring lifecycle and should land together: sweep
for detached highlights, delete the manager's navigation observer, hoist the
text extraction. Then test against a deliberately hostile set — a Next.js site
that hydrates late, a Substack post, an infinite-scroll page, and a
`replaceState`-heavy docs site. This is the item that decides whether the
product feels real.

**Afternoon — prove the migration path (#11, #9, #10, ~3h).** Run the 30 skipped
live tests with your own token. Fix the visibility bug and the dedup index. Then
migrate your own Curius account end to end and reconcile the counts. If this
works cleanly it is the single most persuasive thing to show the friends you are
recruiting.

**Evening — polish and ship (#13, #14, ~2h + submission).** Record the demo or
cut the section, fix the passkey nag, deploy the web app, submit the extension
to CWS, and send the unpacked build to the first testers.

P2 items #15–#18 are real but none of them block a launch. Do them while the
store review runs.
