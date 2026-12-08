# Phone (v2) — frame override under 768px

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. A v1 organisation sees the old phone layout (top bar, menu button, drawer) unchanged, at every width.
> Reference: canvas board "Phone" (`Phone.dc.html`) on page "Round 2 — blank page". The board draws phone-only Home, donor and Capture screens; this spec keeps one screen per page at every width (owner's decision, 2026-12-06) and takes only the bar from the board.
> This is the web app in a phone browser. The separate phone app (Expo) is not touched.

## Purpose

Someone opens Vantage between meetings or from a car park, with one hand. The things they do most (see Home, find a person, tell Scout what happened, look at giving) are under the thumb, and everything else is one press away. Nothing is lost compared with a computer: every screen in the menu can be reached, and so can the account.

## What changes under 768px

| Part | From 768px | Under 768px |
|---|---|---|
| Menu | Sidebar | **Bottom bar** of five items; the sidebar and its slide-out drawer are not rendered |
| Capture bar | In the top bar | The round **Capture** button in the middle of the bottom bar opens the same window |
| Top bar | Shown | **Not shown.** The reconnect and usage banners still show when they apply |
| Account menu | At the foot of the sidebar | Inside **More** |
| Toasts | Bottom of the window | Lifted to sit above the bar and the raised Capture button (96px plus the safe area) |

768px is the one breakpoint (Tailwind `md`). A small phone held sideways still gets the bar; a large one is wider than 768px and gets the sidebar and top bar. Scout's full-page chat (`/chat`) is outside the frame and has no bar.

The bar is shown and hidden with CSS only (`md:hidden`), never by measuring the window in JavaScript, so the server and the browser draw the same HTML.

## The bottom bar

Five items, in this order: **Home**, **Donors**, **Capture**, **Giving**, **More**. Icon above word, always both.

**Where it sits.** The v2 page column is exactly one screen tall and the page scrolls inside it (`data-slot="page-scroll"`). The bar is the last thing in that column, in the normal flow, never `position: fixed`. So it cannot cover the last row of a page, no page needs padding to make room for it, and the on-screen keyboard covers it instead of pushing it up. The Capture button stands 18px above the bar, over the page's own bottom margin; under 768px the scrolling area ends with 12px of extra room, so the last row always clears it by more than 8px. It is one layer above the page (`z-20`) only so the raised Capture button draws over a pinned table column; every window and sheet (`z-50`) covers it.

**Measurements** (from the board):

| Part | Value |
|---|---|
| Bar | `background: var(--bg)`, `border-top: 1px solid var(--border)`, padding `0 8px`, bottom padding `12px` plus the bottom inset (see "Opened from the Home Screen"); items aligned to the bottom |
| Item | equal width (`flex: 1`), column, 4px between icon and word; the whole item is the target, at least 44px tall and wide |
| Word | 14px / 18px, weight 500, `--ink-2`; one line, cut with an ellipsis if text is enlarged |
| Icon | 22px, stroke 1.75, the same Lucide icons as the sidebar (House, Users, Banknote); More is `Ellipsis` |
| Indicator | a 24 × 3px bar, radius 2px, above the icon with 4px under it; `--indigo` on the current item, transparent on the others (it always takes its space, so nothing shifts) |
| Current item | indicator `--indigo`, icon and word `--indigo-text`, word weight 700. Never colour alone: the line and the weight carry it too |
| Capture | a 52px circle, `--indigo`, `3px solid var(--bg)` ring, raised 22px above the bar's top edge; icon `PenLine` 22px in `--on-indigo`; the word "Capture" under it, weight 600, `--ink`. It has no indicator and is never "current" |
| Pressed | item background `--surface-2` (radius 12px) for 150ms ease-out; none with reduced motion |
| Focus | 2px `--indigo` outline, 2px offset, on every item |

**Which item is lit** follows the sidebar's own rule (`v2ActiveItem`), so the two can never disagree:

| You are on | Lit |
|---|---|
| Home | Home |
| Donors list, the map, a donor's profile | Donors |
| Giving | Giving |
| Any screen More lists (Tasks, Major gifts, Log a gift, Grants, Campaigns, Mailings, Reports, Connections, Settings) | More |
| An address the sidebar marks nothing for (the old route planner) | nothing |

Exactly one item is lit, or none. The lit link carries `aria-current="page"`; More, when lit, carries `aria-current="true"` (it is a button, not the page's own link).

**What each does.** Home, Donors and Giving are links and move the way the sidebar's links do. Capture opens the search window (find a person, "Tell Scout what happened", ask Scout, log a touchpoint): with no top bar it is the only way to search on a phone, so it does not jump straight to the sentence screen. More opens the sheet below.

The bar is a `nav` named "Main". The Capture button's name is "Capture"; More's is "More" and it says whether its sheet is open (`aria-expanded`).

The indigo Capture circle is the frame's, like the capture bar's outline on a computer. It does not count as a page's one filled button.

## More

A sheet from the bottom, the design the board leaves blank.

**What it lists** is read from the menu, not typed twice: every screen in the v2 menu that is not on the bar, in menu order, then the Setup items. A screen added to the menu later appears here on its own.

In order:

1. **Head** — "More" (18px, weight 700) and a 44px close button.
2. **Screens** — today: Tasks, Major gifts, Log a gift, Grants, Campaigns, Mailings, Reports. One row each.
3. *rule*
4. **Setup** — Connections, Settings.
5. *rule*
6. **You** — initials in an `--indigo-soft` circle (36px), name (weight 600), organisation (`--ink-2`, 14px). Not a control.
7. **Account** — My profile, Notifications, Help & feedback.
8. **Appearance** — the word "Appearance" and three choices side by side: Light, Dark, System. The chosen one is `--indigo-soft` with `--indigo-text`, weight 600, and is marked as pressed for screen readers.
9. *rule*
10. **Log out** — last, on its own, so it is never pressed by mistake. Plain ink, not red: it destroys nothing.

**Rows.** 48px tall, full width, 20px side padding, icon (20px, stroke 1.75, `--ink-2`) then label (16px, weight 500, `--ink`). The row for the screen you are on is `--indigo-soft` with `--indigo-text`, weight 600, and `aria-current="page"`. Pressed: `--surface-2`. Rules are 1px `--border` with 8px above and below, inset 20px.

**The sheet itself.** `--bg`, top corners 20px, at most 85% of the screen tall (`85dvh`); the list scrolls inside it and the head stays. Bottom padding is the larger of 16px and the safe area. It slides up in 300ms; with reduced motion it appears without sliding. Behind it the page is dimmed.

**It closes** on a row press, on Escape, on the close button, on a press outside, when the address changes (Back and Forward included), and if the window is widened past 768px. Focus goes back to More.

**One window at a time.** My profile and Help & feedback close the sheet first and open their window once it has gone, so two windows are never open together and focus is never fought over. Notifications goes to its Settings page; Log out signs out.

**Loading.** Until the signed-in user has loaded the sheet shows the same placeholder name the sidebar shows. There is no empty state (it is the menu) and nothing here reads the database.

## Words

| Where | Words |
|---|---|
| Bar | Home · Donors · Capture · Giving · More |
| Sheet title | More |
| Close button (screen readers) | Close |
| Sheet description (screen readers) | Other screens, settings and your account. |
| Account rows | My profile · Notifications · Help & feedback |
| Appearance | Appearance · Light · Dark · System |
| Last row | Log out |

Sentence case, as everywhere in v2 (the v1 account menu's "My Profile" and "Help & Feedback" are not changed).

## Phone rules for every v2 screen

These are the rules the phone pass checks each built screen against. They add nothing to `MASTER.md`; they say what its rules mean at 375px.

- **No sideways page scroll** at 320px and 375px. Only a wide table scrolls sideways, inside its own box.
- **Tables stay tables** and slide sideways. Only the name column stays pinned, without the round initials and narrower; the tick boxes slide away with the other columns. Sorting, ticking and every column keep working.
- **Rows of pills** (suggestions, bulk actions) are one line that slides sideways, not four wrapped lines, so the list starts on the first screen.
- **A row's actions** go on their own line under the row's text, lined up with the text, when they do not fit beside it.
- **Buttons in a header** share a row in equal widths; the one filled button is full width on its own line.
- **Windows** are never taller than the screen: at most `85dvh`, scrolling inside, with controls 44px tall. Log a touchpoint and Record an ask are shared with v1, so their phone classes match only inside `data-ui="v2"` (`components/v2/phone/window-fit.ts`) and v1 keeps its pixels.
- **Windows you type in open near the top** under 768px, 16px below the top of the screen (`V2_WINDOW_TOP` in `components/v2/phone/window-fit.ts`), not in the middle. A phone's keyboard takes the lower half of the screen without resizing the page, so a centred window would lose its Save button under it; pinned to the top, the keyboard covers empty space. From 768px windows stay centred. The search window (opened by the bar's Capture button) is one of them.
- **Targets** are 44px with 8px between them, also for links inside text.
- **Call and Text** appear only when the number on file is a plain phone number (digits, spaces, dashes, dots, brackets and a leading plus). Anything else is shown as text with no button. Pressing Call or Text logs nothing: "Log a touchpoint" is beside them.

## Donor profile header under 768px

Back link, initials, name and the one-line summary as today. Then one row of equal outline buttons, **Call**, **Text**, **Write**, and under it the filled **Log a touchpoint** at full width. Text is new and phone-only: a plain link that opens the phone's messages app. From 768px the header is unchanged (no Text button).

## Left out

- The board's phone-only "A donor at a glance" and Home "Ready to ask" screens (one screen per page at every width; the grouped list is what Major gifts already is).
- The board's Capture screen with a microphone and "Here is what I heard": the Capture slice owns what the window shows, and voice is its second stage. The button shows a pen, not a microphone, because nothing can listen yet.
- Menu badges ("1 ready"), as on every other v2 screen.
- A bar on Scout's full-page chat.
- Stacked rows in place of tables.
- A setting to choose what is on the bar.
- Swiping the sheet down to close it (the close button, a press outside and Escape do it).
- Larger close buttons on every other window and sheet (the small X is in files v1 shares).
- Putting focus back on More after My profile or Help & feedback closes. Those two windows belong to the shared frame and have no opener of their own, so they leave focus on the page, on a computer as well. The page stays usable; a keyboard user starts again from the top.
- The spreadsheet import wizard on Connections at phone width. It is the v1 component, reused unchanged, and matching a file's columns is a job for a computer (owner's decision, 2026-12-07).
- Scout's chat window at phone width (it opens centred, so the keyboard covers its message box; its buttons are 28 to 32px). It goes with the v2 chat window, the Capture slice's next stage (owner's decision, 2026-12-07).
- The capture window's pinned buttons while the keyboard is up. The note box is at the top, so typing works; lifting the buttons above the keyboard needs the shared `viewport` setting (see "Opened from the Home Screen").
- Show me's filter choices on the map keep wrapping onto several lines: they are choices in a form, not a strip of suggestions.
- Phone fixes to Giving beyond its table, Campaigns, Mailings, Reports, Connections, the map, Capture, Tasks and Grants: release 2 of this slice (planned). Built ahead of it: the search window and Tasks' Add and Edit windows open near the top.

## Opened from the Home Screen

In a Safari tab the phone keeps the page above its own toolbar and the bar needs nothing. Added to the Home Screen on an iPhone without a home button, the page runs to the bottom edge of the glass and the bar's words would sit where the home indicator is. The usual answer is `viewport-fit=cover` in the page's `viewport` setting with `env(safe-area-inset-bottom)`. That setting is shared with v1 and the sign-in pages, and with it a phone held sideways reports its full width (874px on an iPhone 17 Pro instead of 750px), so the tablet layout appears in less room than it was drawn for: the v1 header overlaps (seen in the simulator, 2026-12-07). So the setting is not changed, and the room is named in one v2-only rule at the end of `app/globals.css` instead:

- `--phone-home-indicator: 34px` (what every iPhone without a home button reports upright), set only when all three hold: iOS (`@supports (-webkit-touch-callout: none)`), opened from the Home Screen (`display-mode: standalone`), upright on a screen taller than 25:13 (an iPhone with a home button is 16:9 and gets nothing).
- The bottom inset is `max(env(safe-area-inset-bottom), var(--phone-home-indicator, 0px))`. The bar, the More sheet's last row, the capture window's buttons and the toast rule all read it that way, so if the shared setting is ever changed the real inset takes over by itself.

Nothing changes in a Safari tab, on Android, on a computer, sideways, or in v1.

Known and left alone: held sideways in the Home Screen app, iOS keeps a blank strip where the status bar was and the page's bottom edge (the bar included) can sit below the screen until the phone is turned upright again. That is the phone's handling of the page's height, with or without this rule; the cure belongs with the shared `viewport` and status-bar settings, as its own change with a v1 pass sideways.

## Needs a real phone

A desktop browser cannot show three things, so they are checked on an iPhone (Safari tab, and added to the Home Screen) and an Android phone before the merge: the bar clears the home indicator; the keyboard covers the bar instead of lifting it; the page is not left shifted after the keyboard closes. Checked in the iOS simulator (iPhone 17 Pro) on 2026-12-07; a real phone is still the last word.
