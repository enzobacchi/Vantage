# Your own fields on lists (v2): page override

> Adds to `pages/donor-lists.md` (lists on Donors) and to the conditions window in
> `pages/reports-v2.md`. Overrides `MASTER.md` where the two differ.
> Behind the `experience_v2` organisation switch. v1 and the phone app are unchanged.
> Slice 1b of `docs/superpowers/specs/2026-12-11-modular-vantage-design.md`.
> Designed with the `ui-ux-pro-max` skill (2026-12-14). Owner's decisions, 2026-12-14: lists with a
> field condition are offered as group-email audiences; a choice field also offers "is not one of",
> which includes people with no answer.
> **Status:** built (2026-12-14, branch `feat/list-fields`). See "As built" at the end.

## The job

"Show me the board members at Grace church, with their pledge amount beside each name." A
person's own fields work exactly like Vantage's built-in ones: as a column on a list, and as a rule
for who is on it. An organisation with no fields sees no change.

## What a field is (today, unchanged here)

- Made and changed by owners and admins in **Fields and tags** on Donors. There are at most 20 per
  organisation.
- Four kinds: text, number, date, and choice (at most 30 choices). A field's kind never changes
  after it is made. Renaming a field keeps everyone's answers.
- Answers are kept per person and show today on the donor profile ("More about"), in the Donors
  export and in imports.

## Columns

The Columns window (`donor-lists.md` → Columns) gets a fourth group, **Your fields**, after
Contact. It lists the organisation's fields in their own order, as 44px tick rows like the others.
The limit stays at 8 beside Person, counting every group together, with the same sentence at the
limit.

| Kind | Cell | Empty |
|---|---|---|
| Text | as typed, on one line, cut with an ellipsis, the whole value in its title | "—" |
| Number | right-aligned, tabular figures, thousands separated: "1,250". An answer that is not a number shows as typed. | "—" |
| Date | "Mar 3, 2019". An answer that is not a date shows as typed. | "—" |
| Choice | the choice as plain text, never a chip (chips mean tags on this table) | "—" |

- An empty cell is read as "Not filled in".
- The column's header is the field's label, cut with an ellipsis past 24 characters, with the
  whole label in its title.
- Field columns show after the built-in ones, in the fields' own order, whatever order they were
  ticked in.
- Answers load with the 50 rows on screen, like Lifetime giving and First gift. Their cells show
  the short bar until they arrive.
- **No fields yet:** owners and admins see one line where the group would be: "Your own fields show
  here. Add one in **Fields and tags**." The link opens that sheet. Members see nothing.
- **Export this list** is unchanged: the file already has a column for every field.
- Field columns cannot be sorted, like every column added in 1a.

## Conditions

The conditions window ("Who is on this list" on Donors, **Change** and **Build one by hand** in
Reports: one window) gets a **Your fields** group at the end of its "Add a condition" menu. Each
field may be used once per list. Rules by kind:

| Kind | Rules | Input |
|---|---|---|
| Text | contains · is · is filled in · is empty | a text box. Matching ignores capitals and spaces at either end. |
| Number | is · is at least · is at most · is between · is filled in · is empty | number boxes, `inputmode="decimal"` |
| Date | is on · is on or after · is on or before · is between · is filled in · is empty | date inputs |
| Choice | is one of · is not one of · is filled in · is empty | the field's choices as ticks, at least one |

- "is not one of" includes people with no answer.
- Numbers and dates are compared as numbers and dates, never as text. An answer that does not read
  as one matches only "is filled in" (and, for a choice, "is not one of").
- The limit of twelve conditions per list is unchanged and counts field conditions.
- A condition remembers the field itself, not its label: renaming a field keeps the list working,
  and its words show the new label.

### In words

These are clauses in Reports' sentence, which is the count followed by each condition.
Plural and singular follow the count, as in `reports-v2.md`.

| Rule | Clause (plural) |
|---|---|
| is · is on | "whose Church is Grace" |
| contains | "whose Notes contains prayer" |
| is at least · on or after | "whose Pledge amount is 500 or more", "whose Joined is on or after Mar 1, 2024" |
| is at most · on or before | "whose Pledge amount is 500 or less", "whose Joined is on or before Mar 1, 2024" |
| is between | "whose Pledge amount is between 100 and 500" |
| is one of | "whose Church is Grace or Hope" |
| is not one of | "whose Church is not Grace or Hope (or not filled in)" |
| is filled in | "who have Board member filled in" |
| is empty | "who have no Church filled in" |

