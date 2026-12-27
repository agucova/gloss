# Gloss and Curius

How someone moves from Curius to Gloss, and how Gloss works while their friends
are still on Curius.

- **Launch**: everything here except the parts marked **Later**. New saves go to
  Curius too, on by default, with consent on the connect screen.
- **If saving is closed**: the same product without it, decided by the server
  setting `savingToCurius`. We need it if Curius ever stops taking saves, so both
  versions must be complete.
- **Later**: not being built.

**Frozen for launch, 2026-12-27.** Change it only for data loss, something shown to
more people than intended, or a false statement to the user. Everything else goes
under "After launch" in [BACKLOG.md](../BACKLOG.md).

Curius's owner has given permission, as reported by Gloss's owner.

## The model

There is one library and one save button. People never choose where something is
stored. They choose who can see it, and that decides where it goes.

| Audience in Gloss     | Who sees it                                   | Sent to Curius |
| --------------------- | --------------------------------------------- | -------------- |
| Only me               | You                                           | No             |
| Gloss friends         | Your Gloss friends                            | No             |
| Friends and Curius    | Gloss friends, and anyone who looks on Curius | Yes            |
| Anyone                | Everyone, on Gloss                            | No             |
| Anyone, and on Curius | Everyone, on both                             | Yes            |

A label always names Curius when a save goes there, and every audience that
includes Curius has a twin without it.

The two with Curius exist only for people who are connected and have said yes.
Their default then becomes the Curius twin of the one they had. Someone whose
default is "Only me" keeps it.

Every saved page and every highlight has its own audience, from the same list,
including "Only me". It keeps the one it was saved with until someone changes it.
The account's settings are defaults for new saves only. Changing a default never
makes anything older visible to more people. In settings:

> **Who can see pages you save** Gloss friends ▾
> Applies to pages you save from now on.
> _Change pages you've already saved_

"Change pages you've already saved" is a separate action. It asks for an audience,
then says exactly what will happen before doing it:

> **Show 214 saved pages to everyone?**
> 200 are now seen by your Gloss friends, and 14 only by you.
> [ Show 214 pages ] _Cancel_

> **Make 214 saved pages visible only to you?**
> Copies already on Curius stay there. You can delete them on Curius.
> [ Hide 214 pages ] _Cancel_

> **Let only your Gloss friends see 214 saved pages?**
> 200 are now seen by anyone, and 14 only by you.
> [ Change 214 pages ] _Cancel_

- Count only pages whose audience would change, and split the count by who sees
  them now, so pages kept to "Only me" are never revealed unnoticed.
- Show the Curius line whenever pages are being hidden from anyone who sees them now.
  Pages imported by earlier versions may have copies we can't count, so:
  - a known copy (`onCurius` above 0): the line above
  - `mayHaveCopies`: "Copies on Curius, if any, stay there. You can
    delete them on Curius."
  - otherwise: no line
- It never sends anything to Curius. Anything still waiting to go there is not
  sent if its page becomes "Only me".
- In the library, every page simply shows its own audience.
- When pages first get their own audience, each existing page keeps the one it has
  at that moment.

Signed-out visitors can read highlights on Curius, and we have found no privacy
setting there. So the copy says "anyone", never "your Curius friends".

In data: `visibility` is unchanged, plus a boolean `toCurius` on the item.
"Friends and Curius" is `friends` with `toCurius`, and "Anyone, and on Curius" is
`public` with `toCurius`. `public` alone never implies Curius.
Clients always send `toCurius` as true or false. The server must send to Curius
only on an explicit true, so a missing value can never publish anything.

**If saving is closed**, or for someone who turned it off, the audiences are Only
me, Gloss friends and Anyone, and everything stays in Gloss.

## How it connects

Gloss's server reads from and saves to Curius with the user's own login session.
The extension hands that session over when they press "Connect Curius". The server
uses it to show their name and counts, and keeps it only if they then press
"Connect and import". After that the browser isn't involved: an import finishes with it
closed, saves go out from any device, and friends' activity works on the website.

A session lasts about a year and renews with use. Logging out of Curius ends it.

The session gives full access to someone's Curius account, so:

- Before confirming, it is pending: used only for the name and counts, and deleted
  on cancel or after 15 minutes. So the button that starts this says what happens.
- The browser shows no prompt of its own when the extension reads the session, so
  our screens are the only place this is explained.

