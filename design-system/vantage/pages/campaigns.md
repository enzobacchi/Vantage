# Campaigns (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations have no Campaigns page: the address answers "not found".
> Reference: canvas board "Campaigns" (`Campaigns.dc.html`) on page "Round 2 — blank page".

## Purpose

Am I on track, and who should I reach? The page shows each campaign against its goal, tells the fundraiser in one sentence whether giving is ahead of or behind a steady pace, and lists the people who gave in the same weeks last year and have not yet given this time.

A campaign is a campaign label (the same label a gift is tagged with) that may also carry a goal, a start date and an end date. Only the name is required.

## Sections, in order

1. **Header** — "Campaigns", then one line (see "The header line"). Button: Start a campaign (secondary; filled only in the empty state).
2. **Lead campaign** — one campaign opened in full: name, a pill, the dates, the raised figure with "raised of $100,000" and the percent, the progress bar, Scout's line, the chart with its legend, and three figures: People who gave, Gifts, Largest gift. Text button: Change goal or dates.
3. **Gave last year, not yet this year** — only for a running lead campaign with both dates that lasts a year or less. Title: "Gave in these dates last year, not yet this year". Under it: "86 people · $131,750 between them, November 1 to December 31, 2025". Rows: initials, name (a link to the profile), a "Ready to ask" chip when their meter is full, one line about their giving in last year's dates. One action per row: Reach out. Five rows, then "See all 86" opens the rest in place, fifty at a time. When nobody is on the list the whole section is left out (the page cannot tell "nobody gave last year" from "everyone has given again", so it says neither).
4. **Other campaigns** — a panel for every other campaign that has a goal or a date: name, a status, the bar when there is a goal, the amounts. Pressing a panel opens that campaign as the lead.
5. **No goal yet** — a ruled list of labels with no goal and no dates: name, "$12,300 from 41 gifts · last gift Nov 28" ("No gifts yet" when there are none). Button per row: Set a goal.

The campaign window (Start a campaign, Set a goal, Change goal or dates): Name, Goal, Starts, Ends, and the line "Gifts tagged to this campaign and dated from the start to the end count toward it." Buttons: Cancel, Save ("Start campaign" when new).

## What counts

- **Raised**: gifts tagged to the campaign and dated from the start to the end, both days included. With no start, everything up to the end; with no end, everything from the start; with no dates, every tagged gift. It equals what the Giving list shows for the same campaign and dates.
- **Gifts**: the number of those gifts. **People who gave**: the different people among them. **Largest gift**: the largest of them, with the person's name linked to their profile; "$5,000 · given anonymously" when the gift is marked anonymous.
- Pledges do not count. Payments on a pledge count once they arrive and are tagged.
- A gift dated after today counts in Raised (the Giving list counts it too) but not in the pace or the forecast.
- "Today" is the viewer's own date.

## Which campaign leads

The campaign named in the address (`?campaign=`), when it has a goal or a date. Otherwise the first of:

1. running, with a goal and both dates: the one that ends soonest;
2. any other running campaign: those with an end date first (soonest end), then by amount raised;
3. not started yet: the one that starts soonest;
4. finished: the one that ended most recently.

A campaign is **running** when today is on or after its start (or it has no start) and on or before its end (or it has no end). **Not started** when the start is after today. **Finished** when the end is before today. With no campaign that has a goal or a date, there is no lead and the page is the header and "No goal yet".

## What a card shows

| Has | Bar and percent | Scout's line | Chart | Last-year list |
|---|---|---|---|---|
| Goal and both dates, 14 days or more | yes | pace, and forecast when allowed | yes | when running and a year or less |
| Goal and both dates, under 14 days | yes | plain | no | when running |
| Goal, missing a date | yes | plain | no | no |
| Dates, no goal | no; a text button "Set a goal" | plain | no | when running, both dates, a year or less |

The percent is whole and rounded down, so it never reads 100% before the goal is met; at or over the goal it is the true whole percent (106%). The bar is full at or over the goal.

## Scout's words

No AI model writes the page. Each line is filled in from database numbers, in Lora with the dot. Exact amounts are whole dollars; a figure Scout worked out says "about" and is rounded (to $10 under $1,000, to $100 under $100,000, to $1,000 above). Dates read "December 14" in this year and "June 30, 2027" otherwise.

Pace needs a goal, both dates and at least 14 days from start to end. **Steady pace** is the goal spread evenly over the days of the campaign: on day *e* of *D* it is goal × *e* ÷ *D*, counting today as a whole day. **If giving holds** is the average per day so far (what has arrived by today ÷ days so far) carried forward. A forecast also needs 7 days gone, 3 gifts arrived and an average above zero, and is not made on the last day (there is nothing left to forecast).

The first that applies:

| Situation | Line |
|---|---|
| Not started | "Starts on November 1." |
| Finished, with a goal, over | "Finished on December 31. $104,000 raised, $4,000 over the goal." |
| Finished, with a goal, exactly | "Finished on December 31. $100,000 raised, the goal exactly." |
| Finished, with a goal, short | "Finished on December 31. $92,000 raised, $8,000 short of the goal." |
| Finished, no goal | "Finished on December 31. $42,300 raised from 61 gifts." |
| Running, goal and both dates, goal met by today | "The goal was met on December 14, with 17 days to spare." ("with 1 day to spare"; "the last day" when it was met on the end date) |
| Running, pace applies, nothing arrived | "Nothing has arrived yet. A steady pace would be about $4,900 by today." |
| Running, pace applies | "You are $19,220 ahead of a steady pace." or "You are $8,400 behind a steady pace." or, within 1% of the goal either way, "You are right on a steady pace." |
| …and a forecast is allowed, inside the dates | adds "If giving holds at this rate, the goal is met around December 14." |
| …and a forecast is allowed, past the end | adds "If giving holds at this rate, you would reach about $81,400 by December 31." |
| Running, goal, no pace, goal met | "The goal is met. $252,000 raised, $2,000 over." ("The goal is met. $250,000 raised." when exact) |
| Running, goal, no pace | "$182,000 raised and $68,000 to go, with 208 days left." (no end date: "$182,000 raised and $68,000 to go."; the last day: "$2,400 raised and $7,600 to go. Today is the last day.") |
| Running, no goal | "$12,300 raised from 41 gifts, with 31 days left." (no end date: "$12,300 raised from 41 gifts so far.") |
| Running, no pace, nothing arrived | "Nothing has arrived yet." then, with an end date, "31 days left." |

"The goal was met on" names the day the running total reached the goal and stayed there. A total that reached the goal and was later pulled back under it (a refund) is not met.

A row in the last-year list: "Gave $2,500 on December 20, 2025" for one gift; "Gave $3,100 in 3 gifts" for more. These are interface text, in the sans.

## The header line

- No labels at all: no line (the empty state).
- Labels, none with a goal or a date: "5 campaigns, none with a goal yet" ("1 campaign, no goal yet").
- Otherwise the parts that are not zero, in words up to ten: "Two running, one starting soon, one finished this year". "Finished this year" is the calendar year. With none of the three: "None running".

## Pills, statuses and amounts

- Lead pill (outlined): "31 days left", "1 day left", "Last day", "Starts March 1", "Finished December 31". No pill for a running campaign with no end date.
- Lead dates: "November 1 to December 31"; "Since November 1"; "Until December 31". The year is added when it is not this year.
- Other campaigns, status: running with an end more than 60 days away "Ends June 2027"; nearer "31 days left" / "Last day"; no end "No end date"; not started "Starts March 1"; finished "Finished in August" (with the year when it is not this year), plus ", goal met" in `--green` with a check icon when there was a goal and it was reached.
- Amounts: "$182,000 raised", then with a goal "of $250,000 · $68,000 to go", "of $40,000 · $2,300 over" or "of $40,000 · goal met".
- Order of other campaigns: running (soonest end first, no end date last), not started (soonest first), finished (most recent first). Six finished ones, then "Show 4 earlier campaigns".
- Order of "No goal yet": most raised first, then by name.

## The chart

Drawn as SVG from a pure function (no chart library), only for a campaign with a goal, both dates and at least 14 days, once it has started.

- **Raised so far**: the running total day by day, `--indigo`, 3.5px solid, with a filled dot on today.
- **If giving holds**: from today's dot to the forecast point (the goal on the forecast day, or the projected amount on the end date), `--indigo`, 2px dotted, ending in a hollow dot. Only when a forecast is allowed.
- **Steady pace to the goal**: from zero at the start to the goal at the end, `--ink-3`, 1.5px dashed, with a small hollow dot on today.
- The goal is a hairline across the top labelled "$100,000 goal"; today is a faint dotted upright.
- Direct labels: today's raised figure (bold, `--indigo-text`), "$49,180 at a steady pace", and "Goal around Dec 14" or "About $81,400 by Dec 31". Date labels under the axis: the start, "Today, Nov 30" (bold), the end, and up to two in between when there is room. A label sits beside its dot where no line runs: the higher of today's two dots is labelled up and to the left, the lower down and to the right. Label text carries a halo in the page colour, so a line that must pass behind it does not strike it through.
- A finished campaign shows the whole raised line and the steady line, no today marker and no forecast; the final figure is labelled.
- A legend under the chart names each line beside a sample of its style: Raised so far · If giving holds · Steady pace to the goal.
- The chart is `role="img"` with a sentence that states the numbers: "Year-end 2026 since November 1. Raised $68,400 by November 30, against $49,180 at a steady pace toward the $100,000 goal. At this rate the goal is reached around December 14."
- When the chart itself has 576px or more (a container query, not the window: beside the menu the card is much narrower than the screen) it is drawn 688 units wide; below that it is redrawn 340 wide with three date labels and never shown wider than 440px, so its text stays near its drawn size. It never scrolls sideways. No label leaves the drawing.

