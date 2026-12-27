# Gloss

Highlight text on any web page and see what your friends marked on the pages you
both read. Gloss is a browser extension and web app, and an open-source successor
to Curius.

[gloss.space](https://gloss.space)

## What's here

```
apps/
  web/          React app and landing page, on Cloudflare Workers
  extension/    Browser extension for Chrome and Firefox (WXT)
convex/         Backend: schema, functions, HTTP routes, unit tests
packages/
  anchoring/    Finds and paints highlights on changing pages
  cli/          `gloss` command and MCP server, published as @gloss-space/cli
  config/       Shared TypeScript and build configuration
  curius/       Client for Curius, used to import libraries
  dashboard/    Homepage shared by the web app and the new tab page
  fonts/        Bundled typefaces
e2e/            Playwright tests for the web app, extension and CLI
```

The backend runs on [Convex](https://convex.dev) with
[Better Auth](https://www.better-auth.com). People sign in with a magic link, a
passkey, or Google and Apple where those are configured. The web app and new tab
page use React; the extension's popup and in-page interface use Solid.

## Getting started

You need [Bun](https://bun.sh) 1.3 or later, Node 22 and a free Convex account.

```bash
bun install
bunx convex dev    # creates a dev deployment and writes .env.local; keep it running
```

Copy `.env.example` to `.env` and fill in `VITE_CONVEX_URL` and
`VITE_CONVEX_SITE_URL` from `.env.local`. Then configure the deployment:

```bash
bunx convex env set BETTER_AUTH_SECRET "$(openssl rand -base64 32)"
bunx convex env set SITE_URL http://localhost:3001
bunx convex env set EXTENSION_ORIGINS chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo
bunx convex env set ALLOW_DEV_MINT true    # development only: sample data and tests
bun run convex:seed                        # optional sample data
```

Start everything with:

```bash
bun run dev        # backend watcher, web app on :3001, extension on :5555
```

`bun run dev:web` and `bun run dev:ext` start one half only.

## Configuration

### Client

Vite inlines these into the web app and extension at build time, so a packaged
extension keeps the backend it was built with.

| Variable               | Purpose                                       |
| ---------------------- | --------------------------------------------- |
| `VITE_CONVEX_URL`      | `https://<slug>.convex.cloud`, for functions  |
| `VITE_CONVEX_SITE_URL` | `https://<slug>.convex.site`, for HTTP routes |
| `VITE_WEB_URL`         | Web app address the extension links to        |

Development reads `.env`. Release builds read the committed `.env.production` and
ignore `VITE_*` values from your shell, so they always target production. To build
a release against something else, put the values in `.env.production.local`, or
pass them inline with `GLOSS_ENV_FROM_SHELL=true`.

### Backend

Set these on the deployment with `bunx convex env set`; they are not read from
`.env`.

| Variable                       | Required | Purpose                                          |
| ------------------------------ | -------- | ------------------------------------------------ |
| `BETTER_AUTH_SECRET`           | yes      | Signs sessions; at least 32 characters           |
| `SITE_URL`                     | yes      | Web app origin                                   |
| `EXTENSION_ORIGINS`            | yes      | Extension origins, separated by commas           |
| `RESEND_API_KEY`, `EMAIL_FROM` | no       | Magic-link email                                 |
| `GOOGLE_CLIENT_ID`, `_SECRET`  | no       | Google sign-in                                   |
| `APPLE_CLIENT_ID`, `_SECRET`   | no       | Apple sign-in                                    |
| `ALLOW_DEV_MINT`               | no       | Test endpoints. **Never set this in production** |

The login page only offers methods the deployment has configured.

## Testing

```bash
bun run test          # unit tests
bun run check-types
bun run lint
bun run e2e:web       # also e2e:extension and e2e:cli
```

End-to-end tests run against your Convex dev deployment, which must have the
current functions pushed and `ALLOW_DEV_MINT=true`. Each test creates its own
users and deletes them afterwards, so suites can run in parallel and need no
sample data. Install the browser once with `bunx playwright install chromium`.

In CI, the end-to-end jobs deploy a Convex preview. They are skipped, with a
notice, when the `CONVEX_DEPLOY_KEY` and `BETTER_AUTH_SECRET_CI` secrets are not
available, as on pull requests from forks.

## Releasing

Deploy the backend first, since clients rely on its functions.

```bash
bun run convex:deploy       # backend, to production
bun run deploy:web          # web app, to Cloudflare Workers
bun run zip:ext:store       # Chrome Web Store package
bun run zip:ext:firefox     # Firefox Add-ons package and its sources
```

### Extension identity

Signing in depends on the extension's origin being listed in the deployment's
`EXTENSION_ORIGINS`.

- **Chrome:** the ID is `hkbgoegikcjdlbffdclhgeppefbekjpo`, both from the Chrome
  Web Store and unpacked. The store issued the key behind it and holds the
  private half; the manifest's `key` is the public half. Changing `key` changes
  the ID of unpacked builds, which then cannot sign in.
- **Firefox:** each installation gets a random origin, which the backend accepts
  by its format, so nothing needs listing.

## Contributing

Issues and pull requests are welcome. [AGENTS.md](AGENTS.md) covers architecture
and code conventions, for people as well as coding assistants. A pre-commit hook
formats and lints staged files.

## License

Gloss is licensed under the [GNU Affero General Public License v3.0](LICENSE)
only.

The Literata and Instrument Sans typefaces in `packages/fonts` are not covered by
that license. They are under the SIL Open Font License 1.1, in the `LICENSE` beside
each.
