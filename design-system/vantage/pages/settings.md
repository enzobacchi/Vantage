# Settings (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. A v1 organisation keeps today's Settings tabs unchanged.
> Designed with the `ui-ux-pro-max` skill (2026-12-10) from the approved Slice 3 plan. Owner's decisions the same day: year-end statements send through Mailings, and also to people who unsubscribed from group email; owners and admins rename, merge and delete funds, fields, tags and templates (members can still add one on the fly); the three in-app notification switches go.
> **Status: 3a built (2026-12-10, branch `feat/settings-v2`); 3b and 3c not built.** Three releases: 3a (the frame and Settings itself), 3b (donor set-up on Giving and Donors), 3c (templates and year-end statements on Mailings).

## The job

Settings is visited a few times a year by a team of one to five: to fix a name, invite a colleague, pay, quieten an email, or check who changed something. It should answer "where do I change that?" at a glance and hold nothing else. Work that is part of fundraising (funds, tags, fields, templates, year-end statements) moves to the screen where that work happens, because that is where people look for it.

What stays in Settings is about **you** or about **the organisation as an account**. Everything about donors and gifts lives with donors and gifts.

---

## Release 3a: one frame, and Settings itself

### One frame

Settings and every dashboard screen share one frame (`app/(app)/layout.tsx`), so moving between them keeps Scout's answer streaming, the capture window, and the sidebar as it was. Addresses do not change. `/settings` now also shows the terms window and links a pending organisation, as the dashboard does.

### Layout

- **From 1024px**: a 200px list on the left headed "Settings" (section title style), then the open page on the right with its own page title ("Team"). The list stays put while the page scrolls.
- **Below 1024px**: `/settings` with no tab is the list itself, full width, 52px rows with a chevron. Choosing a row opens that page with a back link, "Settings", above its title. The phone's More sheet's "Settings" row lands on the list.
- **From 1024px**, `/settings` with no tab opens Profile.
- The current row is `--indigo-soft` with `--indigo-text`, weight 600, like the main menu. Rows are 44px with an 18px Lucide icon and a label.

### The list

