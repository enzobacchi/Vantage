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

Changed 2026-12-09 (owner's decision): no indigo tile. The icon is the bare mark, an indigo `#312E81` V and the marigold `#F5A20B` dot with nothing behind it. It is the same mark as on Stripe's pages and the website header. The V and dot are the numbers in `components/v2/vantage-mark.tsx` (viewBox 32, path `M6 10 16 26 26 10`, stroke 4.2 round, dot at 16,8 radius 3.4), centred.

- **Browser tab** (`icon.svg`, `favicon.ico` 16/32/48, `icon-32.png`): the bare mark on a transparent background, with the 32 box drawn at 120% so the V spans about 91% of the icon. In a dark browser the SVG turns the V to the dark-mode indigo `#A5A3F7` (`prefers-color-scheme` inside the file); the dot stays marigold. The PNG and ICO fallbacks cannot follow the theme and keep `#312E81`.
- **Installed app** (`icon-192.png`, `icon-512.png`): the mark at 80% on a white rounded tile (22% radius), so it reads on any Dock or wallpaper.
- **Home screens that round the icon themselves** (`apple-icon.png` 180, `icon-maskable-512.png`): a full white square, the mark at 80% for Apple and at 56% for maskable (inside the centre 80% circle).

The drawing lives in `lib/frame-extras/icon.ts` and the files are made by `scripts/make-icons.ts`. Literal hex is used because an icon file is outside the app's CSS. Manifest `theme_color` `#312E81`. `vantage-icon.png` stays: v1 screens draw it.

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
