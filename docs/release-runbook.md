# Release runbook

Steps for the release that adds saving to Curius, per-page privacy and page
titles. Run them in order from the repository root. Production is
`enchanted-moose-823`; everything here was tried on the dev deployment only.

Two steps can't be undone: `scrubDeletedComments` and `purgeCuriusTokens`. The
backend can't simply be rolled back either; see step 3.

## 1. Back up

```bash
bunx convex export --prod --path ~/gloss-before-release.zip
```

The file holds everyone's private data. Delete it once the release has settled.
It also contains the old Curius tokens that step 4 removes.

## 2. Set the backend's environment

Check what is there first (names only):

```bash
bunx convex env list --prod | cut -d= -f1
```

| Variable              | Value                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `CURIUS_SESSION_KEYS` | New. `v1:` followed by 32 random bytes in base64                                                  |
| `SITE_URL`            | `https://gloss.space`, exactly. Passkeys are bound to it                                          |
| `EXTENSION_ORIGINS`   | Must include `chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo`. Keep any origin already there |
| `ALLOW_DEV_MINT`      | Must be absent. It opens the test endpoints                                                       |

```bash
printf 'v1:%s' "$(openssl rand -base64 32)" | bunx convex env set --prod CURIUS_SESSION_KEYS
```

Keep a copy of the key in the password manager. Without it, stored Curius
sessions can't be read, and everyone has to connect again.

**Undo:** set the previous value. Don't remove `CURIUS_SESSION_KEYS` once
people have connected.

## 3. Deploy

Backend first, then the web app straight after:

```bash
bun run convex:deploy
bun run deploy:web
```

In between, the old web app's Curius pages fail, because functions they call are
gone. The already published Firefox extension keeps highlighting, bookmarks and
comments, but its Curius connection and import stop working until people update.
It never sends anything to Curius, as it doesn't ask to.

Nothing goes to Curius yet: writes start out `unavailable`.

**Undo, web:** `bunx wrangler rollback` in `apps/web`.

**Undo, backend:** fix forward where possible. Deploying the old code as it was
fails, because the old schema rejects rows with the new fields. If the old
functions are needed, check out the old `convex/` but keep the new
`convex/schema.ts`. Old functions know only the account's bookmarks setting, not
each page's own audience, so **pages kept private one by one would be shown to
whoever that setting allows**. Restoring the backup loses everything saved
since.

## 4. Migrate, once

```bash
bunx convex run --prod migrations:backfillSavedAt '{"table":"highlights"}'
bunx convex run --prod migrations:backfillSavedAt '{"table":"bookmarks"}'
bunx convex run --prod migrations:backfillBookmarkAudience
bunx convex run --prod migrations:recountUsers
bunx convex run --prod migrations:scrubDeletedComments
bunx convex run --prod migrations:purgeCuriusTokens
```

Each continues in the background; the dashboard's schedule shows when it is
done. Wait for `backfillBookmarkAudience` before starting `recountUsers`. Until `backfillSavedAt` finishes, older items are missing from or
misplaced in lists and feeds, so don't leave a gap after step 3.

| Migration                  | Undo                                                                                                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backfillSavedAt`          | Not needed. It only fills in empty dates                                                                                                                         |
| `backfillBookmarkAudience` | Not needed. It writes down the audience each saved page has already, from its owner's setting. Nobody sees more or less, even if a setting changes while it runs |
| `recountUsers`             | Not needed. Run it again if counts ever look wrong                                                                                                               |
| `scrubDeletedComments`     | None. Removes the text of comments people deleted                                                                                                                |
| `purgeCuriusTokens`        | None. People connect Curius again                                                                                                                                |

Retry-safe saves need no step: the new `clientCreates` table starts empty, and
old ids are deleted daily after 30 days. Page lookups and titles need no migration. Stored hashes are already right, and
older highlights borrow the title of their author's bookmark.

## 5. Check

- Sign in on the web app and in the extension, highlight a page, and see it in
  the library.
- Change who can see new saved pages in settings, and check that older pages
  keep the audience they had.
- Mark a bookmark private, and check from another account that it is gone from
  the profile, the feed and search.
- `bunx convex logs --prod` shows no errors.

## 6. Turn on saving to Curius

Only after a supervised save against the real Curius, which hasn't been done
yet.

```bash
bunx convex run --prod curiusOutbox:control '{"writes":"on"}'
```

**Undo, or in an emergency:**

```bash
bunx convex run --prod curiusOutbox:control '{"writes":"paused"}'       # Tells people it is paused
bunx convex run --prod curiusOutbox:control '{"writes":"unavailable"}'  # Hides it
bunx convex run --prod curiusOutbox:control '{"reads":"paused"}'        # Stops imports and friends too
```

This stops new saves. What is already on Curius stays there: people can remove
highlights Gloss put there, but not bookmarks. `{"reads":"on"}` resumes reads.

## Replacing the Curius key

1. Append a new key: `v1:<old>,v2:<new>`. The last one seals.
2. `bunx convex run --prod curiusSessions:resealAll`
3. When it has finished, remove `v1`.

**Undo:** before step 3, put the old value back only if nothing was sealed with
`v2`. Otherwise keep both keys.

## Known limits

- Pages imported from Curius before this release aren't counted as having a copy
  there until they are imported again.
- Undoing a Curius import doesn't remove bookmarks imported before this release.
