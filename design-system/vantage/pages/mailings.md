# Mailings (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. A v1 organisation gets "not found" at this address.
> Reference: canvas board "Mailings" (`Mailings.dc.html`) on page "Round 2 — blank page". The board leads with Scout's thank-you letters; this release builds what the board calls "Appeals", grown into a full group email, because that is what a design partner needs before switching. The board's other two parts are later releases.

## Purpose

Tell a group of people something, and be sure it went to the right people, once. Pick who, write it, see exactly what they will get, send it, and find it again later.

## Two screens

### Mailings (`/dashboard/mailings`)

0. **Tabs** — under the header: **Group emails** · **Year-end statements** · **Templates** (`settings.md` → Release 3c). Everything below is the Group emails tab, and "Write a group email" shows only there.
1. **Header** — "Mailings", then one line: "Nothing leaves Vantage until you have read it and pressed send." Button: **Write a group email** (the screen's one filled button).
2. **Sending details** — shown in place of the lists until an owner or admin has filled it in, and reachable afterwards from a text button "Sending details". Three fields: the name donors see, the organisation's postal address, the giving-page link (optional). One line says why the address is asked for: "The law asks for a postal address at the bottom of every group email." A member sees "An owner or admin needs to fill in the sending details first."
3. **Still sending** — only when an email stopped half-way: subject, "Paused, 1,200 of 3,000 sent", **Continue** (secondary) and Open.
4. **Drafts** — a ruled list: subject (or "No subject yet"), who it is for, "Edited December 4". The row opens the draft; Delete asks first and uses `--red`.
5. **Sent** — a ruled list: subject, "412 people", the date, who sent it. The row opens the sent email. An email that was stopped says "Stopped after 120 of 412".

### One email (`/dashboard/mailings/[id]`)

A back link, "All mailings", then the subject as the page title ("New group email" until there is one).

**A draft** is one page with three numbered sections, each a section title with its number in words ("1. Who it goes to"). They are sections of one page, not a wizard: nothing is hidden, and each can be changed at any time.

1. **Who it goes to** — a radio list, one choice at a time:
   - Everyone with an email address
   - People who gave between two dates (two date fields, with quick picks: Last month, This year, Last year)
   - People with a tag (a select)
   - People a teammate looks after (a select; "You" first)
   - People who gave last year and not yet this year
   - The Major gifts list
   - A saved report (a select; only reports the Reports screen can run again, never a fixed copy; the group is exactly the list that report shows today)

   Under the list, as soon as a choice is made: "412 people." then, only when any apply, "9 have no email address, 3 have unsubscribed and 2 share an address with someone else, so they are left out." **See who they are** opens a sheet from the right with the people (name, address, a tick-box each); unticking leaves that person out and the count follows. **Add addresses** opens a small field for up to 20 typed or pasted addresses.
2. **What it says** — the subject; a two-way choice of look (**With your logo** / **Plain, like a personal email**); a two-way choice of who it is from ("Dana Whitfield, Sample Outreach" / "Sample Outreach") with the address it will come from and where replies go shown under it in `--ink-2`; then the blocks. Each block is a hairline box with its kind as a small label, its fields, and three icon buttons with labels for screen readers: Move up, Move down, Remove. **Add a block** is a menu: Greeting, Heading, Text, Picture, Video, Button, Divider. The footer is shown under the blocks as a fixed, greyed box: the organisation's name, postal address and "Unsubscribe", with "Always included" beside it.
3. **Check and send** — **Send a test to myself** (secondary; "Goes only to dana@example.org") and **Send to 412 people** (the page's one filled button; 48px tall).

**The preview** is the real email in a frame, with a Phone / Computer width switch above it. From 1280px it sits beside sections 1 to 3 and stays in view while the page scrolls; below that it sits between "What it says" and "Check and send". It follows the editor a moment after typing stops. The frame always keeps the email's true width (375px for Phone, 640px for Computer), so the email wraps exactly as it will in an inbox; when the box is narrower than that, the whole frame is drawn smaller to fit and the line under the switch adds "Made smaller here to fit." It never scrolls sideways. It opens on Computer unless that would have to be drawn below 60% of its size (a phone), where it opens on Phone; once the person picks a width, their choice stays.

**Saving** is automatic: a short line near the title says "Saving…" then "Saved." A failed save says "Couldn't save. Try again" and keeps what was typed.

**A sent email** shows: a green line "Sent to 412 people on December 4 by Dana."; who it was for; the left-out counts; the email as it was sent (the same frame); and the people it went to (name, address, and a word: Sent, Failed, Not confirmed, Left out when stopped). Buttons: **Use again** (secondary; starts a new draft from it).

## Sending, step by step

1. **Send to 412 people** opens a window: "Send this to 412 people?" / "It comes from Dana Whitfield, Sample Outreach. It cannot be called back once it has gone." **Send now** (that window's own filled button) and Go back.
2. In place of the send button: "Sending in 10 seconds." with a count that falls and **Undo**. Undo, leaving the page, or closing the tab sends nothing.
3. A progress bar with words: "Sending. 120 of 412." and **Stop sending**. A line under it: "Keep this page open until it finishes." Stop asks once: "Stop here? 120 have gone and cannot be called back. The other 292 will not be sent."
4. Done: a green line, "Sent to 412 people." If some failed: "Sent to 409 people. 3 could not be sent." with the three listed and **Try those again**.
5. If the count changed between pressing send and sending (someone unsubscribed, a donor was added), nothing is sent and the window comes back with the new number.

A paused email (the tab was closed mid-way) opens on step 3 with "Paused. 1,200 of 3,000 sent." and **Continue**.

## Rules

- One filled indigo button per screen: "Write a group email" on the list, "Send to N people" on a draft. A sent email has none. The confirm window's "Send now" is that window's own.
- No Lora and no marigold dot anywhere on these screens: Scout writes nothing here in this release. The counts sentence is interface text, in the sans.
- A member can write, preview and send a test. The send button is replaced by a line: "An owner or admin sends group emails. Ask one of them to open this draft and send it."
- The send button is disabled, with the reason in words beside it, until there is a subject, at least one block with something in it, a group with at least one person, and sending details. The reasons are listed, not hinted: "Add a subject." "Choose who it goes to."
- The from-address is never typed. It is the signed-in person's own address when the organisation's own mail domain is set up and their address is on it; otherwise the organisation's Vantage mail address, with replies going to the signed-in person.
- Counts use `tabular-nums`. People are "people", never "recipients" or "contacts".
- Greeting: a choice of word (Hi, Hello, Dear), the person's first name, and a word to use when there is none ("Friend" to start with). The block shows an example: "Hi Maria,".
- Text: plain paragraphs. A blank line starts a new paragraph; a typed web address becomes a link. No bold or italics in this release.
- Picture: choose a file (PNG, JPEG, WebP or GIF, made smaller in the browser before it is sent, 2 MB at most), a required description "for people who cannot see it", and an optional link.
- Video: a YouTube link. The email shows the video's cover picture and a "Watch the video" button whose words can be changed. A line in the block says why: "No mail program plays video inside an email, so people get the cover picture and a button."
- Button: words and a link. "Give now" fills in the giving-page link from the sending details when there is one.
- Links must start with `http://`, `https://` or `mailto:`. Anything else is refused beside the field: "That link needs to start with https://".
- Forty blocks at most. Subject 150 characters at most.
- The caps are said in words when reached: "A group email can go to 5,000 people at most. This group has 6,214." / "Your organisation has sent 14,800 of 15,000 group emails this month, so this one cannot go until next month."
- On the free trial (no plan chosen) the caps are 50 people an email and 100 emails a month, and the words say what is left and how to lift it: "On the free trial a group email can go to 50 people at most. This group has 120. Choose a plan to lift the limit." / "Your free trial has 3 of 100 group emails left this month, and this one would go to 5 people. Choose a plan to lift the limit." A "Choose a plan" link to billing sits under the sentence. While there is room, one quiet line under the count says the allowance: "Free trial: up to 50 people an email, 63 of 100 group emails left this month."
- Deleting a draft and stopping a send always ask first, name what will happen, and use `--red`.
- Dates: "December 4" in the current year, "December 4, 2025" otherwise.

## The email itself

Outside the app's styles, so it carries literal colours and sizes and no Vantage branding.

- One column, 600px at most, left-aligned text, system font stack, 16px body on white with near-black text; links and the button in a dark neutral blue that passes contrast on white. It must read correctly with pictures switched off and in dark mode (no white-on-transparent anything).
- **With your logo**: the organisation's logo (or its name in bold when there is no logo) at the top, then the blocks, then the footer under a hairline.
- **Plain**: no logo and no header; the blocks start at the top, as a typed email would. The footer is smaller but still there.
- Footer, always: organisation name · postal address · "Unsubscribe". A second line: "You are getting this because you are in {organisation}'s records."
- A plain-text version is always sent alongside.
- Built with tables and inline styles so Outlook shows it correctly. The button is a padded table cell, not an image.

## The unsubscribe page (`/unsubscribe/[token]`, public)

Not inside the app frame; no menu, no sign-in. Centred, calm, the organisation's name only.

- "Stop group emails from Sample Outreach?" / "You will still get receipts and personal replies." **Unsubscribe** (filled).
- After: "Done. You will not get group emails from Sample Outreach." with a text button **Subscribe again**.
- A link that is not recognised: "This link is no longer valid." Nothing else.
- From a test email: "This was a test. In the real email this link is each person's own."
- Works in light and dark by the browser's own setting. It shows nothing about the person: no name, no address.

## States

- **Loading**: a skeleton in the shape of each screen.
- **Nothing yet**: "No group emails yet." / "Write the first one. Nothing is sent until you press send." with Write a group email.
- **Error**: each list fails on its own with "Couldn't load this." and Try again. The count under "Who it goes to" fails on its own the same way, and the send button stays disabled until it loads.
- **A group with nobody in it**: "Nobody matches that yet." in place of the count.
- **Everyone left out**: "All 3 people in this group have unsubscribed or have no email address."
- **Not set up on this server** (no mail domain configured, or the tables are missing): the list screen shows "Group email is not set up here yet." and no write button.
- **A draft opened by a second person while the first is sending**: it shows the progress, not the editor.
- **Not found**: "We couldn't find this email." with a link back to All mailings.
- **Saved**: sending details and deleting a draft confirm with a toast. A test confirms in place beside its button: "Test sent to dana@example.org."

## Responsive

- 375: one column. Radio rows, selects and block boxes take the full width. The preview is its own section above "Check and send", opening on Phone, drawn slightly smaller to fit. The people sheet is full width.
- 768 and 1024: one column, 720px at most, the preview section on Computer, at full size at 768 and a touch smaller at 1024 (the menu takes room there). Neither the page nor the preview scrolls sideways at any width.
- 1280 and up: two columns, the editor (about 560px) and the preview (the rest, at most 672px: the 640px email and the box's padding), with the preview staying in view: it is `sticky`, and the v2 frame scrolls its own content area rather than the window (see `CLAUDE.md` → App shell). The frame (`FRAME` in `mailing-editor-v2.tsx`) is the window's height less 17rem, so the line under it shows while it is held in place. Between 1280 and about 1580 the Computer preview is drawn a little smaller to fit its column. Spare height goes below the last section, never between sections.
- Every control is 44px tall; icon buttons are 44px squares with 8px between them.

## Accessibility

- The group choice is a real radio group with a legend; selects and date fields that belong to a choice are only reachable when that choice is on, and are labelled.
- Moving a block keeps keyboard focus on the same block's Move button and announces "Moved up. Block 2 of 5." in a polite live region. No drag and drop.
- The countdown, progress and results are in a polite live region; the countdown announces at 10 and at 5 only.
- The progress bar has a text equivalent ("120 of 412"), never colour alone.
- The preview frame has a title, "Preview of the email".
- Errors appear under their field and are tied to it; the first invalid field takes focus when send is pressed.
- Motion is colour and opacity only, 150 to 200ms, and off under `prefers-reduced-motion`. The progress bar's fill does not animate under it.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- The board's **Thank-yous** queue and Scout's drafted letters (the next release).
- The board's **Year-end statements** card (statements themselves are built: the Year-end statements tab, `settings.md` → Release 3c).
- The board's Scout line in Appeals ("86 people gave last year-end…") and "Draft it". No AI model is called anywhere on these screens.
- Delivered, bounced and complaint results per person (the release after this one).
- Open and click counts. They need tracking pictures and rewritten links, which hurt delivery and privacy.
- Sending later at a set time, attachments, bold and italics, saved templates beyond "Use again".
- Setting up the organisation's own mail domain from the screen (it comes with Connections).
- Menu badges.

Not carried over from v1: the Gmail compose window stays where it is (the donors list, the profile) for one-to-one and small sends; the v1 year-end receipts screen is unchanged, and v2 organisations use the Year-end statements tab instead.

## Where this departs from the ui-ux-pro-max recommendation

- The skill asks for a step indicator on multi-step flows. The three steps are numbered sections of one scrolling page with everything visible, so a stepper would only repeat the section titles; the numbers are in the titles instead.
- The skill recommends shadcn's Form with react-hook-form and Zod in the browser. The project keeps client state in `useState` and validates on the server with Zod; this screen follows the project, with the same Zod schema imported for the messages beside fields.
- The skill prefers server actions wired to `<form action>`. This screen autosaves and sends in batches, so it calls its actions from handlers, as the other v2 screens do.
- The skill suggests offering a keyboard alternative to drag and drop. There is no drag and drop at all: Move up and Move down are the only way, for everyone.
- The first draft of this page let the preview scroll sideways inside its own box on narrow screens. The skill's `horizontal-scroll` and `scroll-behavior` rules (no sideways scrolling, no scroll area nested in the page) won: the frame is drawn smaller instead.
- The skill suggests toasts for success. Results that matter here (sent, failed, test sent) are shown in place, where the person is looking, as `MASTER.md` asks; toasts are kept for results elsewhere on the screen.