- The same clause names a list made this way: "Church is Grace or Hope".
- In the window, a condition's row reads the same way, starting with the field: "Church is Grace or
  Hope".

## When a field changes

| Change | What the list does |
|---|---|
| Renamed | Keeps working; the new label shows everywhere. |
| Deleted, used in a condition | "This list needs attention." / "It uses a tag, teammate or field that is no longer here, so it shows no one until that is fixed." (1a's sentence, widened), with Change who is on it (maker) or "Ask Dana to fix it." No count. It never runs without the condition. |
| Deleted, used only as a column | 1a's line: "1 column on this list is no longer available and was left out." |
| A choice removed that a condition names | Needs attention, as above. In the window the choice reads "Grace (no longer offered)", still ticked, so the maker can untick it and save. |
| A kind different from when the list was saved (cannot happen today) | Needs attention, as above. |

## Group email

A list or report with field conditions is offered as a Mailings group like any other list that can
be re-run. Mailings runs it with Reports' own rules, so the group is exactly the list. A list with
no conditions (everyone) is still never a group.

## States

1a's states (`donor-lists.md` → States) apply unchanged, with two widened:

- **Needs attention** also covers a field, as in the table above.
- **May be incomplete**: a field condition is checked after the report engine's read, like "Looked
  after by". A list whose only conditions are field conditions gives the engine nothing to filter,
  so every person is read and the count is stated. When a field condition sits beside a condition
  the engine reads, in an organisation of more than 5,000 people, the list shows the line and no
  count.

## Rules

- A list only reads. Nothing here writes donor data or changes a field.
- Every read is filtered by the session's organisation. A condition's or column's field must be
  one of that organisation's fields, of the same kind, checked on the server every time the list
  runs and every time it is saved.
- A field condition is never dropped. A list that cannot check one shows no one and says why.
- The count on Donors equals the count in Reports and the size of the Mailings group for the same
  list.
- No field's label or answers are sent to any AI model. Asking Scout for a list is slice 2, which
  will hide choices behind placeholders.
- No schema change.

## Keyboard and screen readers

- Each rule's input is labelled with the field and the rule ("Pledge amount, at least"). The
  "between" pair are "from" and "to".
- A wrong input ("Enter a number.", "Enter a date.", "Tick at least one choice.") shows under it
  and is tied to it with `aria-describedby`. "Show these people" stays enabled; pressing it moves
  focus to the first wrong input.
- The choice ticks are a group named by the field.
- Every control is at least 44px and has a visible focus ring, in light and dark.

## Phone (under 768px)

The window's rows and inputs are 44px tall. A choice field's ticks are a list inside the window,
not a popover. Everything else is as `donor-lists.md` → Phone.

## What must stay true

- With no fields, Donors, Columns and the conditions window look exactly as in 1a.
- 1a's "What must stay true" holds, with "a condition is never dropped" now covering fields.
- Mailings, Reports and Donors agree on who is on a list with a field condition (a browser test
  compares the three).

## Left out on purpose

Nothing is on screen that is not real. These wait:

- Sorting by any added column; a field column in Reports' own result table (fields are columns on
  Donors lists only).
- Relative dates ("in the last 30 days"), birthdays and anniversaries.
- Warning, when a field is deleted, how many lists use it.
- Fields on gifts; checkbox fields (no such kind exists).
- Asking Scout for a list (slice 2); fields in the phone app.

## Where this departs from the ui-ux-pro-max recommendation

- The skill favours a separate filter panel. Field rules stay in the one conditions window, so
  Reports and Donors keep a single editor.
- The skill suggests chips for values from a fixed set. Choices show as plain text, because chips
  already mean tags on this table.
- The skill suggests validating on blur. Inputs are checked when "Show these people" is pressed and
  then on every change, because the window is short and the rows sit next to each other.

## As built

Words and choices added while building, beyond the plan's own list:

- The rule menu in a field row is named "Rule". A choice field's ticks are a group named
  "{field}, one of" or "{field}, not one of", because the row itself is already named by the field.
- A row whose field was deleted reads "A field that was removed" and offers only Remove.
- The "is between" pair reads "{from} and {to}" on one line from 768px; two dates sit together on
  the line under the rule.
- A number box does not take a negative number (the window's existing number box does not).
- In Reports, a saved report whose field was deleted opens as nobody, and its sentence names
  a "removed field" ("…whose removed field is Grace"). "Needs attention" shows on Donors only, as for a deleted tag.
- A column remembered in a browser tab for a field deleted since is not drawn and is not saved.
