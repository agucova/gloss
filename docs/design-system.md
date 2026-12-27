# Design system

Gloss looks like a book with notes in its margins. The page is on the left, and
whoever marked it is beside it on the right. Most of the screen is plain text on
paper. Strong color means one of three things: your own highlight, a friend's
underline, or something new.

This document is the source of truth for how Gloss looks and behaves. For who can see
what, and every sentence about Curius, follow
[curius-experience.md](./curius-experience.md).

Status: the shared layer, header, user menu and popup are built. The other screens are being redone.

## Rules

1. One thing leads on each screen. It is the only large text.
2. Yellow is for your own highlights, and for a mention of you. Nothing else.
3. A person is shown by face and name. Color only links a face to its underline.
4. Never cover the highlighted words, and never cover the page's text with a marker.
5. Say who can see something wherever it is saved.
6. Anything that can be undone happens at once, with Undo. Ask first only when many
   pages change, more people will see something, or it can't be undone.

## Tokens

Values are light, then dark. The ratio is against `--bg` unless noted.

| Token        | Light     | Dark      | Use                                    | Contrast         |
| ------------ | --------- | --------- | -------------------------------------- | ---------------- |
| `--bg`       | `#faf8f2` | `#1a1816` | Page                                   |                  |
| `--lift`     | `#fffefa` | `#24211e` | Popup, thread, menu, dialog            |                  |
| `--wash`     | `#f0ece1` | `#2b2824` | Notices, tags, selected rows           |                  |
| `--ink`      | `#29251f` | `#ebe4d8` | Text                                   | 14.3, 14.0       |
| `--soft`     | `#696157` | `#aca294` | Details                                | 5.7, 7.0         |
| `--act`      | `#7a4b00` | `#ebc46a` | Links, "new" marks, switches           | 7.0, 10.7        |
| `--on-act`   | `#ffffff` | `#1a1816` | Text on `--act`                        | 7.4, 10.7 on it  |
| `--press`    | `#29251f` | `#ebe4d8` | Main button                            |                  |
| `--on-press` | `#fffefa` | `#1a1816` | Text on `--press`                      | 15.1, 14.0 on it |
| `--own`      | `#ffe27a` | `#e6c85f` | Your highlight                         |                  |
| `--on-own`   | `#211c0c` | `#211c0c` | Text on `--own`                        | 13.3, 10.4 on it |
| `--bad`      | `#b3261e` | `#ff9d94` | Errors, deleting                       | 6.5, 8.0 on lift |
| `--field`    | `#8f8676` | `#7d7468` | Border of inputs, checkboxes, switches | 3.4, 3.9         |
| `--edge`     | `#c9c1b0` | `#544d44` | Border of panels and secondary buttons | Decoration only  |
| `--rule`     | `#e3ddcf` | `#38332d` | Lines between items                    | Decoration only  |

The prototype draws inputs with `--edge`, which is too faint to find them by
(1.7 to 1). Build them with `--field`.

### People

Ten colors. Each has a value for Gloss's own light and dark screens, and one for
web pages.

| Color  | Light     | Dark      | On web pages |
| ------ | --------- | --------- | ------------ |
| orange | `#c2410c` | `#ff9a66` | `#c94e0c`    |
| blue   | `#1d5fc2` | `#85b2ff` | `#3077dc`    |
| green  | `#177a3d` | `#72cf95` | `#2a914b`    |
| teal   | `#0b7285` | `#5cc8dc` | `#008aa3`    |
| pink   | `#b81d62` | `#ff8fbd` | `#d03275`    |
| olive  | `#7a5a00` | `#dcb84a` | `#967600`    |
| purple | `#8427a8` | `#d99bf2` | `#a948c5`    |
| moss   | `#4b6b12` | `#aecf62` | `#678811`    |
| indigo | `#5a4bc4` | `#b0a5ff` | `#7361e4`    |
| brown  | `#8a4b2a` | `#e0a583` | `#9d6f48`    |

You are `#6b5a1c` and `#e3c565`, used only for the ring around your own face.

The web page set exists because Gloss can't reliably tell whether a site is light or
dark. Each of those colors measures at least 3.7 to 1 on white, cream, near-black and
black, and at least 3.1 on your yellow, so one set works everywhere.

**One function chooses the color.** Today there are three, and they disagree:
`person-tint.ts` uses the person's ID and 8 hues, `highlight-style.ts` uses their
_name_ and 12, and `avatar.tsx` uses their name and 8 others. Replace all three with
`personColor(id)`. Use the Gloss user ID, or `curius:<id>` for someone only on Curius.
When someone is matched on both, use the Gloss ID. If two people on the same page get
the same color, move one along, as `distinctHues` does now.

