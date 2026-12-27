# Gloss browser extension

Built with [WXT](https://wxt.dev). The content UI and popup use Solid; the new
tab page uses React and shares its homepage with the web app through
`@gloss/dashboard`.

```
entrypoints/   content scripts, popup, new tab, offscreen page, message router
background/    what the background worker does: auth, library, settings, Curius
content-ui/    interface drawn on host pages, inside a shadow root
utils/         session, messaging, settings, backend URLs
```

## Running it

From the repository root:

```bash
bun run dev:ext           # Chrome, hot reload
bun run dev:ext:firefox
bun run build:ext:dev     # development build in .output/chrome-mv3-dev
```

`bun run build:ext` makes a release build, which always talks to production.
To load a build by hand, open `chrome://extensions`, turn on Developer mode and
choose **Load unpacked**.

See the [main README](../../README.md) for the extension's identity, store
packages and tests, and [STORE.md](STORE.md) for the store listings.

## How signing in works

People sign in on the web app, which keeps its session in `localStorage`. The
extension can't read that from its worker, so `web-bridge.content.ts` runs on
the web app's pages and hands the session to the background. Signing out in
either place signs out both.

- The session is kept in `storage.local`, and the 15-minute Convex token in
  `storage.session`, so both survive the browser stopping the worker.
- A 401 means signed out. Any other failure means unreachable, and keeps the
  session (`utils/session.ts`).
- Surfaces follow changes through `onAuthChange` (`utils/auth-state.ts`).

Every message goes through `utils/message-policy.ts`, which decides who may
send it. Pages can't obtain the token or sign anyone out.

## What leaves the browser

- Looking a page up sends the first four characters of its hash
  (`utils/page-lookup.ts`). The server answers with everything under that
  prefix, and the background keeps what belongs to the page. Never look up a
  page, or fetch something by a highlight's id, in a way that says more unless
  the person asked for it.
- Nothing is looked up while signed out, on sites where Gloss is off, or on
  private pages (`utils/private-page.ts`).
- Saving, highlighting, commenting and opening a thread do tell the server
  which page it is.
- When someone presses Connect Curius, `background/curius.ts` reads their Curius
  login and passes it to the server once. The server does the rest. The
  extension stores no part of it.