- It is encrypted at rest, with a key kept outside the database.
- It never goes back to any client, or into logs, exports or error reports.
- One server module uses it, for a fixed list of calls: read the account, the
  library, follows and friends' activity; add a save; remove something Gloss
  added.
- It is deleted on disconnect, on account deletion, and when Curius says it has
  ended. Deleting it does not log the user out of Curius in their browser.
- The server reads the account from the session itself, never from what a client
  says. One Curius account can be connected to one Gloss account at a time.
- The extension never sends a new session by itself. Reconnecting takes a press.
  The same verified account reconnects with no confirm screen, on the terms
  already agreed.

**Before anyone can connect:** the encryption and the deletions above must be built
and tested. The connect screen, settings and privacy policy all promise them.

Never send Curius the address of a page someone is merely reading. Friends'
highlights are matched on Gloss's server, against the copy already there. To
look a page up, the client sends only the first 4 hex characters of its
fingerprint, as `urlHashPrefix`, and keeps the exact matches itself. It never
sends the full hash or the address for a lookup. This covers
`highlights.getByUrl`, `bookmarks.getByUrl` and `curius.pageHighlights`.

Don't call this anonymous. Requests are tied to an account, and opening a thread
reveals its page.

## Connecting

Route: `/connect/curius`. Reached from the welcome page, settings, the popup and
the landing banner.

Offer it prominently only if the person followed a Curius link to get here, or
the extension has seen them signed in on curius.app. It reads the
`curius_has_session` marker on that page and makes no request. Everyone else
gets one last line on the welcome page: "Have a Curius library? Connect it any
time."

### States before confirming

| State        | Copy                                                                                                                                                         | Action            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| No extension | **Bring your Curius library.** The extension connects Gloss to your Curius account, so you'll need it first.                                                 | Get the extension |
| Start        | **Bring your Curius library.** Your pages and highlights come to Gloss, and your friends' highlights show up as you read. Your library there stays as it is. | Connect Curius    |
| Checking     | Looking for your Curius account…                                                                                                                             | Cancel            |
| Logged out   | **Log in to Curius.** It opens in a new tab. We'll carry on here once you're in.                                                                             | Open Curius       |
| Unreachable  | **Curius isn't answering.** Your library there is fine. Try again in a few minutes.                                                                          | Try again         |
| Changed      | **Gloss needs an update to read Curius.** Your library there is fine. Check back soon.                                                                       | Back to Gloss     |
| Taken        | **That Curius account is connected to another Gloss account.** Disconnect it there first, or switch account on Curius.                                       | Try again         |
| Expired      | **This took a while, so we stopped.** Nothing was kept.                                                                                                      | Connect Curius    |

Beside any button that sends `CURIUS_START` itself: "This shares your Curius login
with Gloss to find your account. We keep it only if you confirm on the next
screen, and then until you disconnect." Links to this page, such as those on the
welcome page and the landing banner, share nothing and don't carry it.

Nothing is contacted before that click. While the page is open, the extension
notices the login by itself, for up to 10 minutes.

### The confirm screen

> **Is this you?**
> Maya Okafor, @maya on Curius. _Not you? Switch account on Curius_
>
> **214** pages, **391** highlights, **12** to read
>
> **Who can see the pages and highlights you bring over**
> Gloss friends ▾
> This includes your tags and your own comments. Notes on pages stay private.
>
> **Gloss stays connected to your Curius until you disconnect.** Its server keeps
> your login session, encrypted, and never sees your password. It's used only to
> read your library and your friends' activity, to add what you save in Gloss
> and, when you ask, to remove what it added. Disconnecting deletes it.
>
> People who follow you on Curius can see that you're on Gloss, unless your profile
> is private.
>
> **New saves also go to your Curius** [on]
> Anyone can see them there. You can leave Curius out of any save.
>
> [ Connect and import ] _Cancel_

- The access paragraph and the switch are always visible, never behind a link.
  Pressing the button is the consent to both.
- The switch is on, and directly above the button.
- "Cancel" and "Switch account" both delete the pending session at once.
- If their default is Only me: "Your saves are set to Only me, so nothing goes
  there unless you choose."
- **If saving is closed**, there is no switch, the access paragraph says "only to
  read your library and your friends' activity", and under the button: "New saves
  stay in Gloss. Keep using Curius for anything you want there."
- Highlights can take longer to count. Leave them out until they arrive. The button
  works without them.
