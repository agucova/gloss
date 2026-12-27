# Release runbook

Steps for the release that adds saving to Curius, an audience for each page, and
the new design. Run them in order, from the repository root, on the commit being
released. Production is `enchanted-moose-823`. The commands were tried on the dev
deployment only, except where it says otherwise.

What can't be undone: step 7, and anything already sent to Curius in step 9. The
backend is hard to roll back too, so read the end of step 4 before starting it.

If someone is abusing Gloss, go straight to
[Someone is abusing Gloss](#someone-is-abusing-gloss).

## 1. Prepare

- Every check in CI passes on this commit, and `bun run test` passes here.
- Write down the commit production runs now. Rolling back needs it.
- Have a second account ready, that is a friend of yours, for step 6.
- `wrangler` uses whichever Cloudflare account it is logged in to. If that isn't
  the one in `apps/web/wrangler.toml`, put `CLOUDFLARE_API_TOKEN` and
  `CLOUDFLARE_ACCOUNT_ID` in front of each web command below. Don't log in again.

Then back up the database:

```bash
bunx convex export --prod --path ~/gloss-before-release.zip
```

The file holds everyone's private data, and the old Curius tokens that step 7
removes. Keep it off shared drives. Step 10 deletes it.

**Undo:** nothing to undo.

## 2. Set the backend's environment

See what is there. This prints names only:

```bash
bunx convex env list --prod --names-only
```

| Variable                                   | Value                                                                                             |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `CURIUS_SESSION_KEYS`                      | New. `v1:` followed by 32 random bytes in base64                                                  |
| `ALLOW_DEV_MINT`                           | Must be absent. It opens the test and admin endpoints                                             |
| `SITE_URL`                                 | `https://gloss.space`, exactly. Passkeys are bound to it                                          |
| `EXTENSION_ORIGINS`                        | Must include `chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo`. Keep any origin already there |
| `BETTER_AUTH_SECRET`                       | Leave as it is. Changing it signs everyone out                                                    |
| `RESEND_API_KEY`, `EMAIL_FROM`             | Leave as they are. Without the first, nobody can sign in by email                                 |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Leave as they are, or set both to offer signing in with Google                                    |

Set the key only if it isn't in the list yet. A second one would make sessions
stored with the first unreadable:

```bash
printf 'v1:%s' "$(openssl rand -base64 32)" | bunx convex env set --prod CURIUS_SESSION_KEYS
```

Copy it from the dashboard into the password manager. Without it, everyone has to
connect Curius again.

**Undo:** set the previous value. Once people have connected Curius, never remove
`CURIUS_SESSION_KEYS`.

## 3. Check for admin accounts

The version now in production lets any account with the admin role impersonate,
list and delete users. This release takes those endpoints out of production. See
first whether any account has the role. This only reads, and prints counts:

```bash
bunx convex run --prod --component betterAuth --inline-query '
  const users = await ctx.db.query("user").collect();
  return {
    users: users.length,
    withRole: users.filter((u) => u.role && u.role !== "user").length,
    banned: users.filter((u) => u.banned).length,
  };'
```

`withRole` should be 0, since only the development seed gives out the role. If it
isn't, find out whose accounts they are before going on: they could have acted as
other people until now. Banned accounts still can't sign in after the release.

## 4. Deploy

Backend first, then the web app straight after:

```bash
bun run convex:deploy
bun run deploy:web
```

Go on to step 5 right away. Until its first commands are done, older items are
missing from or misplaced in lists, and people who never chose an audience still
save pages for anyone to see.

What to expect in between:

- The old web app's Curius pages fail, because functions they call are gone.
- The published Firefox extension keeps highlighting, bookmarks and comments. Its
  Curius connection and import stop working until people update. It never sends
  anything to Curius, as it doesn't ask to.
- Nothing goes to Curius at all: sending starts out `unavailable`.

The web app carries the consent text for Curius, which says that Gloss can remove
what it added. It has to be out before step 9.

Don't announce the release or invite people yet. Until Firefox Add-ons offers
0.2.1 (step 8), the install page leads to 0.1.0, which sends the address of every
page, even when signed out, while the new landing page describes 0.2.1. The new
extension signs in through the new web app, so the web app can't wait for it.

**Undo, web:** `bunx wrangler rollback` in `apps/web`.

**Undo, backend:** fix the problem and deploy again. Going back is a last resort,
and hasn't been tried. The old code can't be deployed as it was, because its
schema rejects rows with the new fields. It would take:

1. A separate checkout of the commit from step 1, with its own `bun install`.
2. `convex/schema.ts` and `convex/lib/validators.ts` from this release in it.
3. `bunx convex deploy --typecheck disable`. Importing from Curius won't work.

The old code doesn't know about each page's own audience, holds, bans or the
removed admin endpoints. **Pages kept private one by one would be shown to
whoever the account's setting allows**, and banned people's things would show
again. Restoring the backup instead loses everything saved since.

## 5. Migrate

Each command continues in the background after it returns. This lists what is
still running or has failed, and prints `[]` when all is done:

```bash
bunx convex run --prod --inline-query '
  const jobs = await ctx.db.system.query("_scheduled_functions").order("desc").take(1000);
  return jobs
    .filter((j) => j.name.startsWith("migrations") && j.state.kind !== "success")
    .map((j) => ({ name: j.name, state: j.state.kind }));'
```

All of these are safe to repeat. Start with the dates and a count:

```bash
bunx convex run --prod migrations:backfillSavedAt '{"table":"highlights"}'
bunx convex run --prod migrations:backfillSavedAt '{"table":"bookmarks"}'
bunx convex run --prod migrations:narrowSignupDefault '{"mode":"dryRun"}'
```

The last one changes nothing. It prints how many accounts there are, and how many
have "Anyone" for saved pages without having chosen it since this release. With
over 200 accounts it says `"done": false`, and the totals are in
`bunx convex logs --prod`. If they look right:

```bash
bunx convex run --prod migrations:narrowSignupDefault '{"mode":"apply"}'
bunx convex run --prod migrations:backfillBookmarkAudience
```

Wait until the list above is empty, then:

```bash
bunx convex run --prod migrations:recountUsers
```

| Migration                  | What it does                                                                                                   | Undo                                                                                                                 |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `backfillSavedAt`          | Fills in empty dates, which lists sort by                                                                      | Not needed                                                                                                           |
| `narrowSignupDefault`      | Signing up used to store "Anyone" for saved pages. Changes that to friends for future pages; saved ones stay   | `{"mode":"undo"}`, for accounts it changed whose owner hasn't chosen since. Pages saved in between stay with friends |
| `backfillBookmarkAudience` | Writes down the audience each saved page has already. Nobody sees more or less, even if a setting changes then | Not needed                                                                                                           |
| `recountUsers`             | Counts everyone's pages and highlights again                                                                   | Not needed. Run it again if counts ever look wrong                                                                   |

Someone who had wanted "Anyone" all along can't be told from the rest, and has to
choose it again in settings. Audiences chosen for Curius imports don't change.

Nothing else needs migrating. "For you" starts empty, so comments from before the
release never show there. Older highlights are found by their page's title only if
the page is saved too.

## 6. Check

- Sign in by email, and look at the message in a real mail app.
- Highlight a page with the extension, and see it in the library.
- Save a page, and see from the second account that a friend can see it.
- Make it private, and see from the second account that it is gone from the
  profile, the home page and search.
- Change the default audience in settings. Older pages keep the one they had.
- Both of these print 404:

  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' https://enchanted-moose-823.convex.site/api/auth/admin/list-users
  curl -s -o /dev/null -w '%{http_code}\n' -X POST https://enchanted-moose-823.convex.site/api/_dev/create-user
  ```

- `bunx convex logs --prod` shows no errors.

Don't go on until all of this works. The next step removes data.

## 7. Remove old data

**This can't be undone**, other than from the backup.

```bash
bunx convex run --prod migrations:scrubDeletedComments
bunx convex run --prod migrations:purgeCuriusTokens
```

The first removes the text of comments people had deleted. The second removes the
Curius tokens the old version stored; people connect again. Check with the list in
step 5 that both are done.

## 8. Publish the extension

The new extension needs the new backend, so submit it only now:

```bash
bun run zip:ext:store     # Chrome Web Store
bun run zip:ext:firefox   # Firefox Add-ons, with sources
```

Before submitting, open the built popup on a new page and check that it says only
you can see the page for the first 30 seconds. Without that, opening the popup
would share the page at once.

Submit to Firefox first, on the same day as step 4. Announce only once
https://addons.mozilla.org/firefox/addon/gloss-space/ shows 0.2.1 and you have
installed it from there and signed in. Submit to Chrome after the new privacy
policy is live, since the review compares the two.

**Undo:** stores don't take updates back from people who have them. Submit the
previous code with a higher version number. The old extension works with the new
backend, except for Curius.

## 9. Turn on saving to Curius

Saving and removing pages and highlights worked against the real Curius in a
supervised test on 2026-12-27, from the dev deployment and with one account. Since
then, removals first look at what is on Curius and go before saves. That was only
tried against a stand-in, so repeat it for real first: from the dev deployment,
save one page and one highlight, then remove both, and look on Curius each time.

Not tested there either: whether repeating a save under the same operation id is
safe, which matters when Curius's answer gets lost.

```bash
bunx convex run --prod curiusOutbox:control '{"writes":"on"}'
bunx convex run --prod curiusOutbox:controlStatus
```

Then connect your own account, save one page to both, and see it on Curius.

**Undo, or in an emergency:**

```bash
bunx convex run --prod curiusOutbox:control '{"writes":"paused"}'       # Stops saves, not removals
bunx convex run --prod curiusOutbox:control '{"writes":"unavailable"}'  # Stops saves and removals
bunx convex run --prod curiusOutbox:control '{"reads":"paused"}'        # Stops imports and friends too
```

With `paused`, removals people asked for still go out, because until then
something they want gone is public. With `unavailable`, waiting removals are kept,
and nobody can ask for new ones. What is on Curius already stays there.
`{"writes":"on"}` and `{"reads":"on"}` resume.

## 10. Afterwards

Once the release has settled, delete `~/gloss-before-release.zip`. After that, step
7 can't be undone at all.

In the next release, delete `highlights.listPublic`. It only keeps web pages opened
before this one from failing.

## Someone is abusing Gloss

Ban them by username or email, with a reason for your own records:

```bash
bunx convex run --prod moderation:ban '{"who":"their_username","reason":"Spam in comments"}'
```

It prints the account it found, so check that. At once:

- They are signed out everywhere, can't sign in, and their API keys stop working.
- Nobody else sees their profile, highlights, saved pages or comments. Nothing is
  deleted. They also disappear from their friends' lists.
- Nothing more is saved to their Curius. Copies already there stay, and removals
  they had asked for still go out. A save already on its way can still arrive.

They aren't told why: signing in just fails. They can sign up again with another
email address, which takes another ban.

**Undo:**

```bash
bunx convex run --prod moderation:unban '{"who":"their_username"}'
```

They can sign in again, and others see their things as before. They have to make
new API keys, and turn saving to Curius back on themselves.

Both commands are safe to repeat, and can't be called from the web app, the
extension or an API key.

## Replacing the Curius key

1. Set `CURIUS_SESSION_KEYS` to both keys, the new one last: `v1:<old>,v2:<new>`.
   The last one seals new sessions.
2. Seal the stored ones again: `bunx convex run --prod curiusSessions:resealAll`
3. When the dashboard's schedule shows that has finished, set it to `v2:<new>` alone.

**Undo:** keep both keys, with the one you want to use last, and run step 2 again.
Never remove a key while sessions are sealed with it.

## Known limits

- Pages imported from Curius before this release aren't counted as having a copy
  there until they are imported again.
- Undoing a Curius import doesn't remove bookmarks imported before this release.
- Disconnecting Curius drops removals that are still waiting.
- If Curius's answer to a save gets lost and the page is removed from Gloss before
  the retry, the copy on Curius can stay without Gloss knowing.
- Merging or removing tags covers at most 2,000 pages at once.
