# Donor profile (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the old profile unchanged.
> Reference: canvas board "Donor profile" on page "Round 2 — blank page".

## Purpose

Where does this relationship stand, and what should I do next. The page opens with the person, then Scout's summary and the meter, then what people have noted, then everything that has happened, with giving and contact details beside it.

## Sections, in order

1. **Back link** — "All donors".
2. **Header** — initials, name, and one line built only from what is known: place · "Giving since 2021" · "Dana looks after this relationship" ("You look after…" for the signed-in person). Buttons: Call (a phone link, shown when there is a number), Write (the email window, or a mail link when email is switched off; shown when there is an address), and **Log a touchpoint**, the page's one filled button (needs `quick_log`).
3. **Where things stand** — Scout's summary. With `touchpoint_meter` on: the meter as "n of cap", a bar with one piece for points carried over from the last ask and one per touchpoint since, the same list in words, and "50 to go. A coffee or meal or a visit fills it." Buttons: Record an ask, Change what full means (a whole number from 5 to 2000), Ask Scout for a briefing.
4. **Things to remember** — notes people have saved, newest first. Four shown, the rest behind "N more". Add saves a note.
5. **Coming up** — pending follow-ups with their due day, Mark done (with Undo) and Add a follow-up. Always shown, so there is always somewhere to add one; with none it is a single line ("Nothing is waiting. Add a follow-up and it shows here."). Due wording: "Due today", "Due tomorrow", "Due December 12", and "Was due November 4" in red when late.
6. **What has happened** — one list of touchpoints, gifts and asks, newest first: date, what, who, the note, and the effect ("+10", "$15,000", "Yes"). Filters: All, Touchpoints, Gifts, Asks. Eight rows, then "Everything since 2021" opens the rest in place.
7. **Giving** — lifetime total, "Across six years, eight gifts", a bar per calendar year (this year and up to five before it) with the amount on each bar, compact and with a dollar sign ("$250", "$1.5k", "$25k"); the total is lifetime, not only the years shown. Then Last gift, Usually gives, Open ask (links to Major gifts) and Pledge.
8. **Reach {first name}** — phone, email, address (and mailing address when different). Edit opens one window with every contact field and who looks after the relationship.
9. **More about {first name}** — closed by default. Opens to tags, pledges and custom fields, using the v1 cards unchanged until their own pass.

## Scout's words

No AI model writes the page. The summary is sentences filled in from database numbers, in Lora with the dot. It never states a number that is not in the data.

| Situation | Summary |
|---|---|
| Meter full | "Vanessa is ready to ask. The meter is full at 150 of 150. The last gift was $15,000 in June 2026." |
| One touchpoint would fill it | "Vanessa is one coffee or meal from ready. The June ask for $15,000 was a yes. Five touchpoints since have brought the meter to 100 of 150." |
| Part full | "Vanessa's meter is at 40 of 150. Three touchpoints so far." |
| Empty | "Vanessa's meter is empty. No touchpoints have been logged yet." |
| Meter off | "Vanessa has given $690,000 across eight gifts since 2021. The last was $15,000 in June 2026. The last touchpoint was a text on November 18." |

"Ask Scout for a briefing" is the one place a model is called, and only when pressed. It uses the existing briefing route, so PII redaction and the monthly limit are unchanged. Its answer is Scout's, so it is set in Lora with the dot.

Labels the system fills in ("Gift of $15,000", "The answer was yes.", "Added November 4") are interface text, in the sans.

## Rules

- One filled indigo button: "Log a touchpoint". Record an ask is a secondary button even when the meter is full; the full meter is said in words ("Ready") and in marigold.
- The meter panel, the "+10" effects and the Asks filter show only when `touchpoint_meter` is on.
- "Usually gives" shows only with three or more dated gifts across two or more years, and only when a pattern is there: "Every month", "In December", or "In June and December". Otherwise the row is left out.
- Year bars are plain boxes with the figure above each; the current year is full indigo and the others lighter. The chart has a text summary that states every number.
- A gift's QuickBooks reference memo is never shown.
- A gift paid by "Other" shows no payment method, since that says nothing about how it was paid.
- A finished follow-up appears in the timeline as "Follow-up done". The database keeps no time of completion, so it is dated its due day, and never later than today.
- The opening sentence is set with `ScoutLine` size `summary`.
- Who logged a touchpoint is shown only when the row has an author.

## States

- **Loading**: a skeleton in the shape of the page.
- **Not found**: "We couldn't find this donor." with a link back to All donors. Also shown on the next refresh when the donor was deleted or merged elsewhere.
- **Error**: each section fails on its own, with "Couldn't load this." and "Try again".
- **Empty**: each section says what to do. "Nothing logged yet. Log a touchpoint and it shows here." / "No notes yet. Add what is worth remembering." / "No gifts have arrived yet."
- **Saved**: marking a follow-up done confirms in place with Undo for eight seconds. Notes, follow-ups, contact edits and the meter size confirm with a toast and the page reloads quietly.
- **After a touchpoint is logged or undone** from the capture bar or the button, the page reloads quietly.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- Facts Scout keeps by itself ("Kept automatically from what you and Sam log").
- "Thank-you sent" beyond the gift's own thanked date.
- The capture bar's "…with Vanessa" hint, menu badges and sentence capture.

Not carried over from the v1 profile: the health score card (it stays on v1 and Scout's chat; the v2 donors list does not show it), the year-to-date, this-month and average tiles, and the gift table (it is the Gifts filter now).

## Where this departs from the ui-ux-pro-max recommendation

- The skill prefers server components and `loading.tsx` for Next.js. This page follows the v2 Home pattern instead (a client switch on the frame's `ui`, one server action that loads each section separately), so v1 and v2 share one route and v1 stays byte-for-byte the same.
- The skill suggests tooltips on charts. Six bars with the figure printed on each need none.