- The audience applies to every imported page and highlight: Only me, Gloss friends
  or Anyone. It starts at the narrower of the account's two defaults.
- If this Gloss account was connected to another Curius account: "You're
  connected as @old. Switch to @maya? What you've imported stays."

`confirmConnect` gets `sendNewSaves` only if the switch was shown. Missing means
"not asked", never "yes".

## Importing

After the button, go straight to the homepage. The import runs on the
server and finishes with the browser closed.

| State              | Popup and settings                                                                         |
| ------------------ | ------------------------------------------------------------------------------------------ |
| Running            | Bringing over your library: 80 of 214 pages                                                |
| Done               | **Your library is here.** 214 pages and 391 highlights.                                    |
| Done, some missing | **Your library is here, except 3 things.** _See what's missing_                            |
| Failed             | **The import stopped at 80 pages.** Those are in Gloss. Importing again picks up the rest. |

"See what's missing" lists each page with its reason. The import returns those
items, not only a count.

| Reason     | What it means                                                                                                    |
| ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `address`  | An address we couldn't read                                                                                      |
| `empty`    | An empty highlight                                                                                               |
| `tag`      | "We couldn't read one of its tags"                                                                               |
| `comment`  | "It has someone else's comment, or one we couldn't read"                                                         |
| `audience` | "More people can see this in Gloss than you chose for the import, so its Curius comments and tags weren't added" |

The homepage shows a running import as one line, and shows friends' Curius
activity before it finishes, so it is never empty.

Tags and the person's own comments come along. Comments keep their original dates
and take their highlight's audience, and nobody is notified. Tags take their
page's.

**An import never shows anything to more people than the audience chosen for it.**
A page or highlight may already be in Gloss with a wider audience, such as "Anyone"
when the import is "Only me". Its Curius comments and tags are then left behind and
listed as missing. If its audience is the same or narrower, they are added. The import
never changes the audience of something already in Gloss.

Notes on pages come along too, and only their owner ever sees them, whatever the
page's audience. So the rule above doesn't apply to them: a note is always added,
unless the page already has one in Gloss, which is never replaced. If notes ever
become shareable, every note imported before then must stay private until its
owner shares it.

The library shows a page's note to its owner, marked "Only you can see this".

Importing again is safe: pages match on address, highlights on Curius id, and anything edited in Gloss wins. Tags are added to pages imported
before, but never one the person has since removed. It is also how pages saved directly on Curius
come over. **Later:** pick those up automatically.

**Remove everything imported**, in settings: "This removes 214 pages and 391
highlights from Gloss, and any comments that came with them. Anything you've since
tagged, commented on or saved again stays. Your Curius library isn't touched."
Imported comments that were edited or answered also stay. Needs `importSource` and `importedAt`
on bookmarks as well as highlights.

## Friends who are still on Curius

### One stream

Curius and Gloss activity are mixed by time on the homepage and on pages. The
source is not shown on each item. It appears in an item's details ("From
Curius") and wherever it changes what you can do.

The server refreshes its copy when the user opens Gloss and it is older than 15
minutes. Keep what is there if that fails. Each copy is for that user alone, and
is deleted after 14 days without a refresh.

### Replying

A thread on a Curius highlight has no reply box. In its place: "Priya is on
Curius, so a reply here wouldn't reach them. _Open on Curius_ · _Invite to
Gloss_". Curius profiles carry no pronouns, so use "them".

**Later:** replying from Gloss. The call exists, but conversations would have to
come back too.

### Finding them on Gloss

The server reads each Curius account from its own session, so it can say who is
already here. Curius ids saved by earlier versions were never checked, and must
not be used.

The friends page gets a section, "People you follow on Curius", with those
already on Gloss first:

- **Already on Gloss**: "Priya Raman, @priyareads on Gloss. _Add friend_". Shown
  only if their Curius account is verified and the viewer may see their profile.
- **Everyone else**: "Lena Fischer, @lena on Curius. _Find on Gloss_ · _Invite_".
  - **Find on Gloss** searches by name, headed "Is one of these them?". Someone
    may be here without having connected Curius. Adding them from here records,
    privately for this user, that the two are the same person.
  - **Invite** copies: "I've moved my reading to Gloss. It brings your Curius
    library along: https://gloss.space/u/maya".

Never say that someone isn't on Gloss. A private profile looks the same as no
account. If a search finds nobody: "We couldn't find Lena by name. They may use another
name here, or have a private profile."

