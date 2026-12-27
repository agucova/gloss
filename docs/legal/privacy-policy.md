# Gloss — Privacy Policy

**Effective date:** 2026-12-27
**Last updated:** 2026-12-27

Gloss ("we", "us", "our") operates the Gloss browser extension and the web
application at **https://gloss.space** (collectively, the "Service"). This
policy explains what information we collect, how we use it, and the choices you
have.

If you have questions, contact us at **hello@gloss.space**.

---

## 1. Summary

- Gloss lets you highlight text on webpages, save bookmarks, and optionally
  share those highlights with friends you add inside the Service.
- **While you are signed in, the extension asks our server about each page you
  open**, so it can show the highlights there. From version 0.2.1 it sends a
  short code calculated from the page's address, not the address itself. Our
  code does not store or log these codes, so we do **not** keep your browsing
  history. This does not happen in private windows, on local and
  private-network pages, or on sites where you turn Gloss off. Older versions
  send the address. See §4.
- **Pressing the Gloss button in your browser's toolbar saves the page you are
  on**, for the audience you chose for saved pages. You can undo it there. See
  §4.
- We store only what the Service needs to function: your account details, the
  highlights, bookmarks, and comments you create, and the addresses of the
  pages they are on.
- We do **not** sell your personal data, show you ads, or use your data to
  train machine-learning models.

## 2. Who we are

Gloss is an independent project operated by **Agustín Covarrubias**, an
individual based in Chile, as a personal project. There is no separate legal
entity behind the Service at this time. For data-protection purposes, the
operator acts as the data controller of the information described below.

Contact: **hello@gloss.space**.

## 3. Information we collect

We collect the following categories of information. We do **not** collect
information beyond what is listed here.

### 3.1 Account information

When you create an account, we collect:

- **Name**, **email address**, and (if you provide them) **profile image**,
  **username**, **bio**, **website**, and **social handles** (X/Twitter and
  GitHub).
