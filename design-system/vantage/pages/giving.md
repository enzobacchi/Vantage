# Giving (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the old donations list unchanged.
> Reference: canvas boards "Giving trends" (`GivingTrends.dc.html`) and, for the tab bar and the hand-entry link only, "Giving" (`Giving.dc.html`), on page "Round 2 — blank page". There is no board for All gifts: it is designed from the job.

## Purpose

Two jobs, one tab each.

- **All gifts**: find a gift, fix its fund or campaign, mark it thanked, see whether it reached QuickBooks.
- **Trends**: is giving ahead or behind, which months, and what it is made of.

## Frame

1. **Header** — "Giving". Button: Add a gift by hand (secondary; opens the sheet described under "Add a gift by hand" below). There is no filled indigo button on this screen: entering by hand is never the front door.
2. **Tab bar** — All gifts · Trends. Real tabs (`role="tablist"`, arrow keys, Home and End, `aria-selected`), 44px tall, 8px apart, no line under the row. The current one is a soft pill like the current item in the menu (`--indigo-soft` fill, `--indigo-text`, weight 600, 12px corners); the others are `--ink-2`, with a `--surface-2` fill on hover (owner's choice, 2026-12-04). Built from one list of tabs so "Arrived" can be added as one entry. Giving opens on All gifts; the last tab used is remembered for the browser tab. `?tab=trends` in the address opens Trends once and is then removed from the address.

Each tab loads the first time it is opened and stays mounted.

---

## All gifts

### Sections, in order

1. **Show me** — a box labelled "Show me" with the placeholder "a name or an amount", a Filter button (secondary), and a row of shortcuts: Everything · Not thanked yet · No fund yet · Didn't reach QuickBooks.
2. **Active filters** — one removable chip per filter that is on ("Fund: General fund ×", "Jan 1 – Mar 31, 2026 ×"), then "Clear all". Hidden when nothing is on.
3. **Action bar** — only while a gift is ticked, above the list: "3 selected", Change fund, Change campaign, Change category, Change how it was given, Mark thanked, Clear thanked, Clear.
4. **List** — a ruled table inside one hairline box: tick-box · From · Date · Amount · Fund · Campaign · Thanked · QuickBooks. Fifty at a time, with "Showing 1–50 of 9,273" and Previous / Next under it.
5. **Details panel** — the selected gift, in a sheet from the right (440px; full width on a phone).

### Show me

- Typed text is read one of two ways. If the whole of it is an amount ("500", "$1,000", "250.50"), the list shows gifts of exactly that amount. Otherwise every word of two letters or more must be found in the giver's name; case is ignored. At most 100 characters. The list updates 300ms after typing stops.
- The shortcuts are presets of the filters, not a second mechanism:

| Shortcut | Sets |
|---|---|
| Everything | Clears the words and every filter |
| Not thanked yet | Thanked: Not yet |
| No fund yet | Fund: No fund yet |
| Didn't reach QuickBooks | QuickBooks: Didn't go through. Shown only when the organisation has at least one such gift |

A shortcut is shown switched on when the filters equal exactly its preset (words aside). Everything is on when no filter is on. Pressing a shortcut that is on switches it off (back to Everything).

### Filter

A window titled "Filter" ("Narrow the list of gifts."; confirm "Show gifts") with one control per line, each with a visible label:

| Filter | Choices |
|---|---|
| Dates | Any time · This year · Last year · Between two dates. "Year" is the organisation's fiscal year, and reads "This fiscal year" when that does not start in January |
| Fund | Any · No fund yet · each fund |
| Campaign | Any · No campaign · each campaign |
| Category | Any · No category · each category |
| How it was given | Any · each of the fourteen payment methods, by its label below |
| Thanked | Any · Thanked · Not yet |
| QuickBooks | Any · Sent to QuickBooks · Waiting to go · Didn't go through. Only when the QuickBooks column shows |

Changing the words, a shortcut or a filter goes back to the first page and clears the ticks.

### The list

| Column | Shows |
|---|---|
| From | The giver's name; "No name on record" in `--ink-3` when the gift has no donor. The name is a button that selects the gift |
| Date | "Dec 1" in the current calendar year, "Dec 1, 2025" otherwise; "—" when there is none. Never shifted by time zone |
| Amount | "$1,000", cents only when present; right-aligned, `tabular-nums` |
| Fund | The fund's name; "No fund yet" in `--ink-3` |
| Campaign | The campaign's name; "—" (read as "No campaign") |
| Thanked | "Thanked Dec 2" with a check, or "Not yet" |
| QuickBooks | One of the five states below |

- The QuickBooks column shows only when the organisation is connected to QuickBooks or has a gift with a push status. Otherwise the state is in the details panel only.
- Sorting: Date (newest, then oldest) and Amount (largest, then smallest), from the column headers, announced with `aria-sort`. The page opens on Date, newest first. Gifts on the same day keep a fixed order (most recently entered first).
- Clicking a row, or pressing the name, selects the gift and opens the details panel; the selected row is `--indigo-soft`.
- Tick-boxes are their own 44px targets and do not select the row. The header tick-box ticks the rows on screen. Fifty at most.
- The table is never narrower than 900px (780px without the QuickBooks column). With less room it scrolls inside its own box, and the tick-box and From columns stay pinned. The page itself never scrolls sideways.

### QuickBooks states

One state per gift, the first that applies. Always words, never colour alone.

| State | Rule | Looks |
|---|---|---|
| Didn't go through | Push status is failed | `--red` text with an alert icon; the reason and Try again are in the details panel |
| Waiting to go | Push status is pending | `--ink-2` with a clock |
| Sent to QuickBooks | Push status is synced | `--green` with a check |
| Came from QuickBooks | The gift's source is QuickBooks | `--ink-2` |
| Not in QuickBooks | Everything else | `--ink-3` |

### How a gift was given: labels and groups

| Stored | Label | Group (Trends) |
|---|---|---|
| `check` | Check | Checks |
| `credit_card` | Credit card | Cards |
| `debit_card` | Debit card | Cards |
| `ach` | ACH | Bank transfers |
| `wire` | Wire | Bank transfers |
| `bank_transfer` | Bank transfer | Bank transfers |
| `zelle` | Zelle | Bank transfers |
| `online` | Online | Online |
| `paypal` | PayPal | Online |
| `venmo` | Venmo | Online |
| `daf` | Donor-advised fund | Donor-advised funds |
| `cash` | Cash | Cash |
| `other` | Other | Other |
| `quickbooks` | QuickBooks (no method recorded) | Other |

Anything else is shown sentence-cased and grouped under Other.

### The details panel

Heading: "$1,000 from Sam Okafor" ("$1,000, no name on record"), then the date in full ("November 28, 2026").

A ruled list, label on the left, value on the right:

- How it was given
- Fund, with Change
- Campaign, with Change
- Category, with Change
- Note: the gift's memo and notes. A memo that is only a QuickBooks reference (`qb_sales_receipt_id:…`, `qb_invoice_id:…`) is not shown. Left out when empty.
- Check number, when there is one
- Thanked: "Thanked on December 2, 2026 by Dana" with Clear, or "Not thanked yet" with Mark thanked
- QuickBooks: the state. For Didn't go through, the reason QuickBooks gave, and Try again
- Came in through: QuickBooks · Entered by hand · Spreadsheet import · Voice entry · Sample data

Under the list: Open profile (secondary; hidden when the gift has no donor).

### Actions and their windows

- **Change fund / campaign / category**: a list of the organisation's options plus "No fund" ("No campaign", "No category"). Confirm reads "Move 3 gifts". If any of the gifts was sent to QuickBooks, the confirmation adds: "QuickBooks keeps the old value for gifts already sent."
- **Change how it was given**: Check, Cash, Zelle, Wire, Venmo, Donor-advised fund, Other (the values the existing action accepts). Confirm reads "Change 3 gifts".
- **Mark thanked**: a field "Thanked by" with the viewer's name filled in, optional. Only gifts not yet thanked are marked; when some already are, the window says so: "2 of these are already thanked and will be left as they are." When all are: "These are all thanked already." with Close only.
- **Clear thanked**: asks first: "Clear the thanked mark on 3 gifts? The date and who thanked them will be removed." Not red: nothing is deleted.
- **Try again** (QuickBooks): shows a spinner, then the new state. A second failure shows the new reason in place. Only a push that failed can be sent again; the server refuses any other gift, so nothing is ever sent to QuickBooks twice.
- A gift with no donor on record cannot be changed or have its thanked mark cleared yet (the existing actions find a gift through its donor). The toast says so: "Moved 2 of 3 gifts to General fund" / "Gifts with no name on record can't be changed yet."
- After a change made from the details panel, the panel closes if the gift no longer matches what the list is showing.

### States

- **Loading**: a skeleton in the shape of the page. While a new page or search loads, the list dims and keeps its rows.
- **No gifts at all**: "No gifts yet." / "Connect QuickBooks and they arrive on their own, or add one by hand." with Add a gift by hand.
- **Nothing matches**: "No gifts match that." / "Try a shorter name, or clear a filter." with Show everything.
- **Error**: the list fails on its own with "Couldn't load this." and Try again. The header and tabs stay.
- **Saved**: a toast ("Moved 3 gifts to General fund", "Marked 3 gifts as thanked" with Undo, "Cleared the thanked mark on 3 gifts"), then the list reloads quietly. The Undo toast goes by itself after six seconds (owner's call, 2026-12-04; Clear thanked is the way back later). Undo clears only the gifts that action marked, and only if nobody has changed them since. The details panel does not block the page, so Undo can be pressed while it is open.
- **Already handled elsewhere**: if a teammate thanked the gifts first, the toast says "Already thanked." and the list reloads. Nothing is overwritten.
- The list reloads quietly when the screen is returned to after a minute away.
- Words, filters, sort and page are remembered for the browser tab.

---

## Trends

### Sections, in order

1. **Period** — a dropdown (secondary button with a calendar icon): "This year", then each earlier year back to the organisation's first gift (ten at most), newest first. A year in between with no gifts is still listed, and says so. Years are the organisation's fiscal years: "2025" for a January year, "FY 2025–26" otherwise.
2. **Scout summary** — one summary line (`ScoutLine` size `summary`).
3. **Running total by month** — a card, full width.
4. **Month by month** (wide) beside **Key numbers** (narrow); one above the other below 1024px.
5. **How gifts were given** beside **By fund** — two `--surface` panels; one above the other below 900px.

### What a period means

- **This year**: the fiscal year so far, up to today in the viewer's time zone, compared with last fiscal year up to the same day. The running-total chart also shows two years ago.
- **An earlier year**: that whole fiscal year, compared with the whole year before it.
- "Last year" below always means the fiscal year before the one chosen.
- A month is **finished** when the period's last day is on or after the month's last day. Only finished months are compared one against another.

### Scout's words

No AI model writes the page. The summary is up to three sentences filled in from database numbers, in Lora with the dot. It never states a number that is not in the data. Money is in whole dollars.

**First sentence** (this year so far against last year to the same day):

| Situation | Sentence |
|---|---|
| Nothing this year and nothing last year | "No gifts have arrived yet this year." (nothing follows) |
| Nothing last year to this date | "$48,200 has arrived so far this year. There is nothing at this date last year to compare it with." (nothing follows) |
| Ahead | "You are $41,860 ahead of this date last year, up 11%." |
| Behind | "You are $12,300 behind this date last year, down 4%." |
| The same to the dollar | "You are level with this date last year, at $371,000." |

The percentage is rounded to a whole number and left out when it rounds to zero.

**Second sentence**, only when at least two months are finished and last year had gifts in them. A month "beat" last year when it brought strictly more:

| Situation | Sentence |
|---|---|
| All beat | "All eleven finished months beat last year." |
| None beat | "None of the eleven finished months beat last year." |
| Some | "Ten of the eleven finished months beat last year." |

Numbers up to twelve are written as words.

**Third sentence**, only when some months beat last year and some did not:

| Situation | Sentence |
|---|---|
| Exactly one finished month did not beat last year, and it brought less | "November is the one that came in under, by about $9,000." |
| More than one | "October was furthest under, by about $9,000." (the largest shortfall) |

The shortfall is rounded to the nearest $1,000 with "about" when it is $1,000 or more, and given exactly without "about" below that. If no finished month brought less (they only tied), there is no third sentence.

**For an earlier year** the same rules apply to the whole year, in the past tense and naming the years: "2025 finished $41,860 ahead of 2024, up 11%." / "2025 finished $12,300 behind 2024, down 4%." / "2025 finished level with 2024, at $455,000." / "2025 brought in $455,000. There is nothing in 2024 to compare it with." / "Ten of the twelve months beat 2024." / "November was the one that came in under, by about $9,000."

### Running total by month

- Three lines over the twelve months of the fiscal year. This year: `--indigo`, 3px solid, stopping at the current month with a filled dot. Last year: `--ink-3`, 1.5px solid. Two years ago: `--ink-3`, 1.5px dashed.
- Legend above the chart, each entry a sample of its line, a label and a figure: "This year $412,860" · "2025 at this date $371,000" · "2024 at this date $300,000". For an earlier year: "2025 $455,000" · "2024 $388,000" · "2023 $301,000".
- Direct labels: this year's figure beside its dot; each finished year's final total at the right end of its line ("2025 · $455k").
- A dotted vertical marker "Today, Dec 3" at the current month (this year only).
- Left axis: five steps from $0 to a round number above the largest value, in short form ("$400k"). Month names under the chart; the current month's name is bold.
- The chart is `role="img"` with a text summary that states the three figures and the finished years' totals.
- Hover (or tap) anywhere on the plot: a guide line and a dot on each line at the nearest month, and a tip with "End of March" (finished), "March so far" (current) or "March" (still to come) and each year's running total. The chart box takes focus; Left and Right step through the months, Home and End jump, Escape hides the tip; the tip is also read out politely.
- Under the chart, "See the numbers" opens a table of the running totals (month, this year, last year, two years ago).
- Below 720px of room the chart scrolls inside its own box.

### Month by month

- A pair of bars per month: last year outlined (`--ink-3` stroke on `--bg`), this year filled `--indigo`. Told apart by fill as well as colour.
- Above each finished pair, the gap: "+$4k", "−$9k" (a true minus sign), "level" when equal. Compact form above $1,000, exact below.
- A month still to come shows last year's bar only. The current month, while unfinished, shows this year's bar so far and no gap.
- Legend: "This year", "Last year", "Numbers show the gap".
- While the current month is unfinished, a note under the chart: "December so far: $12,000. Last December brought $84,000 in all."
- Hover (or tap) a month: a soft `--surface-2` band behind its bars and a tip with this year, last year and, for a finished month only, how far over or under last year it came. The current month says "December so far" and "All of last December". Same keyboard as the running total.
- `role="img"` with a text summary; "See the numbers" opens a table (month, this year, last year, gap).

### Key numbers

A table: measure · this year · last year · change. Sub-heading "Against the same date last year" ("Against 2024" for an earlier year). Column heads are the years' labels for an earlier year.

| Measure | Meaning | Format |
|---|---|---|
| Donors who gave | Different donors with a gift in the period | 1,284 |
| New donors | Donors whose first gift on record falls in the period | 186 |
| Gifts per donor | Gifts from known donors ÷ donors who gave | 2.3 |
| Average gift | Total ÷ gifts | $142 |
| Median gift | The middle gift | $75 |
| People giving monthly | Donors with a gift in each of the last three finished calendar months on the period's last day (early in a year these can be the last months of the year before; the caption names them) | 148 |

- Change is the difference in the measure's own unit: "+72", "+$3", "+0.1", "−$5"; "No change" when equal; "—" when last year has nothing.
- Under the table, small: "People giving monthly gave in each of September, October and November."
- A row whose number could not be loaded is left out; the rest of the table still shows.

### How gifts were given

Ruled bars, one per group from the table above, largest first; groups with nothing are left out. Each row: the group's name, its total, and a 10px pill bar (`--surface-2` track, `--indigo` fill) sized against the largest group. The total is always written, so the bar is never the only signal. Covers the chosen period.

### By fund

The same bars for the six largest funds, then "Everything else" (the rest added together), then "No fund yet" when any gift in the period has no fund. "No fund yet" is a link: it opens All gifts with Fund: No fund yet and the period's dates set.

### States

- **Loading**: a skeleton in the shape of the tab. Changing the period dims the page until the new numbers arrive.
- **No gifts at all**: Scout's line says so, and the cards are replaced by "No gifts yet." / "Connect QuickBooks and they arrive on their own, or add one by hand."
- **Nothing in the chosen period's breakdowns**: the panel says "Nothing arrived in this period."
- **Error**: each section fails on its own with "Couldn't load this." and Try again. If the pacing numbers fail, Scout's line, both charts and the key numbers show one error between them.
- The chosen period is remembered for the browser tab. The tab reloads quietly when returned to after a minute away.

---

## Rules

- No filled indigo button on Giving. The confirm button inside a window is that window's own.
- Lora is for Scout's summary only. Labels the system fills in ("Showing 1–50 of 9,273", "Fund: General fund") are interface text, in the sans.
- Every number on Trends is added up in the database; the page never sums rows in the browser.
- A negative amount (a refund) is added like any other gift, as on Home's giving card, so the two cannot disagree.
- Trends shows for every v2 organisation. `giving_pacing` decides only Home's card.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- The "Arrived" tab, tags Scout chose and "Approve all" (the giving inbox).
- "Share this view" (nothing can be shared outside Vantage yet).
- "See campaigns and goals" under By fund (until the Campaigns screen exists).
- Stripe, Give Lively and Stock as places gifts came from.
- The menu badge "12 new".
- Changing a gift's amount or date, and deleting a gift (no such action exists).
- A total for the gifts that match a search ("180 gifts" is shown, "$24,300" is not).

Not carried over from the v1 list: the choice of 25, 50 or 100 rows a page.

## Add a gift by hand (release 2)

The job: someone has a cheque, cash or a stack of envelopes and wants them in Vantage without leaving the list. It is a sheet, not a page, and never the front door: the button stays secondary.

- **Where it opens**: a sheet from the right, 440px beside the list, the full width of a phone (the same frame as the gift details panel). It does not block the page and never closes on a click outside, so a half-typed gift is not lost. Opened by the header button, the two empty states, the search window's "Add a gift by hand", Home's links, and the address `/dashboard?view=donations&add=1` (the word `add` is taken out of the address once it has opened). The old address `/dashboard/donations/entry` brings a v2 organisation here with the sheet open.
- **Fields, in order**: Who gave it (search by name or email, six matches at most, or "Add someone new", which opens the donors list's own Add a person window and comes back with that person chosen) · Amount ($ in front; commas and a typed $ are accepted) and Date (today in the viewer's time zone; any real day up to a year ahead) · How it was given (Check first) · Fund, Campaign, Category (each optional: none, one of the organisation's own, or "New fund…" named in place) · Note (optional, 500 characters).
- **Buttons**, held at the foot of the sheet so they are always in reach: Cancel (reads "Done" once a gift has been added; left out on a phone, where the X closes) · Save and add another (secondary) · Save gift (the sheet's one filled button). Enter in a one-line field saves and closes; Cmd or Ctrl with Enter saves and readies the next.
- **Save and add another** keeps the date, the method and the three labels, clears the person, amount and note, puts the cursor back in Who gave it, and counts: "2 gifts added so far."
- **What is said**: on save a toast, "Added $50 from Jane Smith", and the list and Trends behind the sheet reload. What is missing is said under its own field, and the cursor goes to the first one. A label or person removed by someone else meanwhile is said in words, and the lists are read again.
- **Left out**: a check number, an anonymous tick, a pledge, attaching a receipt, changing or deleting a gift afterwards, and Scout reading a photo of a cheque.

## Where this departs from the ui-ux-pro-max recommendation

- The skill suggests a chart library with hover tips. The two charts are drawn as SVG from a small tested geometry module: exact line styles, direct labels for the key values, and a "See the numbers" table under each chart for touch and screen readers. Hover tips were added on the owner's request (2026-12-04), drawn by the same code (`components/v2/giving/chart-tip.tsx`), with the table kept.
- The skill prefers server components and state in the address. This page follows the other v2 screens (a client switch on the frame's `ui`, so v1 and v2 share one address and v1 stays byte-for-byte the same) and keeps its state for the browser tab, because every dashboard view shares that address and its parameters leak between views.
- The skill suggests cards for tables on phones. People compare rows here, so the table scrolls in its own box with the giver pinned.
- The skill suggests clickable legends and sort controls on bar charts. Three lines and seven bars do not need them.