Follows go one way and Gloss friendships need both sides, so a match never
creates a friendship or sends a request by itself. The other person must accept.

### The same person in both places

A verified or privately linked friend is one person: one color, one name, one profile. If the same
words on the same page arrive from both, show the Gloss one, because it can be
replied to. Never merge people by name alone.

## When syncing stops

| Cause         | How we know                                                           | Shown after                                                       |
| ------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Login expired | Curius says the session has ended, confirmed a minute later           | At once                                                           |
| Unreachable   | Network error, timeout, 5xx or 429                                    | 24 hours; 2 hours and 3 failures if saves or removals are waiting |
| Changed       | A response we can't read, or 400, 403 or 404, 3 times over 30 minutes | At once after that                                                |

After "changed", stop and check once a day and after every release.

One line, in the popup and on the homepage:

| Cause         | Notice                                                                        | Link             |
| ------------- | ----------------------------------------------------------------------------- | ---------------- |
| Login expired | Syncing to Curius is paused. Your saves are safe in Gloss.                    | Log in to Curius |
| Unreachable   | Syncing to Curius is temporarily paused. It will resume by itself.            | Details          |
| Changed       | Syncing to Curius is paused until Gloss is updated. Your saves are safe here. | Details          |

With saves waiting:

| Cause         | Notice                                                                                |
| ------------- | ------------------------------------------------------------------------------------- |
| Login expired | Syncing to Curius is paused. 3 saves are waiting, safe in Gloss.                      |
| Unreachable   | Syncing to Curius is temporarily paused. 3 saves are safe in Gloss and will catch up. |

With removals waiting (`sync.removing` above 0), those come first, because the items
are still public:

| Cause         | Notice                                                                                                                      | Link             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| Login expired | 3 things you removed are still public on Curius. Log in and we'll remove them.                                              | Log in to Curius |
| Unreachable   | 3 things you removed are still public on Curius. We'll remove them as soon as we can.                                       | Details          |
| Changed       | 3 things you removed are still public on Curius, and Gloss can't remove them until it's updated. You can delete them there. | Open Curius      |

A removal starting to wait counts as a change of cause, so it shows even if an
earlier notice was dismissed. Settings keeps the same text while any are waiting.

- "Log in to Curius" opens `/connect/curius`, where one press logs in and hands
  over the new session. That needs the extension; without it, the page says so.
- "Details" opens
  `/settings#curius`, which says what is affected: "Friends' highlights from
  Curius may be out of date."

One more cause, `not_permitted`: Curius refuses our saves (`403` to a write).
Reading is unaffected and the user can't fix it. Stop sending, and show once:
"Curius isn't accepting saves from Gloss right now. Yours are safe here." Link:
Details.

- Dismissing hides it until the cause changes, or it recovers and stops again.
- Never on the page being read, and never a system notification.
- On recovery the line disappears. Nothing announces it.
- Settings keeps the status for as long as it lasts, with the time it began.

The server decides all of this, so every device shows the same thing.

The words come from `packages/curius/src/copy.ts`, exported as
`@gloss/curius/copy`, with no other imports. `pauseNotice({cause, waiting, removing})`
returns `{text, link: {label, href}}`.

## Settings

> **Curius**
> Connected as Maya Okafor, @maya. Up to date.
>
> New saves also go to Curius [on]
> Anyone can see them there.
>
> Import again · Remove everything imported · Disconnect
>
> Gloss keeps your Curius login session, encrypted, until you disconnect.

**Disconnect Curius?** "This deletes Gloss's access to your Curius account. Your
imported library stays in Gloss, and everything on Curius stays there. You'll
stop seeing friends who are only on Curius."
With items waiting, add: "3 saves that haven't reached Curius won't be sent."
With removals waiting, add, before that: "3 things you removed are still public on
Curius. If you disconnect, Gloss can't remove them. You can delete them there."
Deleting the Gloss account says the same.

Disconnecting deletes the session, the account details, the friends copy,
the person links and anything waiting, and others stop seeing the match.

## Saving to Curius

### Who has it on

`getConnectionStatus` returns `savingToCurius`, a setting we control without an
extension release. The sender runs only if it is true **and** this user said yes.
It never tries a write to find out whether it may.

