# Store listings

Text to paste into the Chrome Web Store and Firefox Add-ons (AMO), and what to
check before an upload. Keep it in step with `docs/legal/privacy-policy.md` and
`FIREFOX_DATA_COLLECTION` in `wxt.config.ts`.

## Shared

- **Name**: Gloss
- **Website**: https://gloss.space
- **Support email**: hello@gloss.space
- **Privacy policy**: https://gloss.space/privacy
- **License**: AGPL-3.0
- **Category**: Chrome "Tools"; Firefox "Bookmarks"

**Short description** (at most 132 characters)

> Highlight and save what you read on the web, and see what your friends
> highlighted on the same page.

**Description**

> Gloss is a quiet tool for people who read on the web.
>
> Select text on any page to highlight it. Your highlights are there when you
> come back. Save pages to read later, tag them, and find them again on your
> Gloss homepage.
>
> Add friends, and you'll see what they highlighted on the pages you both read,
> with room for a comment in the margin. What you save is for your friends unless
> you choose otherwise: only you, your friends, or anyone.
>
> Coming from Curius? Connect your account to bring your library over and keep
> seeing highlights by the people you follow there.
>
> - No ads, no tracking, and no selling of data
> - Turn Gloss off for any site, from the toolbar
> - Open source, under AGPL-3.0
>
> Gloss needs a free account.

## Chrome Web Store

Chrome is a first submission. A 0.2.0 draft was uploaded only to reserve the ID,
so the version submitted has to be higher. It is set in `package.json`.

**Single purpose**

> Gloss lets people highlight and save web pages, and shows the highlights they
> and their friends made on the page they are reading.

**Permission justifications**

| Permission                      | Text                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Host permission (all sites)     | People can highlight text on any website, so the content script that draws highlights has to run on the page they are reading, whichever it is. To find that page's highlights it sends the server a short code made from the address, not the address itself. The address is sent when the user highlights the page or saves it, which pressing the Gloss button does. In private windows, if the user allows the extension there, nothing is looked up or saved unless they highlight or save the page themselves. Gloss can be turned off for any site from the toolbar popup.                            |
| `storage`                       | Keeps the user signed in, and remembers their theme and the sites where they turned Gloss off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `offscreen`                     | A service worker cannot ask whether the browser uses a dark theme. A small offscreen page reads that one setting, so that the toolbar icon stays visible on dark toolbars.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `cookies` (optional permission) | Used only when someone presses "Connect Curius". Curius is another highlighting service, and Gloss can bring over a person's library from it. At that press Gloss reads one cookie, their Curius login on curius.app, and passes it to the Gloss server. Once they confirm the account, the server keeps the login, encrypted, until they disconnect Curius. It uses it to import their library, to show recent activity from the people they follow there, and, while "New saves also go to your Curius" is on, to save new non-private items there. No other cookies are read, and none before that press. |
| Remote code                     | No, I am not using remote code. All code is in the package.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

**Data use.** Select these, and nothing else:

| Category                            | Why                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Personally identifiable information | Name, email address and username of the Gloss account                                                                                                                                                                                                                                                                                                                                          |
| Authentication information          | The Gloss session. For people who connect Curius, also their Curius login, kept encrypted on our server until they disconnect, to import their library, show activity from people they follow, and save new non-private items there when that is on                                                                                                                                            |
| Web history                         | While signed in, a short code calculated from the address of each page opened is sent to look up highlights. This doesn't happen in private windows. Many addresses share each code, and our code doesn't store or log it. Addresses of pages the user saves, highlights or comments on are stored. Opening the notes on a highlight tells the server which highlight it is, and so which page |
| Website content                     | Text the user highlights, and the title and description of pages they save                                                                                                                                                                                                                                                                                                                     |

Tick all three certifications: data is not sold to third parties, not used for
unrelated purposes, and not used for creditworthiness or lending.

**Test instructions for reviewers**

