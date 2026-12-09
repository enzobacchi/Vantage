# Home (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the old Home unchanged.

## Purpose

See who needs you. The page opens with Scout's one-line summary, then the people who need something from you today, then a short look at the week.

## Sections, in order

1. **Greeting and headline** — Scout's summary line. The number in it equals the rows shown in "Needs you".
2. **Needs you** — people who need something, one reason each.
3. **Your team this week** — touchpoints by the person who logged them. Rows with no author are not shown.
4. **Arrived in the last 7 days** — gifts: count, total and the three largest.
5. **Giving this year** — the giving pacing numbers and the three-year line. Shown only when `giving_pacing` is on.

## The four reasons

No AI model is called. Every Scout line is a sentence filled in from database numbers.

| Reason | Rule | Example Scout line | Action |
|---|---|---|---|
| Ready to ask | The touchpoint meter is full. Needs `touchpoint_meter`. | "The meter is full, 8 of 8. Last gift was $250 in March 2026." | Plan the ask |
| Follow-up due | A pending task due today or earlier. | "Due yesterday." | Log it; mark done |
| Thank them | A gift in the last 14 days, not marked thanked, that is the donor's first, their largest yet, or $500 or more. | "Their $500 gift arrived on Tuesday, their largest yet." | Mark thanked |
| Slipping away | A monthly giver whose last two months did not arrive, or someone who gave in each of the two previous 12-month periods and nothing in the last 12 months. | "Gave two years running. Nothing has arrived since May 2025." | See what happened |

## Caps and ordering

- Up to six people, in the order above: ready to ask, follow-up due, thank them, slipping away.
- One row per donor, with one reason.
- Extra people sit behind "N more…" links that open in place.
- One filled indigo button per screen. Lora is for Scout's words only.

## States

- **Loading**: a skeleton in the shape of the page.
- **Empty**: the headline reads "Nobody needs you right now."
- **Error**: each section fails on its own, with an error and "Try again" in that section only.
- **Saved**: marking done or thanked confirms in place ("Marked done." / "Marked as thanked.") with Undo. The confirmation stays for eight seconds and a background reload never removes it early.
- **Already handled elsewhere**: if a teammate thanked the gift or finished the task first, the row says so in a toast and the list reloads. Nothing is overwritten.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- Giving inbox counts ("10 matched and tagged / 2 need a look").
- The year-end campaign card.
- The "Try it" sentence capture and Scout's preview of a typed note.
- Drafted thank-yous ("Review thank-you", "Write to Ruth"). Email is switched off.
- "The meter filled on Friday, after lunch with Sam". It needs touchpoint authors.
- Menu badges and the phone bottom bar.

Not carried over from the v1 Home: the customise menu, AI daily insights and the top-donors widget.

## Getting set up (a brand-new organisation)

A quiet `--surface` panel between the greeting and the columns, shown until the organisation has people and a first touchpoint, then gone for good.

- Three steps, each with a ring (to do) or a tick and the word "Done": **Bring in your people** · **Connect QuickBooks** · **Tell Scout about a touchpoint**. The count reads "1 of 3 done".
- QuickBooks is listed but never keeps the panel alive. A member sees "An owner or admin can connect it." and no button.
- The touchpoint step waits for a person ("After your people are in."). Its button opens the quick log when the organisation has it, otherwise the capture window.
- "Hide" is remembered per organisation in the browser (not across devices).
- The one filled button is "Bring in a spreadsheet", and only while there are no people (nothing else on Home can be filled then). Every other button in the panel is outlined.
- With no people the headline reads "Let's get your people in." and Needs you explains what will show there.
- An empty "Arrived in the last 7 days" says how gifts get in: connect QuickBooks (owners and admins) or log one by hand.
- If the panel's numbers cannot be read it is not shown; Home never breaks over it.

Left out: the v1 email and template steps (until Mailings covers them), and remembering "Hide" across devices.

Rules and every sentence: `frontend/lib/home/setup.ts`. Panel: `frontend/components/v2/home/setup-checklist.tsx`. Test: `frontend/e2e/home-setup-v2.e2e.ts`.

## Where things moved (an organisation moved from the old interface)

A quiet `--surface` panel in the same place as "Getting set up", for an organisation that used the old interface and was then switched to this one. The two never show together: an organisation still getting set up has nothing that moved.

- **Who sees it**: the organisation existed for more than a day before `experience_v2` was switched on for it, and the switch was less than 30 days ago. An organisation that started here, one with no switch row, or one whose dates cannot be read never sees it.
- Eight ruled lines, two columns from 1024px: the old menu name, an arrow, the new name as a text button that opens the place, and one short line under it. Under 768px the words follow the phone's bar ("More, then Reports", "Capture, in the bar at the bottom").
- "Got it" is remembered per organisation in the browser (not across devices), as "Hide" is on the setup panel.
- "Can't find something you used before? Tell us" opens the Feedback window.
- No filled button, no Scout line: a person wrote these words, so they stay in the sans.

Rules and every word: `frontend/lib/home/moved.ts`. Panel: `frontend/components/v2/home/moved-panel.tsx`. Test: `frontend/e2e/move-to-v2.e2e.ts`.

## To-dos due (from Tasks)

To-dos about no one in particular live on Tasks (`pages/tasks.md`). Home stays about people: a to-do is never a Needs you row and never counts in the headline. When any are due today or earlier, one quiet line sits under Needs you: "1 to-do is due too." / "3 to-dos are due too." with a See tasks text button. Nothing shows when none are due or the count cannot be read. Follow-ups use the same due rule as Tasks (`frontend/lib/tasks/due.ts`).
