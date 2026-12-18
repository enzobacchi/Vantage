# Connections (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. A v1 organisation sees the old Integrations tab unchanged.
> Reference: canvas board "Connections" (`Connections.dc.html`) on page "Round 2 — blank page". The board assumes QuickBooks, Stripe and a giving page are all connected; this page shows only what is real for the organisation.

## Purpose

Is everything flowing, and if not, what do I do. The page says in one sentence whether gifts are reaching Vantage, shows the routes they take, lists what is plugged in with its state in words, and makes it plain the data can be taken out.

The address is `/settings?tab=integrations` (QuickBooks and Gmail send people back there), but the page stands on its own: its title is "Connections" and it has no Settings side menu.

## Sections, in order

1. **Title and Scout's summary** — "Connections" (page title), then one Scout summary (Lora, marigold dot, size `summary`).
2. **How gifts reach Vantage** — the picture.
3. **What is plugged in** — a ruled list: QuickBooks, Gmail, Group email. Then one quiet sentence in `--ink-2`: "Gifts from Stripe or a giving page reach Vantage once they are recorded in QuickBooks."
4. **Bring in a spreadsheet** — one sentence, when it was last used, **Choose a file**.
5. **Your data is yours** — "No contract. Leave any time, and take your donors, gifts and touchpoints with you." **Export your data**.
6. **Foot** — a text button, "Replay the welcome tour".

## The window

"The last 7 days" is today and the six days before it, in the browser's time zone, counted by the moment a gift was **added to Vantage** (not the gift's own date). Home's "Arrived in the last 7 days" uses the same seven days by the gift's date, so the two can differ when old gifts are imported; Scout therefore says "added" or "arrived in Vantage", never "given".

## QuickBooks, Gmail and Group email: the state words

Colour never carries the state alone; the word is always there.

| Connection | State | When | Chip |
|---|---|---|---|
| QuickBooks | On | connected, not flagged, checked within 48 hours or never checked yet | `arrived` "On" |
| QuickBooks | On, but not checked for N days | connected, last check more than 48 hours ago | `neutral` |
| QuickBooks | Needs reconnecting | flagged, or a company is on record but the connection is gone | `neutral`, with the reason line under it |
| QuickBooks | Not connected | no company on record | `neutral` |
| Gmail | On | the signed-in person's Gmail is connected | `arrived` "On" |
| Gmail | Needs reconnecting | their grant has expired | `neutral` |
| Gmail | Not connected | | `neutral` |
| Group email | Set up | sending details are filled in | `arrived` "Set up" |
| Group email | Not set up | no sending details yet | `neutral` |

48 hours is the threshold of the health email (`STALE_SYNC_HOURS`).

## Scout's summary

No AI model is called. One sentence pair, the first matching rule wins:

| Situation | Sentence |
|---|---|
| QuickBooks needs reconnecting | "QuickBooks needs reconnecting. Nothing has arrived from it since November 28." (second sentence only when a last arrival is known) |
| QuickBooks on but not checked for N days | "QuickBooks has not been checked for 3 days. Press Manage, then Check for new gifts now." |
| QuickBooks on, gifts arrived from it in the window, none typed in | "Everything is flowing. 12 gifts arrived from QuickBooks in the last 7 days, and nobody typed one in." |
| QuickBooks on, gifts arrived from it, some typed in | "Everything is flowing. 12 gifts arrived from QuickBooks in the last 7 days." |
| QuickBooks on, nothing arrived from it in the window | "QuickBooks is on. Nothing new has arrived from it in the last 7 days." |
| QuickBooks not connected, gifts were added in the window | "Nothing is plugged in yet. 6 gifts were added by hand or from a spreadsheet in the last 7 days." |
| QuickBooks not connected, nothing added | "Nothing is plugged in yet. Gifts reach Vantage when someone enters them or brings in a spreadsheet." |
| The counts could not be loaded | the state half of the sentence only |

"1 gift arrived", "12 gifts arrived". Numbers above 999 take a comma. "Typed in" means entered by hand or by voice.

## The picture

A figure with plain boxes and arrows (`--surface` boxes, hairline borders, `currentColor` strokes; no icons of brands). Lanes run left to right from 1024px and top to bottom below it. A visually hidden paragraph states the same facts in a sentence per lane.