New connections see the switch, already on. Someone who connected while saving was
closed is asked once, on the homepage: "New saves can go to your Curius too, where anyone can see
them. _Turn on_ · _No thanks_". Until they answer, nothing is sent.

Connections from earlier versions have no session, so they report `login` and show
that notice. They were never verified, so they do get the confirm screen.

Before `savingToCurius` is turned on: one save and one delete, supervised by the
user, have worked on their account; the store listings and privacy policy
describe it; and repeating a save is
known not to create a second copy.

### Saving

The popup shows the audience beside Save: "Friends and Curius ▾". On a page, the
popover keeps its two buttons and the audience is in the note panel, one click
away. The popup, the note panel and the library offer all five, for
pages and highlights alike. A choice applies to that item only.

The audience must be in view before saving, or in the first line of the
confirmation: "Saved. Friends and Curius ▾", changeable right there. Never show a
bare "Saved" for something about to go to Curius.
**Opening the popup saves the page.** For the first 30 seconds only its owner sees it,
in Gloss as well as on Curius, so there is time to undo
a save nobody meant to make. After that the page is shared as shown. The line under "Saved. Friends and Curius ▾" says so:

| When                                            | Line                                                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Any audience but "Only me"                      | Only you can see this for the first 30 seconds. Change it or undo before then.                                       |
| First save meant for Curius                     | Only you can see this for the first 30 seconds. Then it goes to your Curius too, where anyone can see it. _Turn off_ |
| Audience includes Curius, and syncing is paused | Only you can see this for the first 30 seconds. Syncing to Curius is paused.                                         |
| "Only me", or the 30 seconds are over           | No line, or the usual Curius status                                                                                  |

Show it only while the page has `held` and `held.until` is ahead, never from the
popup's own guess. A page saved by pressing a button isn't held in Gloss, so it must not carry
this line. Changing the audience during the hold doesn't end it early, except that "Only me"
ends it for good. If the last step fails, the page stays private.

Nothing is sent for 30 seconds after saving. Changing the audience or deleting within that time means it never reaches
Curius, which is what makes "You can leave Curius out of any save" true.

The first save meant for Curius says, once, where the save is confirmed: "Saved.
It's going to your Curius too, where anyone can see it. _Turn off_". Turning off
then also stops that
save. After that an item
says "Also on Curius" only in its own details. Until it has gone, they say "Waiting to go to
Curius".

A save never waits for Curius and never fails because of it.

Sent: pages and highlights saved in Gloss after the user said yes, with an
audience that includes Curius. Never sent: imports, older saves, notes, tags,
comments and pages marked read later. One exception, because it is a deliberate
choice: picking an audience with Curius for an older highlight made in Gloss
sends that one.

### Changing and deleting

Gloss can remove from Curius the highlights and pages it put there, and only
those. Curius saves the page along with every highlight, so sending a highlight
puts its page there too.

| What happens                                          | Result                                                                                                        |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Narrow the audience of something sent                 | "This is still on Curius. _Remove it there_"                                                                  |
| Delete a highlight Gloss sent                         | The button says **Delete from Gloss and Curius**. Undo covers both; Curius is asked only after undo expires.  |
| That was its last highlight there (`leftOnCurius`)    | "Its page is still on Curius. _Remove it there_"                                                              |
| Delete a page Gloss sent                              | **Delete**. Then, with `leftOnCurius`: "Deleted from Gloss. It's still on Curius. _Remove it there_"          |
| Delete a page that still has Gloss's highlights there | **Delete**. Then: "Deleted from Gloss. It's still on Curius, with your highlights."                           |
| Remove a page that has highlights there               | "Remove its highlights from Curius first."                                                                    |
| Delete something imported, or on Curius before        | **Delete**. Then: "Deleted from Gloss. It's still on Curius."                                                 |
| Remove something still waiting to go                  | It is cancelled, and never reaches Curius. If it was already on its way, Gloss takes it back once it arrives. |
| Turn sending off                                      | Nothing on Curius changes. Removals already asked for still go out, and new ones can still be asked for.      |
| Disconnect                                            | Nothing on Curius changes, and removals still waiting are dropped                                             |

- If the page itself is saved with an audience that includes Curius, deleting its
  last highlight offers nothing: the page is meant to be there. The server returns
  `leftOnCurius: null`.
- A page's button never says "and Curius", because deleting it in Gloss doesn't
  remove it there. That takes the second step.