| Group | Rows | Who sees the row |
|---|---|---|
| **You** | Profile · Notifications | everyone |
| **Organisation** | Organisation · Team · Billing | everyone (each page says what a member can't change) |
| **Advanced** | API keys · Activity log | API keys: owners and admins; Activity log: everyone |
| **Moving soon** (3a only, removed by 3b and 3c) | Funds and categories · Custom fields · Email templates · Year-end statements | as today |

- Connections is not in the list: it already has its own item in the main menu. Its address stays `/settings?tab=integrations`, and the main menu marks Connections as current there.
- Billing joins the list. Its page (`pages/billing.md`) is unchanged apart from sitting beside the list.
- The **Moving soon** rows open today's pages inside the new frame, under one quiet line: "This is moving to Giving." (Donors, Mailings). Once its new home is live, the old address takes people there: `tab=donation-options` → Giving with Funds and categories open; `tab=custom-fields` → Donors with Fields and tags open; `tab=email-templates` and `tab=year-end` → the matching Mailings tab.
- The account menu's **My profile** opens Settings → Profile in v2 (one place to change your name). The v1 window stays for v1.

### Page pattern

Every page: page title, one line under it in `--ink-2` that says what the page is for, then ruled sections. One filled button per page at most; changes that save on their own (switches) have none. A member who can see but not change a page gets one line at the top in `--ink-2` saying who can ("Only owners can change these."), and no buttons: never a control that fails when pressed.

Saving: a form with fields saves with its button and shows a short green line in place, "Saved.", for four seconds. A switch saves on its own; it says nothing on success and puts itself back with "Couldn't save that. Try again." under it on failure.

### Profile

"How you appear to your team."

- **First name**, **Last name** (16px, labels above). **Save** (filled).
- **Email**: shown as text, not a field. "To change the email you sign in with, write to support@vantagedonorai.com."
- **Your role**: shown as text with its meaning: "Admin — everything except the organisation's details and deleting it." Then "Owners change roles on Team." Read from the session (fixes "Admin" for everyone).
- **Password**: "Send me a link to choose a new password" (secondary). After: "Check your email at jane@ministry.org." in place.
- No picture upload: initials only, as everywhere else.

### Notifications

"Emails Vantage sends to you at jane@ministry.org. Your choices don't change anyone else's."

A ruled list of five switches, each with a name and one line saying exactly when it sends:

| Switch | Line |
|---|---|
| A new gift | "When someone on your team adds a gift in Vantage. Gifts from QuickBooks don't send this." |
| A giving milestone | "When someone's giving passes $1,000, $5,000, $10,000, $25,000, $50,000 or $100,000." |
| The Monday summary | "A short email each Monday morning about the week before." |
| Someone joins the team | "When someone is invited to your organisation." |
| Something needs fixing | "When QuickBooks stops syncing or a payment fails." |

A switch is 44px tall with the label beside it and says "On" or "Off" as text. Emails about tasks given to you always send and are not listed (they are not optional).

### Organisation

"Your organisation's details. They appear on year-end statements and in emails to your team."

- **Logo**: the current logo or initials in a 64px square, **Upload a logo** (secondary; PNG, JPEG or WebP up to 2 MB, saved at once), and **Remove** (text). Remove saves at once too and offers **Undo** in its green line.
- **Name** (required, up to 120 characters).
- **Fiscal year starts in** (a select, January first). One line: "Giving totals and 'this year' on Home follow this."
- **On your year-end statements**: Tax ID (EIN, format 12-3456789 checked when it is not empty) and the tax wording (textarea, 600 characters, with today's default suggested as placeholder text). Until 3c ships, the group's line reads "Kept for your year-end statements."
- **Save** (filled).
- **Delete this organisation**: at the foot, below a hairline, a red text button. It opens an in-place panel with today's warning text, a field "Type the organisation's name to confirm", and **Delete everything** in `--red`, enabled only when the name matches. "Export your data first" links to Connections.
- Owners only. Admins and members see the details as text with "Only owners can change these."
- The website address is not shown and is no longer erased on save.
- The data export moves out of this page; it lives on Connections ("Your data is yours").

### Team

"Who can use Vantage for {organisation}."

- **Invite someone** (filled; owners and admins). It opens a panel in place under the header: Email, Role (two radio rows with their meaning, Member first), **Send invite** (filled) and Cancel. The invite email names the person sending it; there is no name field.
- **People**: a ruled list. Each row: initials, name, email, role, "Joined March 2026". For owners and admins it adds a Gmail line in `--ink-2` ("Gmail connected", "Gmail needs reconnecting", "No Gmail") and a **⋯** menu: Change role (owners, not on themselves), Remove.
- **Waiting to join**: only when there are invites. Email, role, "Sent December 9, link works until December 11", **Cancel invite** (text). Cancelling shows "Invite cancelled." with no undo (the link simply stops working; they can be invited again).
- **Roles, in words** (one source for Profile, Team and the invite panel):
  - Owner: "Everything, including the organisation's details and deleting it."
  - Admin: "Everything except the organisation's details and deleting it."
  - Member: "Works with people and gifts. Can't invite, change billing, send group emails, or rename funds, tags and fields."
- **Remove** opens an in-place panel with today's explanation (access ends now, their people become unassigned, their API keys stop working, past activity stays) and **Remove {name}** in `--red`.
- **Change role** opens an in-place panel with the three roles; making someone Owner adds one line, "They will be able to delete the organisation." The last owner can't be changed, and the panel says so.
- Members see the list without Gmail lines or menus, and "Only owners and admins can invite people."

### API keys (owners and admins)

"Keys let other software read your data. Only connect software you trust." Then a text link, "How the API works".

- On a plan without API access: one line, "API keys come with the Growth plan and above.", and **See plans** (secondary, to Billing). Nothing else.
- **Create a key** (filled): an in-place panel with a Name field ("What will use it?") and **Create**. The new key then shows once in a box with **Copy** and the line "Copy it now. You won't be able to see it again." The panel stays until **Done** is pressed.
- **Keys**: a ruled list. Name, "vk_live_3fa2…", "Read only", "Made December 2 by Jane", "Last used today" or "Never used", **Revoke** (text, `--red`). Revoke confirms in place: "Software using this key stops working straight away."
- Ten keys at most; at ten, Create is replaced by "You have 10 keys. Revoke one to make another."

### Activity log

"Changes made in Vantage, newest first." Members read "Your own changes. Owners and admins see everyone's."

- **Show** (a select): Everything · People · Gifts · Group email · Campaigns and grants · Team and settings · API keys. The choices are built from the kinds actually written to the log, so none comes up empty by design.
- A ruled list, 25 a page: who (initials and name, or "Scout, for Jane" for a write confirmed in Scout), what happened as a sentence ("Merged two people into Priya Nair", "Sent 'Christmas update' to 412 people"), and when ("Today at 2:14 pm", then "December 4").
- "Showing 1–25 of 312" and Previous / Next. Empty: "Nothing has been changed yet." Failed: "Couldn't load the activity. Try again." with **Try again**.
- Sentences come from one table of log kinds; an unknown kind reads "{action} on a {thing}" in plain words, never an underscore.

---

## Release 3b: donor set-up where people look

Both are sheets (440px from the right, full width on a phone), the frame of the Giving gift panel: they never block the page and never close on an outside click.

**One rule for both**: anyone can use a fund or tag, and anyone can add one on the fly (the gift sheet's "New fund…", the donors list's Add tag). Renaming, reordering, merging and deleting is for owners and admins, checked on the server. Members see the sheet's lists as text with "Only owners and admins can change these."

### Giving → Funds and categories

Opened from a text button in the Giving header, **Funds and categories**, and from `?tab=donation-options`.

- Two sections, **Funds** and **Categories**. Each is a ruled list: the name, "41 gifts" in `--ink-2`, and a **⋯** menu: Rename · Move up · Move down · Delete.
- **Rename** turns the row into a field in place; Enter saves, Escape puts it back. A name already used reads "There's already a fund called General."
- **Delete** confirms in place: "41 gifts use General. They'll show No fund yet. This can't be undone." with **Delete General** in `--red`. A label with no gifts deletes with a plain confirm.
- **Add a fund** / **Add a category**: a field at the foot of each list.
- The order here is the order in every fund and category picker.
- One line at the foot: "Campaigns have their own screen." linking to Campaigns.

### Donors → Fields and tags

Opened from a text button in the Donors header, **Fields and tags**, and from `?tab=custom-fields`.

**Tags** (first, because they are used daily):
- A ruled list: the tag as a neutral chip, "18 people" (a link that opens the donors list showing them), and **⋯**: Rename · Merge into… · Delete.
- **Merge into…** picks another tag and confirms in place: "Move 18 people from Board to Board members, then delete Board?" People in both keep one. All of it happens at once or not at all.
- **Delete** confirms in place: "18 people lose this tag. This can't be undone."
- No colours: v2 shows tags as neutral chips.

**Fields** (custom fields on each person):
- A ruled list: label, type in words ("Text", "Number", "Date", "A choice of: Yes, No, Maybe"), **⋯**: Edit · Delete. Twenty at most.
- **Add a field** opens an in-place panel: Label, Type (radio, with a choice list for "A choice of"). Type can't be changed later, and the panel says so before saving.
- **Delete** confirms in place with today's sentence: "The field disappears from profiles, imports and exports. What was typed in it stays stored but isn't shown anywhere."

---

## Release 3c: Mailings gains Year-end statements and Templates

Mailings gets a tab bar like Giving's (`role="tablist"`, the current tab a soft pill): **Group emails** · **Year-end statements** · **Templates**. Group emails is today's page, unchanged.

### Year-end statements

The job: in January, every giver gets one correct statement of last year's giving for their tax records, once.

One page with numbered sections, as a group email draft is:

1. **Which year** — a select, last calendar year first, five years back. One line: "412 people gave in 2026. 398 have an email address."
2. **Who gets one** — a ruled list: tick, name, total, gift count, and a state: "Ready", "No email address" (no tick), "Sent January 12" (unticked; ticking it again asks "Send a second copy?"). Shortcuts: Everyone ready · Clear. People without an email are counted with "Printing statements comes later."
3. **What it says** — the statement is built, not typed: the organisation's logo and name, the person's name and address, "Your giving in 2026", every gift as a row (date, amount, fund), the total, the tax ID, the tax wording from Settings → Organisation, and the line "No goods or services were provided in exchange for these gifts." One optional note from the organisation above the gifts (plain text, 600 characters). Subject: "Your 2026 giving statement from {organisation}".
4. **Check and send** — the real statement of any ticked person in the same preview frame as group email (pick who with "Show"), **Send me a test**, then **Send 398 statements** (the page's one filled button), then the same ten-second hold with Undo as a group email.

It sends through the Mailings pipeline: the organisation's mail address, the monthly limit, batches, "Paused" with Continue, and a row under Sent ("2026 year-end statements · 398 people").

**Unsubscribed people still get their statement** (owner's decision, 2026-12-10): it is a record for their taxes, not a group email. So a statement:
- goes to people on the organisation's do-not-email list; the list in section 2 shows them as "Ready" with "Unsubscribed from group email" in `--ink-2`;
- has no Unsubscribe link. Its footer keeps the postal address and says: "You're receiving this because you gave to {organisation} in 2026. It's a record for your taxes, so it is sent even if you've unsubscribed from group email.";
- never adds anyone to, or removes anyone from, the do-not-email list.

The exception belongs to statements alone and is decided in the database: a mailing is marked as a statement when it is made, and the function that hands out batches skips the do-not-email check only for that mark. Every group email still honours it. This needs a migration (the mark on `mailings`), raised in 3c's own plan before it is written. The numbers come from the database at send time, never from the browser. Each person's timeline gets "Year-end statement for 2026" at 0 points.

Needs the organisation's sending details (as group email does) and a filled-in name; a missing tax ID is allowed but warned: "Your statements won't show a tax ID. Add it in Settings → Organisation."

### Templates

Saved emails for one person or a small group, sent from your own Gmail (the Write window on a profile or the donors list).

- A ruled list: name, subject, "Edited December 4", **⋯**: Edit · Delete (confirms in place).
- **New template** (filled) and Edit open a sheet: Name, Subject, Message. Under the message, three buttons that insert a blank to be filled in when it is sent: **Their name**, **Your organisation**, **Today's date**. In the field they show as `{{donor_name}}`, `{{org_name}}`, `{{date}}`.
- The Category choice (Standard / DAF / Institutional) is dropped from the screen: nothing reads it. Stored values stay.
- In the Write window, the template picker gains **Manage templates**, which opens this tab.

### Blanks are always filled

The server fills the three blanks for every Gmail send, one person at a time, with the organisation's stored name. A blank it doesn't know (a typo such as `{{donor_nam}}`) stops the send before anything goes, with "This email has a blank Vantage doesn't know: {{donor_nam}}." under the message.

---

## Words and states

- Every sentence on these pages lives in one words file per release, unit-tested where it is built from numbers.
- Loading: skeletons the shape of the list. Errors: say what failed and offer **Try again**; one failing section never blanks the page.
- Sentence case throughout ("Funds and categories", "Year-end statements").

## Accessibility

- The Settings list is a `nav` with `aria-current="page"` on the open row. Opening a page moves focus to its title.
- Every in-place panel takes focus on its first field and gives it back to the button that opened it on Cancel or Escape.
- Switches are real switches (`role="switch"`, `aria-checked`) with visible "On" / "Off".
- Every confirm names the thing and the consequence in words; the red button is never the first focus.

## What must stay true

- Every read and write is filtered by the session's organisation; roles are checked on the server, and a control a person can't use is not shown.
- Old `?tab=` addresses keep working, including the Stripe returns on Billing and the QuickBooks and Gmail returns on Connections.
- A v1 organisation's Settings does not move by a pixel.
- A statement goes to a person at most once per year unless someone chooses "Send a second copy".
- Only a year-end statement may reach someone on the do-not-email list; a group email never does.
- Nothing is shown that is not real.

## Left out

Profile pictures; changing your sign-in email yourself; resending an invite (cancel and invite again); scopes on API keys; tag colours; printing statements and mailing labels (Slice 7); Scout drafting templates (Slice 5); in-app notifications.

## As built in 3a (where the build differs from this page)

- **Activity log sentences** are the sentence each change stored when it was made (`audit_logs.summary`, which names what changed); the "{action} on a {thing}" wording is only for a row without one. Nothing marks a change as made through Scout yet, so "Scout, for Jane" is not shown.
- **Gifts** is offered under Show only once something of that kind is logged; adding a gift writes no log line today, so it does not appear.
- **Tax ID** is checked as 12-3456789 on the v2 page only; v1 saves what it always accepted, so a stored ID in another shape never blocks a v1 save.

## As built in 3b (where the build differs from this page)

- **A renamed fund keeps its QuickBooks name.** The first rename stores the old name (`org_donation_options.qb_name`), and the sync matches a receipt by either name, so a renamed fund keeps receiving its gifts and no duplicate appears. When QuickBooks is connected, a fund's Delete confirm adds: "If QuickBooks still uses this fund, it will come back on the next sync."
- **Deleting a tag says what else uses it**, when anything does: "2 saved reports use this tag and will come up empty." and "1 draft email will ask for its group again." **Merging repoints them** in the same step and says so: "1 saved report and 1 draft email will use Board members instead." Sent emails are never changed.
- **Add a tag**: a field at the foot of the tag list, open to every team member, so the first tag no longer needs a profile.
- **Type** in "Add a field" is a drop-down of four, not radio buttons: it keeps the panel short inside a 440px sheet. Choices are typed one per line.
- **Move up / Move down** say the new place to screen readers ("Missions is now 2 of 5.") and keep focus on the row's menu.
- **A tag name is unique without regard to case** in the sheet (Board and board cannot both be made here); the database itself still only refuses an exact match.
- **The old addresses** `?tab=donation-options` and `?tab=custom-fields` go to Giving and Donors with the sheet open (`?funds=1`, `?fields=1`, each read once and removed). Both rows are gone from Settings' "Moving soon".
- **v1 is unchanged on screen**, but its fund and category rename and delete (and the phone app's) are now for owners and admins too; a member gets "Only owners and admins can change funds and categories."

## As built in 3c, part A (where the build differs from this page)

Part A is Templates and "Blanks are always filled". Year-end statements is part B.

- **Two tabs in part A**: Group emails · Templates. Year-end statements took its place between them in part B (below).
- **Who may**: anyone on the team can add a template; **Edit** and **Delete** are for owners and admins (the "⋯" menu is not drawn for a member, who sees "Only owners and admins can change these."). The v1 Email templates page looks the same, but its edit and delete are now for owners and admins too.
- **One filled button per tab**: "Write a group email" shows on Group emails, "New template" on Templates.
- **A blank goes where the cursor is**, in the subject or the message, whichever was typed in last (the message when neither was).
- **A template with a blank Vantage doesn't know is refused when it is saved**: "This template has a blank Vantage doesn't know: {{donor_nam}}." Everything wrong with the form is shown at once.
- **Closing the sheet with changes asks first**, in place: "You have changes that aren't saved." Keep editing · Close without saving.
- **More than three templates**: a database rule allowed one per old category. Migration `20261221000000_template_limit` removes it; new templates are stored as Standard.
- **The Write window**: picking a template puts the person's name in for reading (when writing to one person) and today's date, written "December 11, 2026" as the server writes it; the organisation's name is filled in when it is sent, and one line says so: "Blanks like {{org_name}} are filled in when it's sent." The blank buttons there now also insert at the cursor.
- **The old address** `?tab=email-templates` opens Mailings on Templates (`?tab=templates`, read once and removed).

## As built in 3c, part B (where the build differs from this page)

Part B is Year-end statements. Mailings now has its three tabs, and Settings has no "Moving soon" group: the old address `?tab=year-end` opens Mailings on Year-end statements (`?tab=statements`, read once and removed).

- **The mark is a table of its own**, not a column on `mailings`: `mailing_statements`, one row per statement send (the year, the note, the tax ID and tax wording as they were). Each recipient's statement is frozen on its row when Send is pressed, so the email that goes out is the one that was counted, whatever is added or changed afterwards. Migration `20261222000000_statements`.
- **Donor-advised fund gifts** (owner's decision, 2026-12-11): listed under their own heading, "Through a donor-advised fund", and left out of the total, because the fund, not the giver, holds the tax record. Someone who gave only that way still gets a statement, which says so. In the list their line reads "+ $300.00 through a donor-advised fund".
- **A fourth state, "Can't be emailed"**: an address that bounced or complained is still held back, with no tick. Unsubscribed people read "Ready" with "Unsubscribed from group email".
- **Two people at one address get one email** with a section each. The list says so when it happens: "2 people ticked. 1 email, because some share an address." The Sent row counts emails.
- **The preview sits beside the sections** from 1280px and between "What it says" and "Check and send" below that, as a group email draft's does. "Show" picks whose statement; with nobody ticked it says "Tick someone to see their statement."
- **The gift table** is Date · Fund · Amount, oldest first. The note sits above everyone's gifts, once per email; the tax ID, tax wording and the "No goods or services" line come once per email, after the gifts.
- **The year that is still running is not offered**: the select is last year and the four before it.
- **Over 12 people, a "Find someone" box** narrows the list by name; the list shows 50 at a time with "Show more".
- **"Sent" also covers "may have been sent"**: a statement the mail service never confirmed counts as sent, so nobody gets two by accident; ticking that person asks "Send a second copy?" like any other.
- **One send per year at a time**: while a send for a year is still going (or paused), another for that year cannot start; "Before you can send" says so. The paused send is listed at the top of the tab with Continue.
- **No "Try those again"** on a statement send. Someone whose email failed reads "Ready" again on the tab and is sent from there.
- **A statement's own page** (opened from the Sent list) shows the subject, who it went to, and the first person's statement as it was sent. It has no "Use again", and it is never listed under Group emails.
- **Members** see the page, the preview and "Send me a test" (which shares group email's ten tests an hour), and one line: "Only owners and admins can send statements. You can look, and send yourself a test."
- **Limits**: a statement send counts toward the same monthly allowance as group email, and the free trial's 50 per send applies.
- **The timeline line** is a receipt at 0 points: "Year-end statement for 2026".
- **Three tabs on a phone** wrap onto a second line rather than scroll sideways.
- **Not built**: printing statements or a PDF, a statement for a fiscal year, choosing which gifts count.

## Where this departs from the ui-ux-pro-max recommendation

- The skill's `--design-system` answer for "nonprofit CRM settings" was a bold, block-based red palette meant for consumer apps. `MASTER.md` is kept; the skill's UX rules are what was used here.
- The skill's `breadcrumb-web` rule asks for breadcrumbs three levels deep. Settings is two levels, so a single back link on phones and the side list on wider screens do the job.
- The skill recommends confirmation windows before destructive actions. Every confirm here opens in place, under the row, as `MASTER.md` asks ("always ask for confirmation in the page"): the person keeps sight of what they are deleting.
- The skill prefers `disabled` controls with reduced opacity for actions a person can't take. Here they are left out, with one line saying who can, because a disabled button with no reason is the fault this slice removes.
