# Launch inventory

Audited 2026-12-27 by running every surface on the upgraded stack. Replaces the
2026-08-22 audit, whose P0/P1 items are fixed.

## Findings

**Social core**

- No UI calls `friendships.accept`, `reject`, `listPending` or `listSent`, so a
  friend request can never be accepted. There is also no way to find people.
- Profiles count bookmarks a viewer has no tab to open.

**Reliability**

- The web and extension e2e suites import `@gloss/db`, removed in the Convex
  migration, so neither has run since. CI has never run at all.
- Highlights are `<mark>` wrappers inserted into the host page's DOM, which
  hydration and re-renders destroy.
- Resend reports failures as a returned `error`, which the magic-link sender
  ignores: a failed email looks sent.

**Homepage (new tab + web dashboard)**

- "Read later" lists every bookmark rather than those tagged `to-read`.
- "+N more" is a relative link, dead inside the extension.
- Your own highlights never appear, search says "bookmarks" but covers more,
  and comment hits are dropped.
- Store builds omit the new tab page, so the popup needs a route to it.

**Web app**

- Mobile layout overflows horizontally from the header down.
- The passkey prompt covers content on every page.
- The landing demo is a visible placeholder; "Get the extension" ends at a
  closed-beta mailto.
- No account deletion or data export, though the Terms refer to both.

**Backend**

- `setUsername` validates nothing server-side: format, length or reserved words.
- `getUserTags` ignores `bookmarksVisibility`.
- Text, comment, tag and profile fields have no length limits.
- Feeds and CLI lists cannot page past the first batch.
- `cascadeDeleteUser` misses the Curius mapping and CLI auth tables.

**Release**

- `VITE_*` values exported by devenv or bun overrode `.env.production`, so
  release builds inlined the dev backend. Fixed.
- 273 dependency advisories, now 7, all in build-time parsers.

## Backend contract

UI work may rely on these before they land.

| Function                               | Shape                                                                                                                                                          |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `friendships.listPending` / `listSent` | existing                                                                                                                                                       |
| `friendships.accept` / `reject`        | `{ id }`, existing                                                                                                                                             |
| `friendships.cancelRequest`            | `{ id }`                                                                                                                                                       |
| `users.searchPeople`                   | `{ q }` → `{ _id, name, username, image, relationship, friendshipId }[]`; matches name/username prefix or exact email, never returns an email                  |
| `users.getByUsername`                  | adds `relationship`, `friendshipId`, `canViewBookmarks`                                                                                                        |
| `relationship`                         | `"self" \| "friends" \| "incoming" \| "outgoing" \| "none"`                                                                                                    |
| `bookmarks.listReadLater`              | `{ limit? }` → `{ items, total }`, `to-read` only                                                                                                              |
| `feed.home`                            | `{ limit? }` → `{ items, hasFriends }`; friends' highlights and bookmarks interleaved by time, `items[].kind` is `"highlight" \| "bookmark"`, each with `user` |
| `highlights.listMine`                  | existing, paginated                                                                                                                                            |
| `search.search`                        | results gain `user` and, for comments, `highlightText`                                                                                                         |
| `users.deleteAccount`                  | `{ confirmUsername }`                                                                                                                                          |
| `users.exportData`                     | action, no args → JSON of everything the user owns                                                                                                             |
| `POST /api/_dev/create-user`           | dev only: `{ email, name, username }`, idempotent; for isolated e2e users                                                                                      |

## Curius contract

See "Contract" in [docs/curius-experience.md](docs/curius-experience.md).

## After launch

- Change who can see several selected pages at once in the library. Use the
  Settings confirmation when more people would see them, and when narrowing, say
  that copies already on Curius stay there.
- Remove saved pages from Curius, once we know that saving returns the id its
  delete call needs.
- Drop the old extension ID from `EXTENSION_ORIGINS` in production.