- After "Remove it there", say "Removing it from Curius", not "Removed". Deleting a
  highlight says "Deleted from Gloss. Removing it from Curius."
- `curius.removing` is true from the moment someone asks. While `sync.state` is
  "ok", the item says "Removing it from Curius". Otherwise it says "Still public on
  Curius. We'll remove it as soon as we can", or for `login`, "Still public on
  Curius. Log in and we'll remove it."
- Gloss looks again right before removing a page. It leaves the page if the person
  has added something to it, favorited it or queued it to read there, or if Gloss
  can't read it fully. It then keeps saying "Still on Curius", with no link.
- Being able to remove things depends on being connected, not on sending being on.
  Someone who turns sending off because they regret it must still be able to take
  back what was sent. Only `savingToCurius` being false stops removals.
- Gloss removes a page without being asked in one case: its highlight was deleted
  or made private while it was being sent. It then takes back both.

While a copy stays on Curius after its audience no longer includes it, the item
keeps saying "Still on Curius" in its details, and beside any "Only me" mark. A
lock alone would suggest it is private everywhere. Decide this from `curius.state`,
never from `toCurius`: a page that only a highlight brought there is `sent` with
`toCurius` false.

Gloss deletes on Curius only what it created there. Before sending a page, check
`bookmark.getByUrl`; if it exists, record that Gloss did not create it.

### Sending

- One outbox, sent by the server. Each entry keeps the operation id it was first
  tried with. Curius accepts `{ownerId, id}` with each save, which should make
  repeats safe. **Unverified**, so also look for an existing copy before saving.
- Pages: `bookmark.create {url, submittedUrl, operation, title, snippet?}`.
  Highlights: `highlight.saveSnippet`, the same plus `text`, `rawText`,
  `contextBefore?`, `contextAfter?`. Leave out `position`: it is optional, and
  places text in a PDF.
- **Seen working on the real Curius, 2026-12-27:** saving a page, removing it again,
  and saving a highlight.
- Retry after 1, 5, 15 and 30 minutes, then hourly. At most 5 saves at once,
  then a 5 minute gap.
- Removals go first, with their own limit: 10, then a 1 minute gap. They still go
  out while saving is paused, and they never expire.
- After 3 days an item is not sent by itself, since a burst of old saves would
  look odd there: "6 older saves didn't make it to Curius. _Send them_ · _Leave
  them in Gloss_".
- Importing matches the ids of sent items, so they don't come back twice.

## Contract

Decided 2026-12-27. `backend` owns the server half, `shell` the extension half.

| Call                                      | Shape                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `curius.beginConnect`                     | action, called by the extension only: `{ session }` → `{ ok: true, reconnected: boolean } \| { error: "login" \| "unreachable" \| "taken" \| "changed" }`                                                                                                                                                                                     |
| `curius.getPending`                       | query → `null \| { name, handle, counts: { pages, toRead, highlights: number \| null }, expiresAt }`                                                                                                                                                                                                                                          |
| `curius.confirmConnect`                   | mutation `{ visibility, sendNewSaves? }`; starts the import. `sendNewSaves` is ignored while `savingToCurius` is false                                                                                                                                                                                                                        |
| `curius.cancelConnect`                    | mutation; deletes the pending session at once                                                                                                                                                                                                                                                                                                 |
| `curius.getConnectionStatus`              | adds `savingToCurius: boolean`, `sendNewSaves: boolean \| null`, `sync: { state, waiting: number, removing: number, since: number }`, `missing: { url, reason: "address" \| "empty" \| "tag" \| "comment" \| "audience" }[]` (at most 200), `importedCounts: { pages, highlights }`, `undoing: boolean`. Never anything of the session itself |
| `sync.state`                              | `"ok" \| "login" \| "unreachable" \| "changed" \| "not_permitted"`                                                                                                                                                                                                                                                                            |
| `curius.setSendNewSaves`                  | mutation `{ on }`; refused while `savingToCurius` is false                                                                                                                                                                                                                                                                                    |
| `curius.importAgain`, `curius.disconnect` | mutations, no args                                                                                                                                                                                                                                                                                                                            |
| `curius.undoImport`                       | mutation, no args; runs in batches                                                                                                                                                                                                                                                                                                            |
| `curius.following`                        | query → `null` while loading, else `{ people: { id, name, handle, glossUser: { _id, name, username, image } \| null }[] }`                                                                                                                                                                                                                    |
| `curius.linkPerson`                       | mutation `{ curiusPersonId, userId }`; private to the caller                                                                                                                                                                                                                                                                                  |
| `curius.personLinks`                      | the caller's own links                                                                                                                                                                                                                                                                                                                        |
| `curius.friendFeed`                       | items gain `authorId`, `authorHandle`                                                                                                                                                                                                                                                                                                         |
| `curius.removeCopy`                       | mutation `{ highlightId }`, `{ bookmarkId }` or `{ urlHash }`; refused unless Gloss made the copy, and for a page with highlights there. Returns `leftOnCurius`                                                                                                                                                                               |
| `curius.markFirstSendShown`               | mutation, no args; stored per user, so it shows once across devices                                                                                                                                                                                                                                                                           |
| `bookmarks.create`                        | `hold: true` saves the page as private for 30 seconds. Returns `held: { visibility, until }`, to its owner only                                                                                                                                                                                                                               |
| `bookmarks.audienceCounts`                | query → for `private`, `friends` and `public`: `{ pages, onCurius }`; plus `onCuriusIsMinimum`, `mayHaveCopies`, `changing`. `onCurius` leaves out pages that only a highlight brought there; `mayHaveCopies` covers them                                                                                                                     |
| `bookmarks.changeAudience`                | mutation `{ from: visibility[], to }`; large libraries finish in the background, shown by `changing`                                                                                                                                                                                                                                          |

