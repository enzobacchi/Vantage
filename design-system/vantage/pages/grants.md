# Grants (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations have no Grants page: the address answers "not found".
> Reference: canvas board "Grants" (`Grants.dc.html`) on page "Round 2 — blank page".
> Release 1, "deadlines and money". Files and documents are release 2.

## Purpose

What do I owe a funder, and when? What has gone out, and what has been paid? A small shop holding a county reimbursement contract and a foundation award keeps both on this page: the next things due, each grant's progress against what was awarded, and the history of what was sent and received.

A grant is a funder's name (optionally linked to that funder's record in Donors), what it is for, a kind, the amount awarded, a period, and its deadlines. Grant money is recorded here only. It is not a gift: it is not in Giving, totals, pacing, campaigns, thank-yous, year-end receipts or QuickBooks.

## Two kinds

The kind changes words only; the data is the same.

| | Reimbursement contract | Award |
|---|---|---|
| Progress | "$41,200 reimbursed of $120,000" | "$30,000 received of $40,000" |
| History title | Sent so far | So far |
| Mark as sent | asks the amount claimed (may be left empty) | no window; marked at once |
| Default deadline name | Reimbursement packet | Report |

## Sections, in order

1. **Header**: "Grants", then one line over active grants (not finished): "Two grants · $160,000 awarded · $71,200 received so far" ("One grant · …"). Button: Add a grant (secondary; filled only in the empty state).
2. **Scout summary**: one sentence about what is due (see Scout's words). Left out when there are no active grants.
3. **Due soon**: every deadline not yet sent that is late or due within 30 days of today, soonest first. Six cards, then "Show all 9" opens the rest in place. With none: the section is a single line "Nothing is due in the next 30 days." (sans, small) and no cards.
4. **Your grants**: one hairline card per active grant, ordered by its next due date (none last), then by funder.
5. **Finished**: a disclosure "Finished (2)", closed by default. A grant is finished when its end date is before today and nothing is left unsent. Each row: funder, what it is for, progress in words, the period; pressing a row opens its full card in place under the row.

### A due-soon card

- Title: the deadline's name ("Reimbursement packet for November", "Final report").
- Pill (outlined, never coloured): "5 days left", "1 day left", "Due today", "1 day late", "3 days late". A late pill carries a small clock icon as well as the words.
- Funder, then the date in the shared due words (`lib/tasks/due.ts`): "Due December 5", "Due today", "Due tomorrow", "Was due November 4".
- A Scout line when this deadline carries a payment that follows it: "The last $10,000 is paid once this is in." (when that amount equals what is still to come) or "$10,000 is paid once this is in."
- A plain line about the one before it in the same grant (same type, repeating or one-off), when it was sent: "Reimbursement packet for October went out on November 4."
- Action: Mark as sent. Filled on the first card only; outlined on the others.
- After marking: the card stays in place, reads "Marked as sent." in `--green` with a check icon and an Undo text button, and the action is gone. Undo works for ten minutes; after that the line stays until the page reloads, without Undo, and the sent date can still be changed from the grant.

### A grant card

- Funder (card title; with "Open in Donors" as a text link when linked to a donor record), then "Reimbursement contract · January 2027 to December 2027" or "Award · Since March 1".
- What it is for, when filled, as small secondary text.
- Progress: the figure ("$41,200", tabular, 700, the one big number on the card), "reimbursed of $120,000" or "received of $40,000", the bar, and "$78,800 still to come" (or "Fully received", or "$2,000 more than awarded").
- **Next due**: "November packet · December 5" (the shared due words when late: "Was due November 4"). None: "Nothing left to send."
- **Then**: for a repeating rule, "Reimbursement packet by the 5th of each month, until January 2028" or "Quarterly report by the 15th, every three months, until January 2028". Otherwise, when a later one-off deadline carries a payment: "Still to come: $10,000 after the final report."
- **History** (title by kind): sent deadlines and payments together, newest first. Five, then "Show all 14". Rows:
  - a sent deadline: "October packet · Sent November 4 · claimed $10,600", plus " · paid November 20 · $10,600" when a payment is linked to it;
  - a payment linked to nothing: "Payment received November 20 · $10,000";
  - with the note, when there is one, under it in small text.
- **Coming up**: a disclosure "All deadlines (9 to come)", closed by default; each row the name and the due words.
- Actions: Record a payment (outlined), Change (text button, opens the grant window).
- A row menu (an icon button labelled "More for October packet") on each history and coming-up row:
  - coming up: Change the date · Remove this one;
  - a sent deadline: Change the sent date or amount · Mark as not sent;
  - a payment: Change this payment · Remove this payment.
  Removing asks in place: "Remove the November packet? This can't be undone." with Remove (red text button) and Keep it.

## The grant window

Add a grant / Change Lakeshore County. Visible labels above every field; the first error takes focus; errors sit under their field and are announced.

- **Funder** (required). Under it a text button "Link to someone in Donors": a search box over the organisation's donors; the chosen person shows as "Linked to Lakeshore County Health · Remove link".
- **What it is for** (optional, 120 characters).
- **Kind**: Reimbursement contract / Award (radio).
- **Amount awarded** (required, above zero): "$" in front, numeric keyboard, accepting "120000", "120,000" or "$120,000.50".
- **Starts** (required), **Ends** (optional; required when a repeating deadline is chosen).
- **Repeating deadline**: None / Every month / Every three months. With one chosen: **Due on day** (1 to 31; "Day 31 means the last day of shorter months.") and **Called** (defaults by kind). Under it a live line: "That makes 12. The first is due February 5, 2027 and covers January; the last is due January 5, 2028." When changing a grant that already has some sent: "This replaces the 9 not sent yet. The 3 already sent stay as they are."
- **One-off deadlines**: rows of Name, Due on, and "A payment follows (optional)" amount; Add a deadline; each row has Remove. At most 20.
- **Note** (optional, 500 characters).
- Buttons: Cancel, Save ("Add grant" when new). Both secondary (the window is not the page's one primary).
- **Delete this grant**: a red text button at the bottom of the window, only for owners and admins. It asks in the window: "Delete the Lakeshore County grant? Its deadlines and payments go with it. This can't be undone." Delete grant (red) / Keep it.

What a repeating deadline makes: one deadline per period from the period holding the start date to the period holding the end date. A monthly period is a calendar month and is due on the chosen day of the next month ("Reimbursement packet for November", due December 5). A quarterly period is three calendar months starting with the start date's month and is due on the chosen day of the month after it ("Quarterly report for January to March", due April 15). The year is added to a period name when it is not this year. Day 29 to 31 falls back to the last day of a shorter month.

## Recording money

The payment window: **Amount** (required, above zero), **Received on** (required, defaults to today, not after today), **What it pays for** (optional: a list of this grant's sent deadlines, newest first, and "Nothing in particular"), **Note** (optional). Buttons: Cancel, Record payment.

The mark-as-sent window (reimbursement contracts only): **Sent on** (defaults to today, not after today), **Amount claimed** (optional). Buttons: Cancel, Mark as sent. An award is marked as sent at once with today's date.

## Scout's words

No AI model writes the page. Every line is filled in from the database, in Lora with the dot. Amounts are whole dollars as stored. Days are named: "today", "tomorrow", the weekday within the next six days ("Saturday"), otherwise "December 15" (with the year when not this year). Counts are words up to ten. A deadline is named with its grant's funder, possessive: "Lakeshore County's reimbursement packet for November" ("Rotary Clubs' report" when the name ends in s).

The summary, the first that applies:

| Situation | Line |
|---|---|
| Something is late, one | "Lakeshore County's reimbursement packet for November is 3 days late." |
| Something is late, several | "Two things are late, the oldest Lakeshore County's reimbursement packet for November." |
| One due | "One thing is due in the next 12 days: Hope Family Foundation's final report on December 15." |
| Two or three due | "Two things are due in the next 15 days: Lakeshore County's reimbursement packet for November on Saturday, and Hope Family Foundation's final report on December 15." |
| More than three due | "Five things are due in the next 28 days, starting with Lakeshore County's reimbursement packet for November on Saturday." |
| Due today only | "Lakeshore County's reimbursement packet for November is due today." |
| Nothing in 30 days, something later | "Nothing is due in the next 30 days. The next is Lakeshore County's reimbursement packet for January on February 5." |
| Nothing left at all | "Everything is sent. $8,000 is still to come across your grants." or, with nothing to come, "Everything is sent and received." |

"In the next N days" counts from today to the last of the deadlines it covers (N in words up to ten); with N = 0 it reads "today", with N = 1 "by tomorrow". A day is said as "today", "tomorrow", "on Saturday" (within six days) or "on December 15". After a late sentence, anything else due in the window follows as "Also due: Hope Family Foundation's final report on December 15." (one), "Also due: A on Saturday, and B on December 15." (two or three) or "Also due: four more in the next 28 days, starting with A on Saturday." (more).

## Rules

- One filled indigo button: Mark as sent on the first due card. With no grants, Add a grant. With grants but nothing due soon, none.
- The progress bar is the Campaigns bar: 12px pill, `--surface-2` track, `--indigo` fill, `role="img"` with its numbers ("Lakeshore County: $41,200 reimbursed of $120,000, 34 percent"). Percent rounded down; full at or over the amount awarded. It never turns green or marigold.
- Red is used only for removing and deleting. Late is said in words, with the clock icon.
- Due cards: hairline cards in a grid of as many 320px columns as fit (one below 768px). Grant cards: one column, full width. Lists inside a card are ruled, not boxed. Nothing nested.
- Every control at least 44px tall. Money and counts use tabular figures. Sentence case.
- Toasts: "Added Lakeshore County", "Saved Lakeshore County", "Deleted Lakeshore County", "Payment recorded", "Removed". Mark as sent confirms in place, not with a toast.
- After any save the page reloads its data quietly; focus returns to the button that opened the window.
- Messages: "Give the funder a name." · "Keep the funder's name under 120 characters." · "Enter the amount as a number above zero, like 25000." · "That amount is too large." · "Enter a real date." · "The end date is before the start date." · "A repeating deadline needs an end date." · "Choose a day from 1 to 31." · "Give this deadline a name." · "That date is after today." · "That grant is no longer here. Reload the page." · "Only owners and admins can delete a grant." · "Undo is no longer available." · "Couldn't save that. Try again."
- Widths: works at 375, 768, 1024 and 1440; at most 1208px wide; never scrolls sideways.

## States

- **Loading**: a skeleton in the shape of the page (header line, summary line, two due cards, one grant card).
- **No grants**: "No grants yet." / "Add one to keep its deadlines and payments in one place." with a filled Add a grant.
- **Errors**: the header numbers, Due soon and Your grants each fail on their own with "Couldn't load this." and Try again.
- **Not set up yet**: if the database change behind this page is missing, the empty state shows with Add a grant disabled and "Grants are still being set up." under it.
- A teammate's change shows on the next reload.

## Left out on purpose

- Packet files, the drop zone, "Add the report", "Open the mid-year report", Documents, "Add a document": file storage is release 2.
- Scout's note about gifts to the program the grant funds: needs a grant tied to a fund (release 2).
- A Home row, a digest line, reminder emails, menu badges, the phone app, Scout's chat knowing grants, grant money in Reports.
- Matching a payment to a gift that arrived from QuickBooks: waits for the Giving inbox.

## Where this departs from the board and from the ui-ux-pro-max recommendation

- **Board.** No files on the due cards (release 2), so the card is shorter and Mark as sent stands alone. The late pill is neutral with words and an icon rather than a colour (red is for errors only). The page title is 36px (`MASTER.md`).
- **Skill, followed.** Locale-aware dates in words rather than numbers; progress shown with words beside every bar; loading then confirmation on every save; visible labels and inline errors; Undo after the one quick action; a preview of what a repeating rule will make before it is saved; 44px targets; both themes; reduced motion.
- **Skill, not followed.** It suggests a calendar or timeline view for deadlines. A small shop has a handful of dates at once; a short list ordered by date with the days in words answers "what is next" faster, and a calendar would be mostly empty.
