# Choose who has a meter (v2, slice 17)

> Overrides `MASTER.md` only where it says so. Behind `experience_v2` and `touchpoint_meter`. Designed with the `ui-ux-pro-max` skill (2026-12-05).

## The job

"We only want to spend tailored touchpoints on the people who warrant them." A small ministry gives monthly $20 givers mass communication, and gives major donors and prospects (some of whom have not given yet) personal attention. The meter should count only the second group, so Ready to ask, Major gifts and Scout talk only about them.

## The choice (per organisation)

| Choice | What it means | Default |
|---|---|---|
| **Everyone** | Every person has a meter (today's behaviour). Nothing about any screen changes. | Yes |
| **Only people we switch on** | Only people switched on have a meter. Everyone else still has touchpoints on their timeline; they just have no meter, so they never appear as ready to ask. | |

- Owners and admins change it; members see it in words.
- Moving to "Only people we switch on" keeps a meter for **people already being worked**: a meter size someone set by hand, an open ask, or points already logged. The window says how many before saving.
- Each person's choice is remembered: going back to Everyone and later to Only people we switch on brings back the same people (nobody already switched off is switched back on).
- Turning a person's meter off never resets it. Turning it back on shows it as if it had never been off, counting everything logged meanwhile.

## Pieces

### 1. "Who has a meter" window
Opened by a text button "Who has a meter" on Major gifts (beside "Who's on this list") and under the Meter heading on a profile. Radix Dialog from `components/ui/dialog.tsx`, `sm:max-w-lg`, same structure as Major gifts' rules window, `useReturnFocus()`.

- Title: "Who has a meter". Description: "A meter counts touchpoints toward an ask. Touchpoints are kept for everyone either way."
- Two choices as `RadioList` rows (one line of help under each):
  - "Everyone" — "Every person in Vantage has a meter."
  - "Only people we switch on" — "Switch people on from their profile or the donors list. Good when most givers get group mail rather than personal touchpoints."
- When the chosen option differs from the saved one, one line under the list (`text-ink-2`, `aria-live="polite"`):
  - to Only…: "38 people already being worked will keep a meter." (count from a dry run; "Working out who keeps a meter…" while it loads; "No one is being worked yet, so no one will have a meter until you switch people on." when 0).
  - to Everyone: "Everyone will have a meter again. Who you switched on or off is remembered."
- Buttons: primary "Save" (disabled until the choice changes; "Saving…" while saving), text "Cancel". Toast "Saved. Only people you switch on have a meter." / "Saved. Everyone has a meter."
- Members: no radios. One sentence: "Everyone has a meter." or "Only people someone switches on have a meter (38 now)." and "An owner or admin can change this." Close button only.
- Error: inline line "That didn't save. Try again." focused, window stays open.

### 2. Profile: "Track with a meter"
Only in "Only people we switch on". Sits on the Meter heading's line in **Where things stand**.

- shadcn `Switch` (Radix) with a visible label "Track with a meter" (`<label htmlFor>`), 44px tall hit area.
- On: the meter as today.
- Off: no meter, no "Change what full means", no Record an ask, no Asks tab; Scout's summary uses the existing "Meter off" sentence. One quiet line under the heading: "No meter for Vanessa. Touchpoints are still kept."
- When someone has switched it (on or off): small `text-ink-3` "Switched on by Dana on Dec 5" / "Switched off by Dana on Dec 5", the day in the viewer's time zone (left out if unknown).
- The switch and its lines sit outside the section's own loading, so a person can be switched on even when the rest of Where things stand failed to load.
- Changing what full means or recording an ask for a person without a meter is refused on the server ("This person has no meter. Switch it on from their profile first."); Major gifts says the same in a toast.
- Changing it: the switch moves at once, the section reloads quietly, toast "Meter on for Vanessa." / "Meter off for Vanessa." On failure the switch goes back and the toast says "Couldn't change the meter. Try again."
- Beside it, a text button "Who has a meter" for everyone (opens the window).
- In "Everyone" there is no switch; the text button "Who has a meter" still shows under the Meter heading for owners and admins only (members have nothing to change there).

### 3. Donors list
Only in "Only people we switch on":
- Meter column: people without a meter show "No meter" in `text-ink-3` (not a dash, which already means "nothing logged yet").
- Bulk bar: a "Meter" text button (Lucide `Gauge`, 1.5 stroke) opens a `BulkDialog`: title "Meter for 12 people", `RadioList` "Turn the meter on" / "Turn the meter off", confirm "Turn on" / "Turn off". Toast "Meter on for 12 people." Not destructive (off keeps everything), so not red.
- Preview: "No meter" line in place of the bar.

### 4. Major gifts
- "Who has a meter" text button beside "Who's on this list".
- A person without a meter who is on the page for another reason (open ask, someone looks after them) is shown the way the page shows everyone when the meter is off: last gift in place of the meter, and grouped In touch / Out of touch.

## Everywhere else
No new controls. Home's Needs you, the v1 Ready to ask card, the donors map's Ready filter, Reports' and Campaigns' "Ready to ask" chips and Scout's "who's ready to ask" all count only people with a meter, because they read the same list.

## Words
Use "meter", "switch on", "switch off". Never "track", "enrol", "opt in" in sentences (the switch label "Track with a meter" is the one exception: it says what the switch does).

## Checklist (from MASTER and ui-ux-pro-max)
- Visible labels; switch and radios keyboard-operable; focus rings in indigo; touch targets 44px.
- Colour is never the only signal ("No meter" is words).
- Loading feedback on every save (button text, switch disabled while saving); toasts never steal focus.
- Both themes, v2 tokens only; no gradient, no sparkle.
- 375 / 768 / 1024 / 1440: the window fits at 375 with scroll inside; the profile line wraps under the heading below 480px.

## Left out
- A "Has a meter" filter on the donors list's Show me and on the map (the map's Ready filter already follows the choice).
- Switching meters from Home, from Scout's chat or from Settings (Settings belongs to the Connections slice).
- Choosing per tag or per giving level automatically ("everyone over $1,000"): by hand only, as Eric asked.