`createdByGloss` means Gloss made the copy and can remove it. Deleting a highlight
or bookmark returns `leftOnCurius: { urlHash } | null`: a page Gloss put there
that can now be removed.

`glossUser` is filled only for a person whose own Curius account is verified and
whose Gloss profile the viewer may see. It never creates a friendship.

| Extension message                                                                 | Shape                                                                                                                                                     |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CURIUS_SEEN`                                                                     | whether this browser has seen a Curius login, from the marker only                                                                                        |
| `CURIUS_START`                                                                    | hands over the session and answers with `beginConnect`'s result, or opens Curius's login page and finishes by itself. The web page never sees the session |
| `CURIUS_CANCEL`                                                                   | stops waiting for a login                                                                                                                                 |
| `GET_USER_SETTINGS`                                                               | adds `savingToCurius`, `sendNewSaves`, `firstSendShown`, `curiusSync`                                                                                     |
| `CREATE_HIGHLIGHT`, `UPDATE_HIGHLIGHT`                                            | accept `visibility`, `toCurius`                                                                                                                           |
| `LOAD_HIGHLIGHTS`                                                                 | per own highlight: `toCurius`, `curius: { state: "none" \| "waiting" \| "sent", removing?: true, createdByGloss: boolean }`                               |
| `CURIUS_MARK_FIRST_SEND_SHOWN`, `CURIUS_SET_SEND_NEW_SAVES`, `CURIUS_REMOVE_COPY` | call the server functions above, for the page a person is reading                                                                                         |

`curiusSync` is `"ok" | "login" | "trouble" | null`, so that pages learn no more than
their messages need. It comes from `sync.state`: `unreachable`, `changed` and
`not_permitted` are all `trouble`, and `null` means not connected. If it is missing,
the page offers no removal, and says "Still public on Curius. We'll remove it as
soon as we can" for an item being removed.

Deleting is different, because the server removes a highlight's Curius copy whether
or not the page knows the state. So before confirming a delete, ask the server
again if `curiusSync` is missing. If it is still missing and Gloss made the copy,
the button says "Delete from Gloss and Curius", and afterwards: "Deleted from Gloss.
It may still be on Curius." It must never say only "Delete" when the copy may go too.

The page treats sending as off if any field it needs is missing or fails to load.
No UI offers an audience with Curius unless `savingToCurius && sendNewSaves`.

"Invite to Gloss" opens `/friends#curius` on the web app.

### Test overrides

`POST /api/_dev/curius`, available only where `ALLOW_DEV_MINT` is `true`, and 404
everywhere else. It applies to one user, so suites can run in parallel:

`{ email, savingToCurius?: boolean, timings?: { holdMs?, staleMs?, unreachableMs?, unreachableWaitingMs?, changedMs?, loginRecheckMs? } }`

The server applies them all, and ignores stored ones unless `ALLOW_DEV_MINT` is
on at that moment.