- **Authentication material** handled by our auth provider
  ([Better-Auth](https://www.better-auth.com/)). Gloss does **not** offer
  email-and-password sign-in, so we never hold a password for your account.
  We store only what your chosen sign-in method requires:
  - **Magic link** — a one-time sign-in link is emailed to your address and
    expires after 10 minutes.
  - **Passkey** — the public key and credential identifier of each passkey
    you register. The private key never leaves your device.
  - **Sign in with Google** — if you choose it, Google shares your **name**,
    **email address**, and **profile picture** with us, along with an
    identifier for your Google account and the sign-in tokens Google issues.
    We use them to create your account, sign you in, and fill in your Gloss
    profile, which you can edit afterwards. We request no other Google data:
    Gloss cannot see your Gmail, Drive, Calendar, contacts, or anything else
    in your Google account. You can withdraw access at any time from your
    [Google Account](https://myaccount.google.com/connections).
- **Session records**: an opaque session token, its expiry, and the IP
  address and browser user-agent recorded when the session was created. These
  let you stay signed in and let us spot suspicious sign-ins.
- **Email verification status** and related verification tokens.

### 3.2 Content you create

- **Highlights**: the URL of the page, the highlighted text, position data
  (W3C Web Annotation selectors — range, text-position, text-quote — used to
  re-locate the highlight when you revisit the page), and your chosen
  visibility (`private`, `friends`, or `public`).
- **Bookmarks**: the URL, title, description, favicon, Open Graph image, and
  site name of pages you save.
- **Comments**: markdown text you write on highlights, including any
  @-mentions of other users.
- **Tags**: names and colors of tags you create to organize bookmarks.

### 3.3 Social graph

- **Friendships**: the user IDs of people you send, accept, or reject friend
  requests to/from, and the status of those requests.

### 3.4 Preferences

- Display and privacy settings: theme preference (light/dark/system),
  highlight display filter, comment display mode, and default visibility
  settings for your profile, highlights, and bookmarks.

### 3.5 Programmatic access

- **API keys** you create for the Gloss CLI / MCP server. We store a
  **cryptographic hash** of each key (not the key itself), along with its
  name, prefix, scope (`read` or `write`), and last-used timestamp.

### 3.6 Optional integrations

- **Curius**: only if you connect a [Curius](https://curius.app) account.

  **Gloss stores access to your Curius account.** When you press Connect, the
  extension passes your signed-in Curius session to our server, which keeps it
  encrypted. We never see your Curius password. A session gives the same access
  to your Curius account that you have when signed in. Curius does not limit
  what it can be used for; our own code does, as follows.

  _Before you confirm the account_, we use the session only to show you the
  account's name and how much is in its library. If you cancel or say it is not
  your account, we delete it. If you do neither, it is deleted within 15
  minutes.

  _After you confirm_, we keep it until you disconnect Curius, delete your Gloss
  account, or Curius ends the session, and use it only to:
  - import your library;
  - show you who you follow there and what they saved recently;
  - save new items to your Curius account, as described below, and, when
    you ask, remove what Gloss saved there.

  **What we store from Curius.** Your Curius user ID, handle, and display name;
  the pages, tags, highlights, and notes in your library, and your own comments
  on them, which become ordinary Gloss items marked as imported; the list of
  people you follow there; and a copy of their recent activity, **including their Curius names and
  handles, the pages they saved, and the text they highlighted**. Only you can
  see that copy. Each refresh replaces it, and it is deleted after 14 days without one.

  You choose who can see the pages and highlights you import. Anyone who can see
  a page can see its tags, and anyone who can see a highlight can see your
  comments on it. Notes on pages stay visible only to you. We do not import
  comments other people wrote.

  **Saving to Curius too.** Once you confirm, new saves in Gloss also go to
  your Curius account. This is on by default: the connect screen says so and
  shows the switch, and you can change it at any time in settings. **Anything
  saved to Curius is public there**, including to people who are not signed in.
  Items set to "Only me" or "Gloss friends" are never sent, and neither are
  your notes, comments, tags, reading list, imported items, or anything you
  saved before connecting, unless you choose to send an older page
  or highlight yourself. Curius's own terms and privacy practices apply to what is saved
  there.

  **Removing things from Curius.** Gloss can remove only pages and highlights
  that it saved there itself, while your Curius account is connected. You can
  turn off saving to Curius and still remove what was saved before. Deleting a
  highlight in Gloss also removes that copy. Deleting a page in Gloss does not
  remove it from Curius by itself; Gloss offers to do that separately. Removal
  is not immediate: a copy stays public until Curius has deleted it, which takes
  longer if Curius cannot be reached or your session there has ended. Gloss
  leaves a page alone if you have since added anything to it on Curius, and
  never removes anything you put there yourself.

  **Being found.** People who follow you on Curius and have connected it to
  Gloss can see that you are on Gloss, unless your Gloss profile is private.
  This does not make you friends or show them anything else.

  **Disconnecting** also deletes your Curius account details, the list of people
  you follow, the copy of their activity, and anything still waiting to be sent
  to Curius or removed from it.
  Items you imported stay in your Gloss library until you remove them, and items
  already on Curius stay there.

### 3.7 Automatically collected

- **Timestamps** associated with each record (creation, update,
  last-used).
- **Technical logs** generated by our hosting providers (see §6), including
  IP addresses and request metadata, for security, debugging, and abuse
  prevention. These logs are not combined with your content.

### 3.8 What we do **not** collect

- We do **not** store the addresses of pages you visit unless you highlight,
  save, or comment on them. Pressing the toolbar button saves a page; see §4. To look up highlights, we receive a short code
  for each page, or its address from older versions of the extension; see §4.
- We do **not** collect keystrokes, mouse movements, form contents, or page
  contents beyond the specific text you highlight.
- We do **not** use analytics, advertising, or cross-site tracking SDKs.
- We do **not** collect precise location data.

## 4. Browser extension permissions

The Gloss extension requests the following browser permissions. We use each one
only for the purpose described:

| Permission               | Browser                    | Why we need it                                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<all_urls>` (all sites) | Chrome, Firefox            | Runs Gloss on the page you are reading, so you can highlight on any website and see the highlights already there. We receive the text you highlight, the address, title, and description of pages you save, and a short code for each page you open while signed in, as described below. |
| `storage`                | Chrome, Firefox            | Keeps you signed in, and remembers your settings and the sites where you turned Gloss off. Your browser may sync those settings between your own devices.                                                                                                                                |
| `offscreen`              | Chrome                     | Opens a small hidden page that reads one setting, whether your browser uses a dark theme, so the toolbar icon stays visible.                                                                                                                                                             |
| `cookies`                | Chrome (optional), Firefox | Reads one cookie, your login on curius.app, and only after you press "Connect Curius". Chrome grants this permission at that press. Firefox grants it when you install Gloss, but we do not use it before then.                                                                          |

That is the complete list. The extension does not request `tabs`, `history`,
`bookmarks`, `webRequest`, or any other permission.

**The login cookie.** After you press "Connect Curius", the extension reads your
Curius login and sends it to our server, as described in §3.6. If you are not
logged in there, it waits up to 10 minutes for you to log in. It does not use
any other cookie. Separately, when you visit curius.app, the extension checks
whether that site has noted that someone is logged in, so it can offer to bring
your library over. That note is not a login, and it stays in your browser.

**Looking up highlights on the pages you open.** To show highlights on a page,
the extension has to ask our server whether there are any. While you are signed
in, when you open a page, or come back to it after a while, the extension sends a
short code calculated from the page's address. It does **not** send the address.
A very large number of possible addresses share each code, so the code alone
normally does not tell us which page you opened. Our server answers with the
highlights you may see under that code, and the extension keeps the ones for your
page.

- **This is not anonymous.** The request comes from your account. If you or your
  friends have highlighted a page with that code, someone with access to our
  server could guess that you were on it. We do learn which page it is when you
  save it, which includes pressing the toolbar button, highlight it, comment on it, or open the notes on a highlight.
- **What we do with the codes.** We use them to answer, and our code does not
  store them, log them, or build a history from them. Curius is not told which
  pages you open.
- **What we cannot rule out.** Convex, which runs our server, keeps short-lived
  technical logs. They record that a request was made, when, and whether it
  failed. They are not meant to contain what was asked, but an error message
  could include it.
- **When it does not happen.** The extension sends nothing while you are signed
  out, in private windows, on sites where you turned Gloss off, for pages on your own
  computer or a private network, recognized by their address, or for addresses
  that contain a username or password. An internal site on an ordinary public
  domain name cannot be recognized this way.
- **How to stop it.** Turn Gloss off for a site in the extension's popup, or sign
  out to stop it everywhere.
- **Older versions.** All of this applies from version 0.2.1. Earlier versions,
  such as 0.1.0 for Firefox, send the page's full address instead of a code, and
  also do so when you are signed out, in private windows, and on local and private-network pages. Our
  code does not store or log those addresses either. If you connected Curius in
  an older version, it also asks Curius about each page you open. Turning Gloss
  off for a site stops this there. Update the extension to stop it everywhere.

**Saving with the toolbar button.** From version 0.2.1, pressing the Gloss button
in your browser's toolbar while you are signed in saves the page you are on, with
its address, title, description, site name, and links to its images. For the first
30 seconds only you can see it, so you can undo it. After that it is shared with
the audience shown, which comes from your settings. In new accounts that is your
Gloss friends. Pages you save by
pressing "Save page" are shared at once, except in private windows and on private
networks, where they start out visible only to you.

Nothing is saved this way while you are signed out, on sites where you turned
Gloss off, in private windows, on your own computer or a private network, or if
you saved the page before.

**Private windows.** In private windows, where Gloss runs only if you allow it, it
does not look up pages, load your friends' activity, or save anything by itself.
If you highlight or save something there, it is stored in your account, and only
you can see it unless you choose otherwise. This applies from version 0.2.1.

The extension does **not** send us the content of pages you visit. Apart from the
lookups above, it sends us page information only when you save a page, highlight,
or comment.

## 5. How we use your information

We use the information above to:

- Provide core Service functionality: create, store, display, search, and
  synchronize your highlights, bookmarks, comments, and tags across your
  devices.
- Render friends' highlights on pages you visit, when they have shared them
  with you.
- Authenticate you and secure your account.
- Email you a sign-in link when you ask for one, and contact you about your
  account when something needs your attention (service or security notices).
- Prevent abuse, debug issues, and enforce our Terms of Service.
- Comply with legal obligations.

We do **not** use your content to train machine-learning or AI models, and we
do **not** use it for advertising.

### Limited use of the data the extension handles

- We do **not** sell your data to third parties.
- We do **not** use or transfer your data for any purpose unrelated to the
  Service's single purpose — letting you highlight webpages, save bookmarks,
  and share those with friends you add.
- We do **not** use or transfer your data to determine creditworthiness or
  for lending purposes.

The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

Gloss's use and transfer of information received from Google APIs to any other
app will adhere to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements.

## 6. Who we share it with

We share information only with service providers we rely on to run the
Service, and only to the extent needed. Current subprocessors:

| Provider                                           | Purpose                                                                                                                                                                 | Location            |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| **Convex** ([convex.dev](https://www.convex.dev/)) | Backend, database, and serverless functions. Authentication runs here too, as a self-hosted Better-Auth component.                                                      | United States       |
| **Cloudflare**                                     | Web hosting (Workers) and DNS for `gloss.space`                                                                                                                         | Global edge network |
| **Resend**                                         | Sending magic-link sign-in emails. Receives your email address and the link.                                                                                            | United States       |
| **Google**                                         | Only if you choose "Continue with Google": confirms who you are and shares the details listed in §3.1.                                                                  | United States       |
| **Curius** ([curius.app](https://curius.app))      | Only if you connect a Curius account: our server uses your Curius session to read your library and your friends' activity, and to save new items, as described in §3.6. | United States       |

Fonts, icons, and every other asset ship inside the extension and the web
app themselves. Neither contacts a font host, analytics endpoint, or
advertising network. Site icons on bookmarks and profile pictures are loaded
from wherever they are hosted, so those sites see a request for the image.

If our list of subprocessors changes, we will update this page. We do not
sell, rent, or trade your personal information, and we do not transfer it to
anyone for purposes unrelated to running the Service.

We may disclose information if required by law, to respond to valid legal
process, or to protect the rights, property, or safety of Gloss, our users,
or the public.

## 7. Visibility controls

You control who sees what you save. Each highlight and each bookmark has its own
visibility, which starts from your default in settings:

- **Private** ("Only me") — visible only to you.
- **Friends** ("Gloss friends") — visible to users whose friend requests you have accepted.
- **Public** ("Anyone") — visible to anyone, including people without a Gloss account.
  Public highlights can appear on your profile and on the Gloss home page.

You can change the visibility of any item from your library. Changing it to
"private" removes the item from friends' and public views going forward, but
cached copies in other users' browsers may persist briefly until their next
sync.

## 8. Data retention

- We keep your account and content for as long as your account is active.
- Deleting a highlight, bookmark, or tag erases the record, and any comments
  and @-mentions attached to that highlight, from the database.
- Deleting a comment marks it deleted and drops its @-mentions, so it stops
  being served to anyone. The comment row itself stays in the database until
  the parent highlight is deleted or you close your account.
- You can delete your account from **Settings**. That erases your profile,
  highlights (and the comments on them), bookmarks, tags, friendships, API
  keys, and stored Curius session. If you cannot sign in, email
  **hello@gloss.space** from the address on the account and we will do it
  within **30 days**. Comments you left on other people's highlights are marked
  deleted and stop being served, so the surrounding thread stays readable;
  they are erased when that highlight is deleted.
- Backups and operational logs may retain residual data for up to **90 days**
  before being overwritten.

## 9. Security

- All traffic between your browser and our servers is encrypted in transit
  with TLS.
- API keys are stored as cryptographic hashes; we cannot recover a lost key.
- There are no passwords to steal: Gloss authenticates with magic links,
  passkeys, and Google sign-in only.
- Sensitive actions — sign-in emails, friend requests, comments, highlight
  creation, username changes, and CLI authorization — are rate-limited.
- Access to production systems is limited to the people who need it.
- If you connect Curius, your Curius session is encrypted before it is stored,
  with a key that is kept outside the database.

No system is perfectly secure. If we become aware of a security breach that
affects your personal data, we will notify you as required by applicable law.

## 10. Your rights

Depending on where you live, you may have rights over your personal data,
including the right to:

- **Access** the data we hold about you.
- **Correct** inaccurate data.
- **Delete** your data (the "right to be forgotten").
- **Export** your data in a portable format.
- **Object to** or **restrict** certain processing.
- **Withdraw consent** where processing is based on consent.
- **Lodge a complaint** with your local data-protection authority.

You can exercise most of these yourself. Your profile, highlights, bookmarks,
and tags are editable in the app, and **Settings** lets you download everything
in your account as JSON or delete the account. For anything else, email
**hello@gloss.space** and we will respond within 30 days.

### California residents (CCPA/CPRA)

We do not sell or "share" personal information as those terms are defined
under California law.

### EEA / UK residents (GDPR / UK GDPR)

Our legal bases for processing are: **performance of a contract** (providing
the Service you signed up for), **legitimate interests** (security, abuse
prevention, product improvement), **consent** (optional integrations like
Google sign-in and Curius import), and **legal obligations**.

If you are in the EEA or UK, our international transfers to US-based
subprocessors rely on Standard Contractual Clauses and equivalent safeguards
where required by applicable law.

## 11. Children

Gloss is not directed to children under **13** (or the equivalent minimum
age in your jurisdiction). We do not knowingly collect personal information
from children. If you believe a child has given us personal information,
contact us and we will delete it.

## 12. Changes to this policy

We may update this policy from time to time. When we do, we will update the
"Last updated" date above and, for material changes, notify you by email or
in-product before the change takes effect.

## 13. Contact

Questions, privacy requests, or security reports: **hello@gloss.space**.