Colors repeat after ten people, so a color is never the only sign of who it is.

## Type

| Role               | Font            | Size, line   | Weight |
| ------------------ | --------------- | ------------ | ------ |
| The one lead       | Literata        | 36px, 1.12   | 500    |
| Screen title       | Literata        | 32px, 1.14   | 500    |
| Dialog title       | Literata        | 21px, 1.28   | 500    |
| Page title in list | Literata        | 20px, 1.3    | 500    |
| Library row title  | Literata        | 16.5px, 1.35 | 500    |
| Lead passage       | Literata        | 20px, 1.6    | 400    |
| Passage            | Literata        | 17px, 1.62   | 400    |
| Passage in a row   | Literata        | 15px, 1.5    | 400    |
| Controls, body     | Instrument Sans | 15px, 1.5    | 400    |
| Comments           | Instrument Sans | 14.5px, 1.45 | 400    |
| Section label      | Instrument Sans | 14px, 1.3    | 600    |
| Details            | Instrument Sans | 13px, 1.4    | 400    |

Nothing is smaller than 13px, except initials inside a face and letters inside a site
icon. Emphasis in interface text is 600. Section labels are in sentence case, never
spaced capitals. Use Literata for things people read, and Instrument Sans for things
people operate.

Text inputs are 16px on touch screens, or iOS zooms the page when one is focused.

### Font licenses

Both fonts are under the **SIL Open Font License 1.1**, which allows them to be
bundled and redistributed in a public repository, including one under the AGPL. The
fonts stay under the OFL; the AGPL doesn't apply to them.

- Literata: copyright 2017 The Literata Project Authors
- Instrument Sans: copyright 2022 The Instrument Sans Project Authors

Checked in the `OFL.txt` of each family in `google/fonts`, and in the `LICENSE`
inside `@fontsource-variable/literata` and `@fontsource-variable/instrument-sans`.

**Keep each `LICENSE` file beside its font files**, in the repository and in the built
extension. The license requires it. Don't sell the fonts on their own.

Satoshi and Gambarino, which Gloss used before, are gone. Their license, from
Fontshare, forbids putting the files in a repository, and this one is public. They
are still in its git history.

The Latin files are 59 KB (Literata), 60 KB (its italic) and 29 KB (Instrument Sans),
one variable file each. Also include `latin-ext`, for names such as Łukasz. Other
scripts fall back to Georgia and the system font. Never load a font from another
server: on web pages that would reveal what someone is reading.

## Spacing, shape and depth

- Space in steps of 4, 8, 12, 16, 24, 34 and 52px. Small steps are inside an item, and
  24 and up are between items.
- Content is at most 1120px wide, with 28px at the sides (20px on phones). Passages
  stay under about 68 characters a line.
- Home: main column plus 272px. Library: 176px of tags plus the list. Passage and
  margin: the text plus 196px.
- Corners: 4px on controls, 6px on menus, 7 to 10px on panels and dialogs. Only faces,
  the search field, switches and the corner count are round.
- Only things that float have a shadow. In a list, separate items with space or a
  1px line, never boxes.
- Breakpoints: at 920px side columns move into the page. At 760px rows stack.

## Components

"Quiet" means shown on hover or focus, and always visible on touch screens.

| Component     | Default                                    | Hover            | Focus   | Other states                                                                |
| ------------- | ------------------------------------------ | ---------------- | ------- | --------------------------------------------------------------------------- |
| Main button   | `--press`, 40px high. At most one per view | Slightly lighter | Outline | Busy: keeps its width, label changes. Disabled: 50%, with the reason nearby |
| Second button | `--edge` border                            | `--wash`         | Outline | On: `--ink` border, 600                                                     |
| Text button   | `--act`, underlined                        | Thicker line     | Outline | Disabled                                                                    |
| Icon button   | 34px, 44px on touch. Always has a label    | `--wash`         | Outline | On: filled icon                                                             |
| Text field    | `--field` border                           | Darker border    | Outline | Error: `--bad` border and a sentence below. Disabled                        |
| Switch        | `--field` track                            |                  | Outline | On: `--act`. The label says what is on                                      |
| Menu          | `--lift`, opens where there's room         | Row in `--wash`  | Row     | Current choice has a check. Deleting is last, in `--bad`                    |
| Audience      | The audience's name and an arrow           | `--wash`         | Outline | See below                                                                   |
| Face          | Photo, or initials                         | Name             | Outline | Stacked, up to 4 then "+3"                                                  |
| Tag           | `--wash`                                   | Darker           | Outline | In a field: with a remove button                                            |
| Library row   | Site icon, title, details, one passage     | Checkbox, "More" | Same    | Selected: `--wash`. Private: lock. Unread later: bookmark                   |
| Passage       | Yours filled, a friend's underlined        | Stronger         | Outline | Page changed: "Not found on the page now"                                   |
| Thread        | See "Threads"                              |                  |         | New, folded, sending, not sent, edited, deleted, from Curius                |
| Message       | One line at the bottom, 6 seconds          | Stays            | Stays   | With Undo. After a save: with the audience, 9 seconds                       |
| Notice        | `--wash`, full width, above the content    |                  |         | Has one action, and can be dismissed                                        |
| Dialog        | A question, what will happen, two buttons  |                  | Is held | The button repeats the action: "Hide 200 pages", never "OK"                 |