Tests need the server to call a fake Curius, and a cloud deployment can't reach
one on a developer's machine or a CI runner. **Proposed, for `backend` to
decide:** the dev deployment serves the fake itself, for `.test` users only.
However it is hosted:

- A `.test` user with no fake gets an error, never the real curius.app.
- The fake is used only where `ALLOW_DEV_MINT` is on. Otherwise a wrong setting
  could send real sessions to another host.

The fake server repeats the first result for a repeated operation id. That is
our assumption about Curius, so a passing scenario 14 does not prove it.

## Who builds what

| Owner        | Piece                                                                                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `backend`    | The session, the Curius module, import, friends' activity, matching, outbox, pause rules, the server calls above |
| `shell`      | Noticing the login, handing over the session, popup, copy file                                                   |
| `app-web`    | `/connect/curius`, welcome step, landing banner, library audience and delete wording, policy                     |
| `social-web` | Settings, friends section                                                                                        |
| `homepage`   | One stream, import line, paused line, one-time question                                                          |
| `highlights` | Thread without a reply box, audience list, first-send message, delete wording                                    |
| `e2e`        | The scenarios below                                                                                              |

If time runs short, cut "See what's missing" first (keep the count). Never cut
undo import, disconnect, or the confirm screen's wording.

## Acceptance scenarios

Against a fake Curius server. No test may contact the real one.

1. Connect while logged in: counts match and everything arrives, including the
   to-read pages the default list omits. Tags and the person's own
   comments come too, with their dates, and nobody is notified. A comment is never
   visible to more people than its highlight. Importing as "Only me" onto a page or
   highlight that is already public adds no comments or tags to it, and lists it as
   missing. Page notes always come over, and nobody but
   their owner ever sees them.
2. Connect while logged out: logging in on the Curius tab continues by itself.
3. Before "Connect Curius", no request reaches Curius and no session reaches our
   server. Cancelling, or 15 minutes without confirming, deletes the session, and
   nothing is imported or sent.

4. Close the browser during an import: it finishes, with no duplicates.
5. Import twice: nothing doubles. Remove everything imported: only untouched
   imports go.
6. With `savingToCurius` false, the product never writes to Curius and never
   mentions that it could.
7. Visiting a page makes neither the extension nor our server send Curius
   anything about it. The lookups it makes to Gloss carry `urlHashPrefix`, and
   never the address or the full hash.
8. Each pause cause shows its notice at its threshold and not before. Saving
   still works, dismissing lasts, and recovery clears it.
9. The session decides the account, whatever a client claims. One already
   connected to another Gloss account is refused. The same verified account
   reconnects without the confirm screen; a different one always gets it.

10. The session never appears in a response, a log line or a data export. The log
    part needs a unit test that captures console output; a browser test can't see it.
11. Disconnecting, and deleting the account, delete the session, the friends copy
    and the match. After disconnecting, imports remain.
12. "Already on Gloss" appears only for a verified Curius account whose profile the
    viewer may see. It never creates a friendship or a request, and never comes
    from an id saved by an earlier version.

With `savingToCurius` true:

13. Someone who connected while saving was closed is asked once, and nothing is
    sent before they answer.
14. Only "Friends and Curius" and "Anyone, and on Curius" are sent. "Anyone" isn't. Imports, older saves, notes,
    tags and read later never are. A repeated send, or a later import, doubles
    nothing.
15. Deleting a sent highlight asks Curius after undo expires, and not if undone.
    Deleting a page doesn't, and says it is still there; "Remove it there" does.
    An import is never removed, nor a page the person has added something to on
    Curius.
16. Save, then close the browser: it still goes out, once.
17. Items held over 3 days are not sent without a click.
18. Changing the audience, deleting, or turning sending off within 30 seconds of
    saving: nothing is ever sent.
19. Turning `savingToCurius` off stops sending at once and keeps every Gloss save.
20. Removing something while Curius is unreachable or logged out: it says it is still
    public, everywhere it appears, and goes once Curius is back. Disconnecting
    warns first. With sending turned off, sent items can still be removed.
21. A page saved as "Only me" is seen by nobody else, whatever the account's
    setting, and is never sent. Changing the default changes no saved page.
    Changing existing pages happens only through its own confirmed action, with the
    right count, and sends nothing to Curius.
22. A page saved by opening the popup: for 30 seconds a friend and a stranger can't
    see it anywhere, whatever its audience, and undoing in that time means nobody
    ever did. Afterwards its audience sees it.