> 1. Open https://gloss.space/login and sign in with Google, an email link or a passkey.
>    The extension signs in by itself. No payment or invitation is needed.
> 2. Open any article, for example a Wikipedia page, and select a sentence.
>    Choose Highlight in the small toolbar that appears.
> 3. Reload the page. The highlight is still there.
> 4. Click the Gloss icon. That saves the page, and Undo is beside "Saved." For
>    the first 30 seconds only you can see it. There you can also change who sees
>    it, tag it, or turn Gloss off for the site.
>
> The optional `cookies` permission is only requested when someone presses
> "Connect Curius" on https://gloss.space/connect/curius, which the popup's
> settings link to. That needs an account at curius.app. Everything else works
> without one.

**Images**

| Image              | Size                      | Needed     |
| ------------------ | ------------------------- | ---------- |
| Store icon         | 128 × 128 PNG             | Yes        |
| Screenshots, 1–5   | 1280 × 800 (or 640 × 400) | At least 1 |
| Small promo tile   | 440 × 280                 | Yes        |
| Marquee promo tile | 1400 × 560                | No         |

**Extension ID**: `hkbgoegikcjdlbffdclhgeppefbekjpo`. The store assigned it with
the first draft, and `CHROME_MANIFEST_KEY` in `wxt.config.ts` gives local and
test builds the same one. `EXTENSION_ORIGINS` must include
`chrome-extension://hkbgoegikcjdlbffdclhgeppefbekjpo` on each Convex deployment,
or signing in from the extension fails.

## Firefox Add-ons

https://addons.mozilla.org/en-US/firefox/addon/gloss-space/ has been public at
version 0.1.0 since 2026-08-26, so this is an update. Change on the listing:

- [ ] Support email to hello@gloss.space
- [ ] License from "All Rights Reserved" to AGPL-3.0
- [ ] Homepage, privacy policy and description, as above. Add to the description:
      "In Firefox, new tabs open your Gloss homepage." The Chrome package leaves
      that out.
- [ ] Icon, which is still a placeholder: 128 × 128 PNG
- [ ] Screenshots, of which there are none: 1280 × 800

**Release notes for 0.2.1**

> Gloss has been rebuilt, with a new design throughout.
>
> - More private: opening a page no longer sends its address to our server. The
>   extension sends a short code that many addresses share. In private windows it
>   looks nothing up.
> - Pages you save are now for your friends only, unless you choose another
>   audience in settings. If you want anyone to see them, please choose that
>   again. Pages you saved before keep their audience.
> - Pressing the Gloss button saves the page at once, with Undo. For the first 30
>   seconds only you can see it.
> - Comments open beside the text, or below it where there is no room.
> - Signing in on gloss.space now signs in the extension reliably.
> - You can bring your library over from Curius, and Gloss asks for access to
>   cookies for that alone.

**Notes to reviewer**

> The add-on is built from the attached sources, a monorepo. With Bun 1.3:
>
>     bun install --frozen-lockfile
>     bun run build:ext:firefox
>
> The result is in `apps/extension/.output/firefox-mv2`. `.env.production` holds
> public server addresses and no secrets.
>
> To test, sign in at https://gloss.space/login with Google, an email link or a passkey,
> then select text on any page.
>
> New permission: `cookies`. When a user presses "Connect Curius" on gloss.space,
> the add-on reads one cookie, their login on curius.app, and sends it to the
> Gloss server. The page says so next to the button. Once the user confirms the
> account, the server keeps the login, encrypted, until they disconnect Curius.
> It uses it to import their library, to show recent activity from the people
> they follow there, and, while "New saves also go to your Curius" is on, to save
> new non-private items there. If they don't confirm, it is deleted within 15
> minutes. This is covered by the declared `authenticationInfo` data collection.
> No other cookies are read, and none before that press.
>
> Contact: hello@gloss.space

## Screenshots

1280 × 800 PNG without transparency, for both stores, plus the 440 × 280 tile for
Chrome. Use an invented account, invented friends, an article of our own on an
`example.com` address, and initials instead of photos.

1. An article with your own highlight, friends' highlights and their comments
2. A comment thread beside the text
3. The popup on a saved page, with tags
4. The Gloss homepage
5. The same article in dark mode