Every list also needs **loading** (grey lines the shape of the content, after 200ms),
**empty** (one sentence and one action), **error** (what failed and "Try again"), and
**offline** (what's saved here is shown, and new saves say they're waiting).

A message must not cover the selection bar. Put it above the bar when both are shown.

### Faces

- Sizes: 16, 20, 24, 32, 48 and 80px.
- A 2px ring in the person's color, separated from the photo by 1 to 2px of background.
- **Most people have no photo at first, so initials are the normal case.** Fill: their
  color at 16% over the background. Letters: their color at 82% mixed with `--ink`,
  600, at 40% of the face's size. This measures at least 4.8 to 1 for all ten colors in
  both themes. Below 20px, use one letter.
- Initials are the first letter of the first and last words. One-word names use the
  first two letters. Count characters, not bytes, so names in any script work.
- If a photo fails to load, show the initials.
- The name is always beside the face or in its label. Don't announce it twice.

### Who can see it

One list, in the same order everywhere: Only me, Gloss friends, Friends and Curius,
Anyone, "Anyone, and on Curius". Without saving to Curius it's the first, second and
fourth.

- Opening the popup saves the page. The first line is "Saved. Friends and Curius ▾", with
  Undo, and the menu opens there. Below it: "Only you can see this for the first 30
  seconds. Change it or undo before then." The Curius document has the other versions, and
  the server says when the 30 seconds end.
- Nothing is saved by itself when signed out, where Gloss is off, in a private window, on
  a private network, or if the person's settings can't be checked. "Save page" is there.
- Undo says "Not saved." Deleting a page saved earlier says "Deleted from Gloss."
- A library row shows a lock only for "Only me", with those words for screen readers.
  If a copy is still on Curius, "Still on Curius" is written beside the lock.
- Taking a page off Curius is a second step. Its button says "Delete", never "and
  Curius". The message then says "Deleted from Gloss. It's still on Curius." with
  "Remove it there", only if Gloss put it there and none of its highlights are left
  there. Pressing it says "Removing it from Curius", never "Removed".
- To change one page: More, then "Who can see it". For several: the selection bar,
  then a dialog with exact counts.
- In settings, defaults say "Applies to pages you save from now on."

## Screens

| Screen   | Leads                        | Then                                              | To the side             |
| -------- | ---------------------------- | ------------------------------------------------- | ----------------------- |
| Popup    | "Saved." and its audience    | Title, tags, read later                           | Which friends were here |
| Home     | The page most friends marked | Other pages, one passage each                     | For you, to read        |
| Library  | Titles                       | Your highlight in each row, "2 more" for the rest | Tags                    |
| To read  | Titles                       | The passage most friends marked, with their face  | Tags                    |
| Search   | Passages, lined up           | Pages, with the matches marked                    |                         |
| A friend | Who they are                 | What they marked, newest first                    |                         |
| People   | A request, if any            | Friends, with the last thing each read            |                         |
| Settings | Who can see what you save    | Curius, appearance, you, security                 |                         |

**Library rows** show your own passage, on one line (two on phones). "Friends'
highlights too" is off at first, so their passages aren't mistaken for yours.

**Search** finds words in any order, in titles, passages, comments and tags. With two or
more matching passages, show them one per line with the last word typed in one fixed
column, so the eye runs down it. The text before it fades out at the left. The rows are
a list of links, and each link's text is the whole passage. If nothing has every word,
show the closest pages and say so.

**The Curius notice** spans the page above both columns, 20px below the search field
and at least 20px above "For you" (26px on phones).

## On other people's pages

Highlights are painted by the browser (`CSS.highlights`). It allows a background, a
text color, underlines and a shadow. It doesn't allow padding, round corners,
animation, or anything placed inside the text.

