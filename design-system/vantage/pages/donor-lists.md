# Lists on Donors (v2) — page override

> Adds to `pages/donors.md`, which still describes the Donors screen with no list chosen.
> Overrides `MASTER.md` where the two differ.
> Behind the `experience_v2` organisation switch. v1 and the phone app are unchanged.
> Slice 1a of `docs/superpowers/specs/2026-12-11-modular-vantage-design.md`.
> Designed with the `ui-ux-pro-max` skill (2026-12-11). Owner's decision 2026-12-11: a list may be
> everyone, with its own columns.
> **Status:** built (2026-12-14), locally, on `feat/donor-lists-catalogue` and `feat/donor-lists`; not pushed.
> Words added while building, where this page gave none: the name window's label "Name", "Saving…"
> and "Enter a name of 1 to 120 characters."; in "Who is on this list" at the limit, "That is the
> most a list can hold (12)."; a failed export, "Couldn't export. Try again." (the action bar's
> words); the export of a list that may be incomplete, "Exported this list." (no count). In the
> file, First gift reads "2024-06-15 - $25", Tags are joined with "; " and Owner is the full name.

## The job

Keep the lists I work from one press away, each showing the columns I care about. A list is a
saved report that also remembers its columns: the same list appears in Reports, and sharing it
works the same way. An organisation that never makes a list sees exactly today's Donors screen.

## Sections, in order

1. **Lists button**: in "Find people", left of the Show me box (above it, full width, under
   768px). A secondary button with a chevron. It reads "Lists" with no list chosen and the list's
   name when one is ("Board members"), cut with an ellipsis past 28 characters; the full name is
   in its accessible name: "Lists, Board members chosen".
2. **The picker**: opens from the button. 360px wide; under 768px a sheet from the bottom, at
   most 85dvh. Top to bottom:
   - **Everyone**: the plain Donors screen. Ticked when no list is chosen.
   - "Find a list", a filter box, only when there are more than 8 lists.
   - **Your lists**, then **Shared with you**, newest first. Each row: the name, and under it in
     `--ink-2` 14px who sees it ("Only me", "Everyone on the team", "Shared with 2") or, for a
     teammate's, "Made by Dana". The chosen one is ticked. Rows are at least 44px.
   - **New list** (text button with a plus) and **All reports** (a link to Reports).
3. **List bar**: takes the suggestions' row while a list is chosen. Left: one 14px line in
   `--ink-2`. Right: **Columns**, the save button when there is one, **More**, and
   **Show everyone** (text). No button here is filled: Open profile stays the page's one.
4. **Count**: the header count is the list's: "24 on this list" ("1 on this list").
5. **Table**: Person, then the list's columns. Everything else on the table is as `donors.md`.

## The list bar

| Situation | Line | Save button |
|---|---|---|
| Saved, yours, unchanged | "Made by you · Only me" (or the other two sharing labels) | none |
| Saved, a teammate's, unchanged | "Made by Dana · Shared with you" | none |
| New, never saved | "Not saved yet" | **Save as a list** |
| Changed, yours | "Changed, not saved" | **Save changes**, with **Undo changes** (text) |
| Changed, a teammate's | "Changed, not saved" | **Save a copy**, with **Undo changes** |

**More** (a menu, labelled "More for this list"): Change who is on it · Rename · Share ·
Save a copy · Export this list · Delete (red, below a rule). Rename, Share and Delete show only
to the person who made the list. An unsaved list offers only Change who is on it.

While a list is chosen: the suggestions and the "Tagged …" offers are not shown (one way of
narrowing at a time). Typed words still narrow inside the list, and "Dana looks after" is still
offered. The Show me placeholder becomes "a name, in this list".

## Columns

Opens from **Columns**. 360px; a bottom sheet under 768px. Title "Columns", then
"Person is always shown. Pick up to 8." Tick rows, 44px each, in three groups:

| Group | Column | Shows |
|---|---|---|
| Giving | Given this year | as `donors.md` |
| Giving | Last gift | as `donors.md` |
| Giving | Lifetime giving | "$12,400"; "—" (read "No gift on record") |
| Giving | First gift | "$250 · Mar 3, 2019"; "—" |
| Relationship | Meter | as `donors.md`; offered only with `touchpoint_meter` |
| Relationship | Where they stand | as `donors.md` |
| Relationship | Owner | as `donors.md` |
| Relationship | Tags | up to two outlined chips, then "+2" (all names in its title); "—" (read "No tags") |
| Contact | Email | the address as text, one line, cut with an ellipsis, whole in its title; "—" |
| Contact | Phone | as stored; "—" |

- A tick changes the table at once. Columns show in the order above, whatever order they were
  ticked in.
- At 8 the unticked rows are disabled and a line says "That's 8. Untick one to add another."
- **Put back the usual columns** (text): Given this year, Last gift, Meter, Where they stand, Owner.
- A new column's cells show a short bar until their figures arrive (50 rows at a time).
- The table grows by each column's width and scrolls in its own box, Person pinned. With the usual
  five it is exactly as wide as today.
- Sorting is by Person, Last gift, Lifetime giving and Given this year, each from its own heading (the two money columns since 2026-12-14). A sort whose column the list does not show falls back to A to Z.

## Making and changing a list