## Rules

- No filled indigo button on this page except "Start a campaign" in the empty state. (The board's filled button is "Draft an appeal", left out below.) The Save button inside the campaign window is that window's own and is secondary.
- One big figure per card: the amount raised (44px in the lead card, 700, tabular figures). Everything else is body size or small.
- The progress bar is a 12px pill, `--surface-2` track, `--indigo` fill, `role="img"` with its numbers in the label ("Year-end 2026: $68,400 of $100,000, 68 percent"). No goal: no bar. It never turns green or marigold; "goal met" is said in words. Anything raised shows at least a full dot of fill, never a sliver.
- "Ready to ask" is the shared chip (marigold), shown only when `touchpoint_meter` is on and the person's meter is full. Reach out opens the quick log for that person and shows only when `quick_log` is on.
- Other campaigns are `--surface` panels with no border, in a grid that fits as many 320px columns as there is room for; each whole panel is one button. Lists are ruled, not boxed. Nothing is nested in a card.
- The campaign window: visible labels above each field; Goal is a text field with a "$" in front and a numeric keyboard, accepting "25000", "25,000" or "$25,000.50"; Starts and Ends are date fields; every field but Name may be left empty, and emptying one that was filled removes it. Errors sit under their field, are announced, and the first one takes focus. Saving shows "Saving…", then a toast: "Started Year-end 2026" or "Saved Year-end 2026".
- Messages: "Give the campaign a name." · "Keep the name under 80 characters." · "Enter the goal as an amount above zero, like 25000." · "That goal is too large." · "Enter a real date." · "The end date is before the start date." · "There is already a campaign called "Year-End Appeal". Find it on this page and change it there." · "That campaign is no longer here. Reload the page." · "Couldn't save that. Try again."
- Pressing a campaign puts it in the address and moves focus to the lead card's heading; Back returns to the one before.
- Every control is at least 44px tall. Money and counts use tabular figures. Sentence case everywhere.
- Widths: one column below 1024px. From 1024px the lead card puts the chart beside the three figures. The page is at most 1208px wide and never scrolls sideways.

## States

- **Loading**: a skeleton in the shape of the page. Opening another campaign keeps the page and shows short bars in the chart and the last-year list until they arrive.
- **No labels at all**: "No campaigns yet." / "Start one with a name. Add a goal and dates and Scout will tell you how the pace looks." with a filled Start a campaign.
- **Labels but none set up**: the header line and "No goal yet". No lead card.
- **Error**: the whole page fails with "Couldn't load this." and Try again only when the list of campaigns fails. The chart and the last-year list each fail on their own, the same way.
- **Not set up yet**: if the database change behind this page has not been applied, the page says "Campaigns are being set up. Try again in a few minutes." with Try again, and saving says the same.
- **Saved**: a toast, and the page reloads quietly. A new campaign with a goal or a date opens as the lead.
- **After a touchpoint is logged**, and when the page is returned to after a minute away, the page reloads quietly. A teammate's change shows on the next reload.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- "Draft an appeal to these 86 people", "Write personally" and "Nothing is sent until you have read and approved it": drafting is Mailings.
- "Plan the ask" on a ready person: the ask window lives on the Major gifts page and cannot yet be opened for one person from an address (and not everyone on this list is on that page). The chip stands alone; the name opens the profile.
- "212 gifts tagged to this campaign as they arrived" and "3 gifts might belong here · Confirm 3": suggesting a campaign for a gift is the Giving inbox. Nothing tags a campaign automatically today.
- "See the gifts": the Giving list cannot be opened on one campaign from an address.
- Pledges in the total, goals on funds, a campaign card on Home, a menu badge, deleting a campaign (Settings → Donation options does that), exporting the last-year list, Undo after saving (reopening the window is the undo).

## Where this departs from the board and from the ui-ux-pro-max recommendation

- **Board.** The chart reflows on a phone instead of scrolling inside its box. The page title is 36px (`MASTER.md`), not the board's 32px. The last-year list is titled by its rule ("in these dates last year") because not every campaign is a year-end one. There is no filled button, because the board's is left out.
- **Skill.** For a forecast it suggests a line with a confidence band, a toggle between actual and forecast, and tooltips. This page draws one plain dotted line and says the forecast in a sentence: the audience is not data-literate, a band would promise a precision the average does not have, and every key value is labelled directly so nothing depends on hover. For progress against a target it suggests a gauge or bullet chart; a pill bar with the amounts in words is the system's meter language and reads faster. It suggests a chart library; the three lines have different lengths and fixed labels, which a small tested geometry function draws exactly.
- **Skill, followed.** Legend with line styles named, direct labels, a text summary, values as text beside every bar, visible labels and inline errors in the form, 44px targets, both themes, reduced motion.