| Mark                 | Look                                                      |
| -------------------- | --------------------------------------------------------- |
| Yours                | `#ffe27a` behind `#211c0c` text                           |
| A friend's           | 2px underline in their web page color, 4px below the text |
| Two friends          | A second underline, 8px below                             |
| Three or more        | The first two, and faces for the rest                     |
| Yours and a friend's | Both                                                      |
| Selected, not saved  | Blue tint                                                 |
| Pointed at, or open  | Grey tint; yours turns to `#ffd23f`                       |

Your fill sets its own text color, so it reads on any site. That also replaces the
color of links inside it; their underline stays. Underlines sit lower than a normal
link's, and pointing at one tints the passage, so the two can be told apart.

This needs one highlight name per color and line: `friend-0-a` to `friend-9-b`. Literal
values go in `highlight-styles.css`, since a page could change a variable.

### Markers

A marker shows who marked a line. It is placed by the free space beside the text:

- 240px or more: a face and the start of the first comment, 220px wide. It narrows to
  140px, then to a count, when they crowd.
- 25 to 239px: a face, with a count if there are comments.
- Under 25px: a tick at the edge of the window, 4px wide, in the person's color, as tall
  as the passage. A dot marks something new. The area to press is as wide as the free
  space allows. Because that can be under 24px, pressing the passage does the same.

A marker never overlaps text. The corner count lists every thread, so all of them can be
reached without pressing a marker.

### Threads

1. Beside the text on the right, if there's 240px and nothing is there. Otherwise on
   the left.
2. Otherwise, directly **below** the passage's last line. **Never above.** Opening above
   is what cut threads off at the top of phone screens.
3. If it doesn't fit below, scroll the page just enough. Always keep the end of the
   passage in view, up to 120px of it.
4. If it's still too tall, the comments scroll inside it. The reply box stays visible.
5. Choose the side when it opens and keep it. Follow the line while scrolling.

`placeBox` in `geometry.ts` now tries above when there's no room below, and can cover the
passage when neither fits. Steps 2 to 4 replace both.

Comments are one flat list. A reply starts with the person's name instead of being
indented. Long threads fold older comments, but never unread ones. If sending fails, the
text stays: "Not sent. Try again". Threads from Curius have no reply box, and say why.

Return adds a line; ⌘ or Ctrl with Return sends. Escape closes, and asks nothing if the
field is empty. If it isn't, the draft is kept.

## Motion

- Menus and threads fade in over 120ms. Nothing slides in from far away.
- Markers move over 150ms when a neighbor opens.
- Highlights appear at once. The browser can't animate them.
- With reduced motion, there is none, including smooth scrolling.

## Accessibility

- Text is at least 4.5 to 1, and the edges of controls at least 3 to 1.
- Focus is a 2px `--ink` outline, 2px out. It's never removed.
- Targets are at least 44px on touch screens and 24px elsewhere.
- Everything works from the keyboard: `/` search, `j` and `k` move, Return opens, `r`
  read later, `s` save, `x` select, `n` next thread, `h` highlight, Escape close. Keys do
  nothing while someone is typing, and never replace a site's own shortcuts unless a
  Gloss panel is open or text is selected.
- Painted highlights can't be seen by screen readers. The corner panel lists the same
  passages as buttons, in page order.
- Menus, dialogs and threads return focus to what opened them.
- Messages are announced politely. Undo can also be reached by keyboard, and the
  message stays while focused.
- Nothing overflows at 360px wide, or at 200% zoom.

## Where it goes in the code

Web, the homepage and the new tab are React. The popup and the page UI are Solid. They
can share CSS and plain functions, but not components.

| File                                                | Change                                                                     |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| `packages/dashboard/src/palette.css`                | Every token, on `:root` and `#gloss-container`, plus `.dark` for each      |
| `packages/dashboard/src/components.css`             | Buttons, fields, menus, faces, tags, dialogs, passages, as plain classes   |
| `packages/dashboard/src/tokens.css`                 | Imports both. Maps tokens to Tailwind names. `mark-tint` is removed        |
| `packages/dashboard/src/utils/person-color.ts`      | `personColor(id)`. Replaces `person-tint.ts`                               |
| `packages/dashboard/src/utils/audience.ts`          | The five audiences, labels, order. From `library/audience.tsx`             |
| `packages/dashboard/src/utils/initials.ts`          | From `ui/avatar.tsx`                                                       |
| `packages/fonts`                                    | `literata/` and `instrument-sans/`, each with its `LICENSE`                |
| `apps/web/src/index.css`, `variants.css`            | Old color values become the new tokens. `--landing-*` and `--sidebar-*` go |
| `apps/web/src/components/ui/*`                      | Same props, new look                                                       |
| `entrypoints/newtab/style.css`, `popup/style.css`   | Drop their own copies of the colors and font rules                         |
| `apps/extension/public/fonts`, `content-ui/font.ts` | New files and names                                                        |
| `content-ui/content.css`                            | Its variables come from `palette.css`                                      |
| `content-ui/highlight-styles.css`                   | The table in "On other people's pages"                                     |

