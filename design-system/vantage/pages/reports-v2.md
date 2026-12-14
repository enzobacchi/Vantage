# Reports (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the old Reports unchanged.
> Reference: canvas board "Reports" (`Reports.dc.html`) on page "Round 2 — blank page".
> The file is named `reports-v2` because `frontend/lib/reports/` is the report engine both versions share.

## Purpose

Ask a question about my donors, see the answer as one sentence and a list of people, and keep the answers I will want again. The page starts as a question box and three suggestions; the conditions behind an answer, folders, ready-made reports and spreadsheet upload open only when asked for.

A report here is a list of people. Totals, comparisons and trends are Scout's chat's job, and the page says so and hands the question over.

## Sections, in order

1. **Header** — "Reports".
2. **Ask** — a labelled box "Ask a question about your donors or giving" (visible label, not a placeholder; the placeholder is an example: "Who gave last year-end but not yet this year?"), an outlined **Ask** button (Enter also asks), then "Or try:" and three suggestion chips, then a text button "Build one by hand".
3. **Answer** — only once something has been asked, picked or opened:
   - Scout's sentence (`ScoutLine`, size `summary`).
   - The understood line, in the sans: "Showing: gave last year-end · more than $500 then · no gift this year so far", with a text button **Change**.
   - Actions: **Save this report** (the page's one filled button, only while the answer is unsaved; a saved report with edits shows **Save changes** instead), Share (saved reports, teams of two or more), Export.
   - The list (below).
4. **Saved reports** — folder chips (only when the organisation has a folder), then a ruled list.
5. **Shared with you** — a ruled list. Only when the team has two or more people.
6. **More** — two text buttons: "Ready-made reports" and "Bring in a spreadsheet".

## The suggestions

No AI model is called for these. Each is a fixed set of conditions.

| Chip | Conditions |
|---|---|
| Who gave last year-end but not yet this year? | Gave last year-end (October to December) · no gift this year so far |
| Who gave for the first time this month? | First gift this month so far |
| Which monthly givers missed a gift? | Monthly givers who missed a gift (Home's rule: six months in a row, then nothing in the last two months or this one) |

## Conditions

Everything a report can ask for. The same list is what Scout may answer a question with, what **Change** and **Build one by hand** edit, and what a saved report stores. At most twelve; all must be true.

| Condition | Choices |
|---|---|
| Gave | a period; optionally an amount in that time: any amount · at least · more than |
| Did not give | a period |
| Lifetime giving | at least · more than · at most · less than · exactly · between, an amount |
| Last gift amount | the same choices |
| Last gift date | in a period · before a date · after a date |
| First gift | in a period · before a date · after a date |
| Number of gifts (all time) | at least · more than · at most · less than · exactly · between, a count |
| City | contains · is, text |
| State | one state |
| Zip code | contains, text |
| Paid by | one payment method, from the ones gifts are recorded with (check, cash, credit card, debit card, ACH, wire, bank transfer, Zelle, online, PayPal, Venmo, donor-advised fund, other) |
| Tagged | one or more tags (any of them) |
| Lapsed, Lost, New or Active | one. These are the lifecycle the report engine computes, not "Where they stand" on Donors |
| Looked after by | You · a teammate · No one. Teams of two or more only |
| Monthly givers who missed a gift | (no choices) |

The organisation's own fields are conditions too (slice 1b, `pages/donor-lists-fields.md`): one per field, after the rows above, with their own clauses.

One each of: City, State, Zip code, Paid by, Tagged, Number of gifts, First gift, Lapsed/Lost/New/Active, Looked after by, Monthly givers. Gave and Did not give may repeat.

**Periods** are named so a saved report keeps moving with the calendar: this year so far · last year · this month so far · last month · the last 12 months · last year-end (October to December) · this fiscal year so far · last fiscal year (the two fiscal choices only when the fiscal year does not start in January) · between two dates. Named periods are worked out on the day the report is opened, in the viewer's time zone.

An amount "in that time" is the sum of that person's gifts dated inside the period, net of refunds.

## The list

A ruled table inside one hairline box.

| Column | Shows |
|---|---|
| Name | The person's name, a link to their profile. With `touchpoint_meter` on and a full meter, a "Ready to ask" chip beside it |
| Town | "Orlando, FL"; "—" when unknown |
| Gave {period} | Only when the report has a Gave condition: the sum in the first one's period, headed by that period ("Gave last year-end", "Gave Mar 1 to Apr 30, 2026") |
| Last gift | "$15,000 · Jun 12" this year, "$50,000 · Dec 18, 2025" otherwise; "—" when none |
| Owner | "You", a first name, or "No one yet" in `--ink-3`. Teams of two or more only |

- Opens on the Gave column, largest first, when there is one; otherwise Last gift, newest first. Name, the Gave column and Last gift sort from their headers and announce `aria-sort`.
- The first 8 rows, then "Showing 8 of 86" and a text button "Show all 86". After that, 50 a page with Previous / Next and "Showing 1–50 of 86".
- Never narrower than 720px (560px without the Gave and Owner columns). With less room it scrolls inside its own box with the Name column pinned; the page never scrolls sideways.
- A fixed copy (below) shows its stored columns as they are, first 100 rows, then "Show all".

## Scout's words

No AI model writes anything on this page. The model only chooses conditions from the table above; every sentence is filled in from the result, in Lora with the dot, and never states a number that is not in the data.

- The sentence is the count, then each condition as a clause: "86 people gave more than $500 last year-end and have not given yet this year."
- When the report has a Gave condition, a second sentence gives the sum for the first one: "Together they gave $131,750 then." For one person: "They gave $5,000 then."
- One person: "1 person gave for the first time this month."
- No conditions: "All 147 people on your list."
- Nobody: "No one matches that."
- More than 5,000 people in the organisation and a narrowing condition the engine applies late: the sentence drops the count and a sans line under it says "This list may be incomplete: Vantage reads 5,000 people at a time for this kind of question."
- The count in the sentence always equals the rows in the list.

Clauses (plural / singular follow the count):

| Condition | Clause |
|---|---|
| Gave | "gave last year-end", "gave this year", "gave between March 1 and April 30, 2026"; with an amount "gave more than $500 last year-end", "gave $500 or more this year" |
| Did not give | "have not given yet this year" / "has not given yet this year"; other periods "did not give last year", "did not give between …" |
| Lifetime giving | "have given $5,000 or more in all" |
| Last gift amount | "last gave $1,000 or more" |
| Last gift date | "last gave this month", "last gave before March 1, 2025" |
| First gift | "gave for the first time this month", "first gave before 2020" |
| Number of gifts | "have given 3 or more times" |
| City, State, Zip | "live in Orlando", "live in FL", "have a zip code containing 328" |
| Paid by | "have given by check" |
| Tagged | "are tagged Board", "are tagged Board or Volunteer" |
| Lifecycle | "are lapsed", "are lost", "are new", "are active" |
| Looked after by | "are looked after by you", "… by Dana", "have no one looking after them" |
| Monthly givers | "give monthly and missed a gift" |

A proposed report name is made the same way, without the count: "Gave last year-end, not yet this year".

## Asking

- While Scout works, the Ask button reads "Asking…" and is disabled; the answer area shows a skeleton. The answer region is `aria-live="polite"`, and focus moves to Scout's sentence when it arrives.
- **A list question**: the answer appears. Nothing is saved.
- **A totals or trend question**: "I can list people here. For totals and trends, ask Scout." with a secondary button "Ask Scout" (opens Scout's window with the question typed in). For a question about a campaign, also a text button "See Campaigns".
- **A question Scout cannot turn into conditions**: "I couldn't turn that into a report. Try other words, or build one by hand." with "Build one by hand".
- **Over the plan's monthly Scout allowance**: "You've used this month's Scout questions. The suggestions and "Build one by hand" still work."
- **Too many questions in a minute**: "Give it a moment, then ask again."
- Only the typed question is sent to the model, after donor, tag, campaign, fund and teammate names in it are swapped for placeholders. No donor record is sent. If the list of names cannot be loaded, the question is not sent and the page says "Couldn't ask Scout just now."

## Saving, sharing, exporting

- **Save this report** saves at once under the proposed name and shows a green line in place: "Saved as "Gave last year-end, not yet this year". It updates itself as gifts arrive." with **Undo**. A new report is private ("Only me").
- A saved report is live: opening it runs its conditions again. Nothing on the page shows a stored result for a report that has conditions.
- **A fixed copy** is a report with no conditions stored: an uploaded spreadsheet, a saved ready-made result, people picked on the map, a report from before conditions were kept. It says "A fixed copy from Mar 11, 2026" in place of Scout's sentence (sans, no dot), and can be viewed, exported, renamed, moved, shared and deleted, not changed.
- A saved report may also be a **list on Donors** (`pages/donor-lists.md`): it then keeps the columns it shows there, which Save changes and an export column choice here never remove, and it may have no conditions at all (everyone).
- **Share** opens a window: Only me · Everyone on the team · Specific people (tick names from the team). Only the person who made a report can change who sees it.
- **Export** opens a window: Spreadsheet (CSV) or PDF, and which columns, in four groups (name, contact, addresses, giving), with the last choice for that report remembered. Text cells a spreadsheet would run as a formula (starting with `=`, `+`, `-`, `@`, tab or carriage return) get a leading single quote.
- **Change** / **Build one by hand** open the conditions window: one row per condition in plain words, each with a remove button, "Add a condition" (a menu of the ones still allowed), and "Show these people" (the window's own filled button). Changing a saved report's conditions shows the new answer with **Save changes**; only its maker can save them, and anyone else gets **Save as a new report**.

## Saved reports and Shared with you

- Rows: the name (a button that opens it), then small text "Made by Dana · Nov 23" ("Made by you"; no name when unknown), who sees it ("Only me" · "Team" · "2 people"), and "Fixed copy" where it applies. Newest first.
- Row menu (a 44px "More" button with an accessible name): Rename · Move to folder · Share · Export · Delete. Rename, Share and Delete only for the maker (and for reports with no maker on record). Delete asks first, names the report, and uses `--red`.
- **Folders**: when the organisation has at least one, a row of chips above the list: All · one per folder. "Move to folder" lists the folders, "No folder" and "New folder…". With a folder chosen, a text button "Remove this folder" (asks first; its reports are kept, unfiled).
- **Shared with you**: reports made by someone else that you can see. Small text "Shared by Sam · Nov 20". Menu: Export only.
- Arriving from a link to a report (Scout's "Open" card, the map, the route planner) opens that report.

## More

- **Ready-made reports** opens in place under the lists (not in a window): today's four reports (retention, new donors, donors who came back, new donors by source) as they are in v1, in v2 colours. Saving one adds a fixed copy to Saved reports.
- **Bring in a spreadsheet** takes a `.csv` and adds it as a fixed copy.

## Rules

- One filled indigo button: "Save this report" (or "Save changes"), only while there is something unsaved. Ask is outlined. The confirm button inside a window is that window's own.
- Lora and the dot are for Scout's sentence only. The understood line, the fixed-copy line and every label are in the sans.
- Tables keep `tabular-nums` for money and dates.
- The Owner column, Share, "Shared with you" and "Looked after by" appear only when the team has two or more people. The "Ready to ask" chip only with `touchpoint_meter`.

## States

- **Loading**: a skeleton in the shape of the page; the answer has its own skeleton while a question runs.
- **Nothing saved yet**: "Nothing saved yet." / "Ask a question, or try one of the suggestions above."
- **No one matches**: Scout's sentence "No one matches that." with Change; no table.
- **Error**: the answer, Saved reports and Shared with you each fail on their own with "Couldn't load this." and Try again.
- **Saved**: Save confirms in place with Undo; rename, move, share, delete, upload and export confirm with a toast.
- **Gone**: opening a report a teammate deleted says "That report is no longer here." and the lists reload.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- "Draft an appeal to these people" (Mailings).
- Totals, comparisons and week-by-week reports as saved reports.
- "Opened today": when a report was last opened is not recorded.
- Menu badges.

Not carried over from the v1 screen: ticking several reports to move or delete at once; dragging a report onto a folder; dragging columns to reorder and stretching the preview window; the rows-per-page picker.

## Where this departs from the ui-ux-pro-max recommendation

- The skill suggests predictions as the user types. Each question costs a model call and a plan allowance, so the box asks on Enter or Ask, and the suggestions are fixed chips.
- The skill suggests shadcn's DataTable (TanStack) and react-hook-form. The list is a plain semantic table over pure, unit-tested sort and page functions, as on Donors; the conditions window is a short controlled list, validated by the same pure rules the server uses.
- The skill suggests bulk actions for lists. An organisation has a handful of reports; each has its own menu.
- The skill prefers cards for tables on phones. People compare rows here, so the table scrolls in its own box with the name pinned.