- **QuickBooks lane** (always shown):
  - connected: "What your bookkeeper records" / "Checks, cards and giving-page deposits" → "QuickBooks" / "On, checked 8 minutes ago" → "Vantage" / "12 gifts arrived in the last 7 days"
  - needs reconnecting: the QuickBooks box says "Needs reconnecting"; the arrow is dashed; with **Reconnect QuickBooks** (owners and admins)
  - not connected: a dashed box "QuickBooks · Not connected" / "Gifts would arrive on their own." with **Connect QuickBooks** (owners and admins) or "Ask an owner or admin to connect it."
- **Entered by hand** (shown when any gift was ever entered by hand or by voice): "Entered by hand" → Vantage, "2 in the last 7 days" or "Last one on November 12".
- **From a spreadsheet** (shown when any gift ever came from a spreadsheet): the same pattern.
- **Other** (shown only when the total for the window is larger than the lanes above): "Other" / "3 in the last 7 days".
- With no gifts at all and nothing connected, only the dashed QuickBooks box and one line: "No gifts in Vantage yet."

## What is plugged in

Each row: a name (card title), one sentence on what it does, the state chip, a line of last activity in `--ink-2`, and **Manage** (secondary button). Manage opens a panel in place under the row; opening one closes the other. When QuickBooks needs reconnecting, its panel is open when the page arrives.

**QuickBooks** — "Brings in every gift and donor your bookkeeper records."
Last activity: "Checked 8 minutes ago" · "Last gift arrived December 2".
Manage panel:
- **Connect QuickBooks** / **Reconnect QuickBooks**: owners and admins only. Members see, when it is off or needs reconnecting, "Ask an owner or admin to connect QuickBooks. Only they can change your organisation's QuickBooks connection." ("reconnect" in the first sentence when it needs reconnecting), and when it is on, "Only an owner or admin can change your organisation's QuickBooks connection."
- When reconnecting is needed: "QuickBooks stopped letting Vantage in. Reconnect to start bringing gifts in again. You will need to sign in as a QuickBooks company admin." and the stored reason in `--ink-2`.
- Only when connected: **Check for new gifts now** (secondary). While it runs: "Checking QuickBooks. This can take up to a minute." Result in place: "Checked just now. 14 records looked at."
- Only when connected: a switch, "Also send gifts entered in Vantage to QuickBooks" / "Each one becomes a sales receipt in QuickBooks. Only gifts entered after you turn this on are sent." A member who flips it gets the server's refusal as a toast and the switch goes back.
- Only when connected, owners and admins only, under the gifts switch: "Also send address fixes to QuickBooks" / "When someone on your team corrects an address in Vantage, that customer's address in QuickBooks changes to match. Fixes made before you turn this on are not sent." Left out until its migration exists. Members do not see it. (Address write-back, slice 1, 2026-12-18.)
- Only when connected: a text button **Bring everything in again**. It asks in place first: "This re-reads every donor and gift from QuickBooks and can take a few minutes." **Bring everything in** / Cancel.
- If the plan's donor limit stopped an import: "1,240 donors were not brought in. Your plan holds 5,000 donors." with **See plans** (`/settings?tab=billing`), or "Contact us" at the top plan.
- "Company ID 9341…" in small `--ink-2` text when connected.

**Gmail** — "Sends email to donors as you, from your own address. Vantage cannot read, delete or search your inbox."
Last activity: "Sending as dana@harborlight.org".
Manage panel: **Connect Gmail** / **Reconnect Gmail**; when connected, **Disconnect** (`--red` text button) which asks in place: "Disconnect Gmail? Emails to donors will stop sending from your address." **Disconnect** / Cancel.

**Group email** — "Sends an email to a group of donors, with an unsubscribe link, through Vantage's mail service."
Last activity: "From salt-outreach@mail.vantagedonorai.com. Replies go to the person who sends." or "From people's own @saltoutreach.org addresses."
Button: **Open Mailings** (secondary; a link to `/dashboard/mailings`). Not set up: "Fill in the sending details in Mailings to start." The row is left out when group email is not available at all.

## Returning from QuickBooks or Gmail

Each message is shown once, then the extra words are taken out of the address (so a reload does not repeat it or start another import).

| Address carries | Message |
|---|---|
| `qb=connected` and a company id | toast "QuickBooks connected. Bringing your gifts in now." and the first full import starts; the QuickBooks panel is open |
| `qb=forbidden_role` | toast "Only an owner or admin can connect QuickBooks." |
| `qb=realm_conflict` | toast "This QuickBooks company is linked to another Vantage organisation. Connecting it here stops it there." with **Connect anyway** |
| `qb=realm_conflict_owner_only` | toast "Only the owner can move a QuickBooks company that is linked to another organisation." |
| `qb_error=…` | a red line in the QuickBooks panel (opened): "QuickBooks could not connect." and the reason |
| `gmail=connected` | toast "Gmail connected." |
| `gmail_error=…` | toast "Gmail could not connect." with the reason |