Existing Tailwind names stay, so screens keep working before they're redesigned:
`background` is `--bg`, `card` and `popover` are `--lift`, `muted` and `accent` are
`--wash`, `muted-foreground` is `--soft`, `border` is `--rule`, `input` is `--field`,
`primary` is `--press`, `destructive` is `--bad`, `ring` is `--ink`.

## Building it

### First, alone: the shared layer

**`shell`** does this in one change, and nobody else edits the interface until it's in.
It covers every file in the table above except the last two, plus font loading in
`wxt.config.ts`. It ends with every screen in the new colors and fonts but its old
layout, and with all tests passing.

It also settles two things the others depend on: that `palette.css` can be bundled into
the page UI's shadow root, and the names of the shared classes.

### Then, at the same time

Paths are under `apps/web/src`, `packages/dashboard/src` or `apps/extension`. Nobody
edits a file on another's line. Changes to a shared file go to `shell`.

| Who          | Owns                                                                                                                                          | Tests                                                                 |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `shell`      | The shared layer. `components/ui/*`, `header`, `user-menu`, `logo`, `route-states`, `routes/__root`. All of `entrypoints/popup`               | `extension/popup`, `extension/curius-popup`, `web/auth`, `web/mobile` |
| `app-web`    | `components/library`, `read-later`, `cards`, `settings`. `routes/library`, `read-later`, `settings`. A tags screen _new_                      | `web/library`, `web/audience`, `web/saved-pages`, `web/settings`      |
| `social-web` | `components/profile`, `landing`. `routes/friends`, `profile`, `u/*`, `connect/*`, `welcome`, `login`, `install`, `cli/*`, and the legal pages | `web/friends`, `web/privacy`, `web/curius-saving`                     |
| `homepage`   | `packages/dashboard/src/components/*`, `hooks/*`, and `utils/*` except the three shared ones. `entrypoints/newtab/*.tsx`. `routes/index`      | `web/home`, `web/home-curius`, `extension/newtab`                     |
| `highlights` | `content-ui/*`, including `content.css`, `font.ts` and `highlight-styles.css`. `packages/anchoring`                                           | `extension/anchoring-*`, `highlighting`, `sharing`, `delete-race`     |

### Using the shared layer

- **Colors**: `var(--ink)` anywhere, or `text-ink` in Tailwind. The older Tailwind
  names work until a screen is redone.
- **Classes** from `components.css` start with `g-`: `g-button` (with `-main`, `-bad`,
  `-small`), `g-text-button`, `g-icon-button`, `g-field`, `g-switch`, `g-menu`,
  `g-menu-item` (with `-bad`), `g-dialog`, `g-dialog-title`, `g-message`, `g-notice`,
  `g-face`, `g-label`, `g-details`, `g-tag`, `g-passage`, `g-mark-own` and
  `g-mark-friend`. A Tailwind utility on the same element wins over them.
- **People**: `personStyle(personColor(id))` sets `--c`, which `g-face` and
  `g-mark-friend` draw in. Set `--s` for a face's size. On web pages use
  `--person-page-0` to `--person-page-9`.
- **In the page UI** `palette.css` and `components.css` are bundled into the shadow
  root by `content.css`, which has to declare its layers before importing them. The
  typeface is registered there as "Gloss Instrument Sans", since a page may use a
  font of the same name.
- **Fonts** live in `packages/fonts`. The extension's build copies them, with their
  licenses, to `/fonts`.

### Where they meet

- **Search** is used by both home and the library. `homepage` owns it in
  `components/search.tsx`; `app-web` uses it.
- **Passages** in library rows, home and profiles use one class from `components.css`
  and `highlighted-text.tsx`, owned by `homepage`.
- **The server** has one owner at a time. These need checking before building: the best
  friend's passage for each page to read, a count of pages by audience for the dialogs,
  search across comments, and renaming and merging tags.
- **Backend first.** One-press saving must not ship before the 30-second delay and the
  per-page audience work on the server.

### Done means

Each screen is checked at 1360, 1000, 700 and 360px, in both themes, with photos and
without, while loading, empty, offline and failing. On web pages: a plain article, a
forum with sidebars, and a dark site, in Chrome and Firefox. At 360px, open every thread
and check that the passage's last line and the reply box are both on screen, and that no
marker overlaps text.