- **New list** opens "Who is on this list" (Reports' conditions window, reworded): "Everyone who
  matches all of these. Leave it empty for everyone." Button: **Show these people**. A tag or
  owner that was switched on is already there as a condition.
- The people show on Donors as an unsaved list. **Save as a list** opens "Name this list" with a
  proposed name filled in ("Tagged Board", "Everyone"); Save, Cancel. A new list is private.
  Toast: "Saved “Tagged Board”. Only you can see it until you share it."
- **Change who is on it** opens the same window with the list's conditions.
- **Save changes** (maker only) changes the list for everyone who can see it. Toast: "Saved." or,
  when shared, "Saved. Everyone who can see this list sees the change."
- **Save a copy** opens "Name this list" with "Copy of {name}". The copy is yours and private.
- **Rename**, **Share**, **Delete** are Reports' windows, worded for a list. After Delete the page
  is back on Everyone: "Deleted “Board members”."
- Leaving an unsaved list or unsaved changes (another list, Show everyone) does not ask. A toast
  says "Left “Board members” without saving." with **Go back**, for ten seconds.
- **Export this list**: one file with everyone on the list. Today's Donors columns, then the
  list's columns that file does not already have. Formula-safe, as today. Toast:
  "Exported 180 people". Ticked people export the same columns from the action bar.

## Rules

- A list only reads. Nothing here writes donor or gift data.
- The count stated is the number of rows the list shows. If the two could differ (someone was
  added since the page loaded), the list reloads quietly once.
- The last list used, and an unsaved one, are remembered for the browser tab with the words, sort
  and page, so Open profile then Back returns to it.
- A list shared with you changes when its maker changes it; you see it the next time it loads.
- Only lists that can be re-run are offered. Fixed copies and v1's ready-made reports stay in
  Reports.

## States

- **Picker loading**: three rows of skeleton. **Picker error**: "Couldn't load your lists." Try again.
- **No lists yet**: "No lists yet." / "A list is a group of people you choose, with the columns
  you want. It shows in Reports too." with New list.
- **List loading**: the table's pulsing rows; the count shows a short bar.
- **Empty list**: "No one is on this list right now." / "People join it as they match." with
  Change who is on it (maker) and Show everyone.
- **Nothing matches the words**: "No one on this list matches that." with **Show the whole list**.
- **May be incomplete** (more than 5,000 people in the organisation and a condition applied
  late): the header shows no count, the line under the table reads "Showing 1–50", and a line
  under the bar says "This list may be incomplete: Vantage reads 5,000 people at a time for this
  kind of question."
- **Needs attention** (a condition names a tag or teammate that is gone): "This list needs
  attention." / "It uses a tag or a teammate that is no longer here, so it shows no one until
  that is fixed." with Change who is on it (maker), or "Ask Dana to fix it." No count.
- **A column is gone**: a line under the bar: "1 column on this list is no longer available and
  was left out." The Meter column is left out without a line when meters are off.
- **The list is gone** (deleted, or no longer shared with you): back to Everyone, toast
  "That list is no longer here."
- **Couldn't load**: "Couldn't load that list. Try again." The people already showing stay.
- **Couldn't save**: the window stays open with "Couldn't save that. Try again." under the field.

## Keyboard and screen readers

- The picker and Columns return focus to their buttons on Escape. Up and Down move through the
  picker; Enter chooses.
- The list bar is a region named "List: Board members". The count line is announced politely
  when it changes.
- Disabled tick rows at the limit point to the limit's sentence (`aria-describedby`).
- Every new control is at least 44px and has a visible focus ring. Light and dark.

## Phone (under 768px)

- Lists button full width above Show me; picker and Columns are sheets from the bottom, their
  last row clear of the home indicator (`pages/phone.md`).
- The list bar wraps: its line first, then the buttons on one or two rows.
- The table scrolls in its own box with the name pinned, as today.

## What must stay true

- Every read is filtered by the session's organisation; a list id is only looked up with it.
- With no list chosen the screen is today's, pixel for pixel, and makes no extra request.
- A condition is never dropped: a list that cannot be checked shows no one and says why.
- Reports' "Save changes" and its export column choice never lose a list's columns.
- The count on Donors equals the count Reports states for the same list.
- No more than 8 columns beside Person, checked on the server when saving.

## Left out on purpose

Nothing is on screen that is not real. These wait:

- Custom fields as columns and conditions: slice 1b, specified in `pages/donor-lists-fields.md`.
- Asking Scout for a list (slice 2).
- Reordering columns; a sort saved with a list; sorting by First gift, Meter, Where they stand, Owner, Tags, Email, Phone or one of your own fields.
- A link in the address that opens a list; "Open on Donors" from Reports.
- Filing a list in a folder from Donors (it is in Reports).
- Address, town on its own, and gift count as columns: none asked for yet.
- Lists in the phone app.

## Where this departs from the ui-ux-pro-max recommendation

- The skill wants every key view reachable by a link. A list is remembered for the tab instead,
  for the reason in `donors.md`: every dashboard view shares one address.
- The skill suggests shadcn's Command for a searchable list. The picker is a plain list of
  buttons with a filter box only past 8: few lists, and cmdk has crashed here when its list
  unmounts while open.
- The skill suggests a side sheet for filters and settings. Columns is a small popover beside
  its button, because the table it changes should stay in view; on a phone it is a bottom sheet.
- The skill wants one primary button per screen. The list bar has none filled, because
  Open profile already is this page's.
- The skill suggests cards for tables on phones. As `donors.md`: the table scrolls in its box.
