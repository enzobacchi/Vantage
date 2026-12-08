# Frame extras (v2, slice 20)

> Overrides `MASTER.md` only where it says so. Behind `experience_v2` (the icon is site-wide). Designed with the `ui-ux-pro-max` skill (2026-12-07).

## The job

Three small things a person notices in the first week: "How do I tell them something is wrong?", "Where is Scout?", "What is this green icon in my tab?", and for Eric, "A coffee should count for more than that."

## 1. Feedback and Ask Scout in the top bar

To the right of the capture bar, in this order:

| Button | Shows | Does |
|---|---|---|
| **Ask Scout** | marigold dot (10px) + "Ask Scout" | opens Scout's window (`useChatOverlay().open`), tooltip "Ask Scout ⌘J", `aria-keyshortcuts="Meta+J Control+J"` |
| **Feedback** | Lucide `MessageCircle` (18px, stroke 1.75) + "Feedback" | opens the existing Help & Feedback window (`useAppShell().openFeedback`) |

- Quiet text buttons, never filled: 44px tall, 12px radius, `text-ink-2`, 14px semibold, hover `bg-surface-2` and `text-ink`, indigo focus ring, `cursor-pointer`. 4px between them (they are one group); 8px between the group and the capture bar comes from the header's gap.
- Widths: from 1024px, icon and label. From 768 to 1023px, icon only (44×44) with `aria-label` and the tooltip, so the capture bar keeps its room. Under 768px they are not rendered: the phone routes are the account menu's "Help & Feedback" and the search window's "Ask Scout" and "Send feedback" rows.
- The dot is Scout, so it is allowed here; no sparkle, no gradient, no logo spin.
- Search window (v2): one row "Send feedback" at the end of the Scout group, `MessageCircle` icon.

## 2. Feedback email (what Enzo receives)

Subject `[Vantage Feedback] Bug — SALT Outreach`. Body: the kind, From (name and email), Organisation, Page (path only), then the message. Reply goes to the sender. When a name cannot be looked up the ids are shown instead; the email is never held back for it.

## 3. Icon

An indigo `#312E81` tile with a white `#FFFFFF` V and the marigold `#F5A20B` dot; the V and dot are the numbers in `components/v2/vantage-mark.tsx` (viewBox 32, path `M6 10 16 26 26 10`, stroke 4.2 round, dot at 16,8 radius 3.4), drawn at 72% of the tile and centred. Tile corner radius 22% (the browser tab and Apple round it further themselves). The maskable icon is a full square with the mark at 56%, inside the centre 80% circle. One picture for light and dark: white on indigo reads on either browser bar. Literal hex is used because an icon file is outside the app's CSS.

Files: `icon.svg`, `favicon.ico` (16, 32, 48), `icon-32.png`, `apple-icon.png` (180), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`. Manifest `theme_color` `#312E81`. `vantage-icon.png` stays: v1 screens draw it.

## 4. "Points per touchpoint" window

Opened by a text button "Points per touchpoint" in the Major gifts header, after "Who has a meter". Only when the meter is on for the organisation.

- Radix Dialog from `components/ui/dialog.tsx`, `sm:max-w-lg`, `max-h-[85dvh]` with its own scroll, `useReturnFocus()`; the structure of the "Who has a meter" window.
- Title "Points per touchpoint". Description "How much each kind of touchpoint fills a meter. Changes count from now on; touchpoints already logged keep their points."
- A ruled list (hairlines between rows, no cards). Each row, 56px min: the kind's name as a `<label htmlFor>` on the left; on the right a number box 88px wide, 44px tall, right-aligned `tabular-nums`, `type="number"` `inputMode="numeric"` `min=0` `max=100` `step=1`.
- A row whose value differs from the default shows under the name, in 14px `text-ink-2`: "Default 15" and a text button "Use default" (44px hit area). Words, not colour, mark the difference.
- Kinds listed: Email, Text, Call, Handwritten note, Meeting, Event, Coffee or meal, Visit, Note, in that order, then any kind the organisation has of its own. Task, Bulk email and Receipt are never listed and stay at 0.
- Bad value (empty, not a whole number, under 0, over 100): on blur, "Use a whole number from 0 to 100." under the row in `text-red`, tied with `aria-describedby`, `aria-invalid`. Save with a bad row moves focus to the first one and saves nothing.
- Buttons: primary "Save" (disabled until something differs from what is saved; "Saving…" while saving, fields disabled), text "Cancel". The only filled button in the window.
- After Save: the window closes, toast "Saved. New touchpoints use these points."
- Loading: nine skeleton rows. Load failure: "Couldn't load this." with "Try again". Save failure: "That didn't save. Try again." in a focused `role="alert"`; the window stays open with what was typed.
- Members: the same list with the numbers as text, "An owner or admin can change this.", Close only.
- At 375px the window fits with scroll inside; rows keep name left and box right.

## Words

"Points", "touchpoint", "kind". Never "weight", "score" or "value" for points.

## Checklist (from MASTER and ui-ux-pro-max)

- Visible labels on every box; icon-only buttons have `aria-label` and a tooltip; focus rings in indigo; 44px targets with 4–8px between.
- One filled button per surface; header buttons are text buttons.
- Errors beside the field, announced, with what to do; save feedback on the button; toast does not steal focus.
- Both themes, v2 tokens only (icon files excepted); no gradient, no sparkle.
- 375 / 768 / 1024 / 1440.
- `experience_v2` off: no header buttons, no search row, no points button; v1 does not move by a pixel.

## Left out

- Hiding, renaming or adding kinds (the option not taken; a later small release).
- Points for Task, group email and receipts (group email at 0 is a promise in Mailings).
- Rewriting points on touchpoints already logged.
- The window in Settings or on the profile.
- Feedback and Ask Scout in the phone bottom bar (phone slice).
- "Log a touchpoint" shows a changed number on its chips only after the page is next loaded (it reads the kinds once per load; what is saved is always the new value).
