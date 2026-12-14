# Donors (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the old list unchanged.
> Reference: canvas board "Donors" (`DonorList.dc.html`) on page "Round 2 — blank page".

## Purpose

Show me a kind of person. The page finds people by plain words and a few suggestions, lists them with what matters for the relationship, and previews the selected person so the next step (open, log, write) is one press away. Tools for many people at once stay out of sight until someone is ticked.

## Sections, in order

A **Lists** button beside Show me opens saved lists of people, each with its own columns: see `pages/donor-lists.md`. With no list chosen, everything below is unchanged.

1. **Header** — "Donors", then the count: "3,012 people and organisations" ("1 person or organisation"). The List / Map switch (the map is `pages/donor-map.md`; it is also on the "Couldn't load this" state, so the map is never out of reach). Button: Add a person (secondary).
2. **Show me** — a box labelled "Show me" with the placeholder "a name, or a kind of person", and a row of suggestions: Everyone · Biggest givers · Gave last year, not yet this year · First gift this month · Ready or close to an ask · Slipping away. One suggestion is on at a time; typed words narrow within it.
3. **List** — a ruled table inside one hairline box: tick-box · Person (initials, name, town) · Given this year · Last gift · Meter · Where they stand · Owner. Fifty at a time, with "Showing 1–50 of 180" and Previous / Next under it. When narrowed, the line adds the whole: "Showing 1–50 of 180 (3,012 in all)".
4. **Action bar** — only while someone is ticked, above the list: "3 selected", Add tag, Remove tag, Assign, Export, Send email (when email is on), Merge (exactly two ticked), Delete, Clear. Export has the same columns and order as v1's, except that text cells a spreadsheet would run as a formula (starting with `=`, `+`, `-`, `@`, tab or carriage return) get a leading single quote.
5. **Preview** — the selected person: initials, name, "town · label"; one Scout line; the meter; Things to remember (the first three the profile shows: the donor record's own note, then the newest saved notes); Last touchpoints (the three newest: what · when · who). Buttons: **Open profile** (the page's one filled button), Log a touchpoint (needs `quick_log`), Write (the email window, or a mail link when email is off; shown when there is an address, and the mail link only when that address is a plain one with nothing a mail program would read as extra recipients or fields). Log a touchpoint and Write sit side by side where both fit on one line, and one above the other otherwise.

## Where they stand

One label per person, the first that applies:

| Label | Rule |
|---|---|
| New | Their first gift was in the last 6 months |
| No gifts yet | No gift on record |
| Slipping away | A monthly giver who has stopped (Home's rule: six months in a row, then nothing in the last two months or this one), or the last gift was 12 to 24 months ago |
| Gone quiet | The last gift was 24 months ago or more |
| Giving | Everyone else |

- Boundaries are whole months to the day in the viewer's time zone: a last gift exactly 12 months ago is Slipping away; exactly 24 months ago is Gone quiet; a first gift exactly 6 months ago is not New.
- "First gift" is the earliest gift on record of any amount (the database function `report_acquisition_rate`). Home's history ignores zero-amount gifts; the two can differ for a donor whose only early record is a zero.
- This is not the v1 lifecycle (`lib/donor-lifecycle.ts`), which reports and Scout's chat still use.
- Home checks only its 2,000 largest candidates for "slipping away"; this page checks everyone, so a very large organisation can see more people here than on Home.

## The suggestions

| Suggestion | Shows |
|---|---|
| Everyone | All donors |
| Biggest givers | Everyone who has given, biggest lifetime giving first, with the Lifetime giving column shown first while it is pressed (owner's decision, 2026-12-14, for a customer who missed v1's "Highest lifetime" sort) |
| Gave last year, not yet this year | The last gift falls in the previous calendar year |
| First gift this month | The first gift on record is on or after the 1st of this month |
| Ready or close to an ask | The meter is at two thirds of full or more, fullest first. Only with `touchpoint_meter` |
| Slipping away | Everyone whose label is Slipping away |

Typed words (two letters or more each) must all be found in the name or the town; case and accents are ignored. When the typed words also begin a word of a tag's name or a team member's name, a suggestion is added to the row: "Tagged Board", "Dana looks after", "You look after", "No one looks after" (for "no one" or "unassigned"). Picking it narrows the list to that tag or owner and clears the box; it stays in the row, switched on, until pressed again. One tag and one owner at most. No AI model is called.

## Scout's words

No AI model writes the page. The preview's one line is filled in from database numbers, in Lora with the dot, and never states a number that is not in the data. The first that applies:

| Situation | Line |
|---|---|
| Meter full | Home's ready line: "The meter is full, 80 of 80. Last gift was $50,000 in December 2025." |
| Monthly giver who stopped | Home's slipping line: "Gave every month for three years. October and November did not arrive." |
| New | "A first gift of $250 arrived on November 28." |
| No gifts yet | "No gift on record yet." With a touchpoint: "No gift on record yet. The last touchpoint was a coffee on November 2." |
| Meter at two thirds or more | "One coffee or meal from ready. The meter is at 100 of 150." or, when no single touchpoint would fill it, "Close to ready. The meter is at 100 of 150." |
| Slipping away by date | A yearly giver who skipped (Home's rule): "Gave two years running. Nothing has arrived since August 2025." Otherwise: "Nothing has arrived since August 2025. The last gift was $300." |
| Gone quiet | "Gone quiet. The last gift was $75 in March 2024." |
| Giving | "Has given $2,200 this year. The last gift was $200 on November 15." With nothing this year: "The last gift was $1,000 in November 2025." |

Labels the system fills in ("Tagged Board", "Showing 1–50 of 180") are interface text, in the sans.

## Rules

- One filled indigo button: "Open profile" in the preview. Everything else on the page is secondary or text. The confirm button inside a window (Add person, Delete, Merge) is that window's own.
- The Meter column, the "Ready or close" suggestion and the preview's meter show only when `touchpoint_meter` is on. A person with nothing logged shows "—" (read as "Nothing logged yet"); a full meter is marigold and says "80 of 80 · Ready".
- Given this year: the calendar year's total; "$0" for someone who has given before; "—" for No gifts yet.
- Last gift: "$15,000 · Jun 12" in the current year, "$50,000 · Dec 18, 2025" otherwise; "—" when there is none.
- Owner: the team member's first name, "You" for the viewer, "No one yet" in `--ink-3` when unassigned.
- Sorting: Person (A to Z, then Z to A), Last gift (newest, then oldest), and the two money columns, Lifetime giving and Given this year (biggest, then smallest), from the column headers, announced with `aria-sort`. The page opens on Last gift, newest first; people with no gift come last. "Ready or close" orders fullest first and "Biggest givers" biggest lifetime giving first, until a header is pressed. Lifetime giving sorts on the stored total the column shows, which is in the index. Given this year needs everyone's total, so it is read once, the first time that header is pressed (the header pulses until it arrives; if it cannot be read a toast says so and the list goes back to Last gift). A sort whose column is not on screen falls back to A to Z.
- Clicking a row, or pressing its name (a button), selects that person and shows the preview; the selected row is `--indigo-soft`. The name is not a link: Open profile is the way through. The first row is selected on arrival only when the preview is beside the list.
- The preview sits beside the list from 1600px wide, where the whole table still fits next to it. Below that the table takes the full width and the preview opens as a sheet from the right (full width on a phone) when a person is selected. The page is at most 1440px wide. (Owner's decision, 2026-12-03: on a laptop the table is whole rather than cut off by the preview.)
- Tick-boxes are their own 44px targets and do not select the row. The header tick-box ticks the rows on screen. Ticks clear when the page, the words or the suggestion change. Fifty at most, which is what the bulk actions can take.
- The table is never narrower than 940px (792px without the Meter column). With less room than that it scrolls inside its own box, and the tick-box and Person columns stay pinned. The page itself never scrolls sideways. A long name wraps to two lines.
- Assigning 50 people asks first. Delete and Merge always ask, name what will happen, and use `--red`.
- Words, suggestion, sort and page are remembered for the browser tab, so Open profile then back returns to the same list.
- A donor opened from another screen (pipeline, map, reports) arrives selected with the preview open. The id in the address is used only when it has the shape of a donor id; anything else selects no one, and the address is cleaned either way. The search box (Cmd+K) opens the profile directly.

## States

- **Loading**: a skeleton in the shape of the page. Given this year shows a short bar until its figures arrive.
- **Empty search**: "No one here matches that." / "Try a shorter name, or pick one of the suggestions above." with Show everyone and, when words were typed, Ask Scout: "{words}" (opens Scout with them).
- **No donors at all**: "No one here yet." / "Add a person, or connect QuickBooks and they arrive on their own." with Add a person.
- **Error**: the list fails on its own with "Couldn't load this." and Try again. If only the labels' figures fail, the list still shows and the label column and the suggestions that need them say so. The preview fails on its own.
- **Saved**: every action confirms with a toast ("Tagged 3 people as Board", "Added Priya Nair") and the list reloads quietly. Adding a person selects them. If that reload fails, a second toast says so: "Saved, but the list couldn't refresh. Reload the page to see it."
- **After a touchpoint is logged or undone**, and when the page is returned to after a minute away, the list reloads quietly. A teammate's change shows on the next reload.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- Sentences understood by AI in "Show me", menu badges, drafted thank-yous.
- "Select all 180 that match": the bulk actions cannot take long lists.

Not carried over from the v1 list: the health score column, the tags and address columns, the date-range filter and "Save as report" (both belong to Reports), the Sort by menu (the lifetime sort came back on 2026-12-14 as a clickable heading and the Biggest givers suggestion; sorting by last gift amount did not), and the side sheet's AI briefing (it is on the profile as "Ask Scout for a briefing").

## Where this departs from the ui-ux-pro-max recommendation

- The skill prefers server components, `loading.tsx` and server-side paging with the state in the address. This page loads a light index once and searches, sorts and pages in the browser, so typing costs no requests; and it follows the v2 Home pattern (a client switch on the frame's `ui`), so v1 and v2 share one address and v1 stays byte-for-byte the same. State is kept for the tab rather than in the address, because every dashboard view shares that address and its parameters leak between views.
- The skill suggests shadcn's DataTable (TanStack). The list is a plain semantic table over pure, unit-tested sort and page functions; v1's DataTable pages twice and loses ticks between pages.
- The skill suggests cards for tables on phones. People compare rows here, so the table scrolls in its own box with the person pinned.