If the first import after connecting fails: "QuickBooks is connected, but the first import did not finish: {reason} Press Check for new gifts now to try again."

## Bring in a spreadsheet

"Donors or past gifts from a CSV file, for anything that lives outside these tools." Under it, when known: "Last brought in on November 12." **Choose a file** (secondary) opens the existing import steps in place, in a plain section with a **Close** text button. The steps are the import screen shared with v1 (`components/import/csv-import-wizard.tsx`). Closing re-reads the page's numbers; **Close** is off while a file is being sent.

The steps' own states (2026-12-11, the same in v1 and v2, built from shadcn tokens so both looks and both themes follow):

- **Review**: one sentence of what will come in ("1,204 people and 3,000 gifts will be brought in."), in the same numbers that are then saved. If anything will not come in, a neutral notice says how much ("14 gifts won't come in (the people still will), and 2 rows will be left out."), lists the first five with the spreadsheet's own row number and the reason, and offers **Download these rows**: a CSV of every such row as it was in the file, with the reason, to fix and bring in again. A second notice names any funds, campaigns or categories that will be added. The start button says what it will do: "Bring in 1,204 people".
- **Sending**: a progress bar and "Bringing in 2,400 of 9,273 rows… Keep this page open." (a polite live region); Back and the start button are off, and the browser asks before the tab is closed.
- **Lost touch**: if a request gets no answer, the same line reads "Lost touch with Vantage for a moment. Waiting a minute before trying again, so nothing is added twice. Keep this page open." The screen then sends that batch once more by itself.
- **Stopped partway**: a red notice in words ("The import stopped after 2,400 of 9,273 rows. Those rows are saved. Try again to bring in the rest; nothing will be added twice."), focus on **Try again**, which carries on from the batch that failed (after the same minute's wait, if the stop was a lost request).
- **Finished**: a short list (people added, people updated, gifts added, already in Vantage, left out), the same download, and what to do next ("Fix these rows in your file, then bring it in again. Nothing will be added twice."). Focus moves to the heading.
- A file that is not CSV is refused in words that say what to do ("That's an Excel file. In Excel choose File, Save As, CSV, then bring that file in.").

Colour never carries a state alone: each notice has an icon and says it in words.

## Your data is yours

**Export your data** (secondary) emails the three files to the signed-in person: "On its way to dana@harborlight.org." Under it, text links: Donors · Gifts · Touchpoints, each a single-file download. More than three emails in an hour: "You have asked three times this hour. Try again later, or download the files one at a time."

## Rules

- One filled indigo button at most, and only ever in the picture: "Reconnect QuickBooks" when it needs reconnecting; otherwise "Connect QuickBooks" when nothing is connected; both only for an owner or admin; otherwise none. The same action in the Manage panel is a secondary button.
- Lora and the marigold dot only on Scout's summary.
- Ruled list, no nested cards. Controls 44px. Sentence case.
- Dates: "8 minutes ago", "3 hours ago", "yesterday", then "December 2"; a year is added when it is not this year.

## States

- **Loading**: a skeleton in the page's shape.
- **Error**: QuickBooks, Gmail, Group email and the counts each fail on their own with "Couldn't load this." and **Try again**. If the counts fail, the picture and Scout say what they can without them. If QuickBooks' own state cannot be read, Scout's summary and the picture are left out and the QuickBooks row says so.
- **Busy**: a check or import in progress disables that row's buttons and says so.
- **After** a check, an import, a disconnect or closing the spreadsheet steps, the page re-reads.

## Left out on purpose

Nothing is on screen that is not real.

- Stripe, Give Lively and Givebutter rows and their "last payment" lines: not built.
- The Gmail switch "Also keep emails with donors as touchpoints": not built.
- "Matched to donors and tagged": the Giving inbox is not built.
- The "All on" menu badge.
- A history of past checks: nothing stores one.
- Disconnecting QuickBooks: Vantage has no such action.
- Setting up your own mail domain from this row: a later release.
- "Export everything" and "every note": the export holds donors, gifts and touchpoints only.
- A redesigned import wizard.
