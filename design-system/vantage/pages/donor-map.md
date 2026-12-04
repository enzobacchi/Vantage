# Donors on a map (v2) — page override

> Overrides `MASTER.md` where the two differ. Everything else in `MASTER.md` applies.
> Behind the `experience_v2` organisation switch. v1 organisations see the old map unchanged.
> Reference: canvas board "Donors on a map" (`DonorMap.dc.html`) on page "Round 2 — blank page". The board's map is a placeholder drawing; the real one is Mapbox.

## Purpose

Who is near where I am going, and in what order do I see them? The page shows where people are, finds the ones worth a visit around a place, puts them in the shortest driving order, and hands the route to Google Maps. It is the Map side of the Donors screen: the same header, reached with the List / Map switch.

## Sections, in order

1. **Header** — "Donors", the count ("3,012 people and organisations"), the **List / Map switch**, Add a person (secondary). The switch is two links in one group (`role="group"`, label "View"), 38px tall inside a 44px `--surface-2` track, each with its icon and word; the current one is on `--bg` with `aria-current="page"`. "Donors" stays the current menu item on both.
2. **Map** — one hairline box, 20px radius. Everyone who has been placed is on it.
3. **Selected person** — a card over the map's bottom-left corner (in the page under the map below 768px), only while someone is selected.
4. **Not on the map** — one quiet line under the map.
5. **Plan a trip** — a hairline panel, 360px wide beside the map from 1024px, full width under it below that: three fields, then the trip.

## The map

- Mapbox's light style in the light theme and dark style in the dark theme (`light-v11`, `dark-v11`), swapped with the theme. Mapbox paint cannot take `var()`: every colour is read from the v2 tokens with `cssColor()` and read again when the theme changes.
- Height: `min(72vh, 760px)`, never under 420px; on a phone `56vh`, never under 360px. Zoom buttons top-right, 44px each. No other map controls.
- Opens fitted to everyone placed. A planned trip fits the map to its circle.

| Pin | Means | Drawn as |
|---|---|---|
| Numbered, filled | A stop on the trip, in order | A 32px `--indigo` disc with the number in `--on-indigo`; a real button with a 44px target |
| Small, hollow | Someone not on the trip | A 12px circle, `--bg` fill, 2.5px `--ink-3` outline, on the map's own layer |
| Counted circle | Several people too close to tell apart at this zoom | `--bg` fill, 1.5px `--border-strong` outline, the count in `--ink`; pressing it zooms in |
| "Ready" tag | A full meter | A `--marigold-soft` pill reading "Ready" in `--marigold-ink` under the pin, and a 3px `--marigold` ring around it. Only with `touchpoint_meter` |
| Ringed | The selected person | A 3px `--indigo` ring outside a 4px `--bg` gap |

- People with a full meter are always drawn as real buttons (hollow or numbered) so the tag is real text; the first 100 by name when there are more, the rest fall back to the hollow layer.
- Pins do not vary by amount given (the board varies their size without a legend; a size nobody can read is noise).
- After a trip is planned: a dashed 2px `--ink-3` ring at the distance chosen, and a pill top-left reading "Dashed line: 25 miles".
- Moving the map to a person or a trip is animated for 200–600ms, and instant under `prefers-reduced-motion`.
- Labels: stop pins read "Stop 1: Vanessa Hart, Winter Park, FL, ready to ask"; other real pins "Not on this trip: Daniel Okoye, Sanford, FL" (or just name and town when no trip is planned). The map region is labelled "Map of donors" or "Map of donors near Winter Park".

## Selected person

Initials (44px), name, then one line: the town, and with a trip planned either "Stop 3" or "Not on this trip: " and the reason. Someone inside the circle whom the trip on screen does not know yet (just added, or just placed) reads "Not on this trip" with no reason until the trip is planned again. Then: Given this year · Last gift (two columns); the meter (bar and "100 of 150", marigold and "· Ready" when full; hidden when nothing is logged or the meter is off); one Scout line; **Open profile** (secondary, full width). A close button (44px, "Close") top-right.

Reasons, in the sans (they are the interface's words, not Scout's):

| Situation | Words |
|---|---|
| Inside the circle, an amount was chosen, neither year reaches it | gives under $1,000 |
| Inside the circle, "Gave this year or last" was chosen, no gift in either | no gift this year or last |
| Inside the circle, qualifies, but ten others came first | the trip is full |
| Outside the circle | more than 25 miles away |

## Scout's words

No AI model writes this page. The selected person's one line is **the donors list preview's line**, from the same code (`getDonorPreviewV2`), so list and map never disagree. In Lora with the dot, size `line`. Nothing else on the page is Scout's: the summary, the reasons and the not-on-the-map line are interface text in the sans.

## Plan a trip

Fields, each with a visible label, 44px tall:

- **Where** — free text; helper under it: "A town, a zip code or an address". Enter or **Find people** plans the trip. A latitude and longitude pair ("28.59, -81.35") is accepted as typed.
- **Within** — 10 miles · 25 miles · 50 miles. Opens on 25.
- **Giving at least** — Anyone · Gave this year or last · $500 this year or last · $1,000 this year or last · $5,000 this year or last. Opens on $1,000.

Changing Within or Giving at least plans again at once when a trip is on screen. An amount means: their gifts this calendar year add up to it, or their gifts last calendar year do (the viewer's time zone; real sums of gifts), read for everyone inside the circle). "Anyone" includes people with no gift.

The trip, once found:

- "Near Winter Park, Florida" (what the place was understood as), small, `--ink-2`.
- A `--surface` box: "**7 people**" then "About 2 hours 10 minutes of driving from Winter Park, in this order". One stop: "About 25 minutes from Winter Park". When more than ten match, a second line: "23 people match. These are the 10 to see first: ready to ask, then the largest gifts." (meter off: "These are the 10 with the largest gifts.")
- When Mapbox gave no driving times: "In straight-line order. Driving times aren't available right now." with Try again; each stop then shows miles instead of minutes.
- **The stops**, an ordered list, one column so nothing wraps into a narrow strip in the 360px panel: number, then the name (a button that selects the person and brings their pin into view); under it the town and the leg ("Winter Park · 9 minutes from Winter Park" for the first, "· 12 minutes from the last stop" for the rest); under that the last gift and the meter ("$15,000 · Jun 12 · 100 of 150", "· 80 of 80 · Ready" in marigold, "· Nothing logged yet"; no meter part when the meter is off). The selected stop is `--indigo-soft`.
- "5 more people are within 25 miles and not on this trip."
- **Open in Google Maps** (opens a new tab) and **Copy link** (toast "Link copied").

How the ten are chosen when more match: full meters first (only with `touchpoint_meter`), then the larger of the two years' totals, then the more recent last gift, then the nearer person. The order is the shortest drive by road starting from the place typed; driving time runs from that place to the first stop and on to the last, and counts no time at each visit.

## Not on the map

One line, `--ink-2`, with real counts: "212 people are not on the map: 180 have no address, 32 have an address we could not place." While this visit's quiet retry is still running the second part reads "32 have an address we are still placing". One person: "1 person is not on the map: they have no address." Nothing is shown when everyone is placed. **Try placing them again** (text button) shows when there is an address to retry, works once per visit, and then reads "Placed 12 more." or "None of them could be placed."

## Rules

- One filled indigo button: "Find people" until a trip is on screen, then "Open in Google Maps" (Find people becomes secondary). Everything else is secondary or text.
- **The stop list is the map's text alternative.** It carries everything the numbered pins do, and every stop is a button. If the map cannot start (no WebGL, no key, it crashes) the map box says "The map can't be shown here. You can still plan a trip and open it in Google Maps." and the rest of the page works. People in a counted circle or on a hollow pin cannot be reached with the keyboard on the map; they are in the List.
- Selecting from a pin or from the stop list selects the same person; selecting again or pressing Close clears it.
- Where, Within and Giving at least are remembered for the browser tab (never a name or an id), so Open profile then back shows the same trip, planned again.
- The page reloads quietly after a touchpoint is logged or undone, after a person is added, and when returned to after a minute away.
- The page itself never scrolls sideways at any width. All controls are 44px.
- Addresses never reach the browser on this page: only towns and map positions.

## States

- **Loading**: a skeleton in the shape of the page (header, map box, panel).
- **Nobody placed yet**: the map box says "No one is on the map yet." / "People appear here once they have an address." with Try placing them again (when there is an address to try) and Add a person.
- **No trip yet**: the map shows everyone; the panel shows its three fields and "Type a place to see who is nearby."
- **Planning**: Find people is disabled and reads "Finding people…"; the stop list keeps its last content until the answer arrives.
- **Place not found**: under the field, "We couldn't find that place. Try a town and state, or a zip code."
- **Nobody matches**: "No one within 25 miles of Winter Park gave $1,000 this year or last." / "Try a wider distance or a lower amount." (Anyone: "No one on the map is within 25 miles of Winter Park." / "Try a wider distance.")
- **Too many tries in a short time**: "That's a lot of trips at once. Give it a minute, then try again."
- **Error**: the page fails on its own with "Couldn't load this." and Try again (the List / Map switch still shows); the trip and the selected person each fail on their own with Try again.

## Left out on purpose

Nothing is on screen that is not real. These wait for the feature behind them:

- "Save as a list" and "Share with Sam": saved lists and in-app sharing do not exist. Copy link is how a trip is shared today.
- Trip-aware Scout sentences ("A visit on this trip would add 50 points").
- Taking someone off a trip or adding someone by hand; more than ten stops (a Google Maps link carries nine stops between its start and end).
- "Near me": production's headers do not yet let the browser share its location.
- "See who" for the people not on the map: it needs a new suggestion on the donors list.
- A route line on the map: the driving times come without a road shape, and a straight line would mislead.

Not carried over from the v1 map and planner (owner's decision, 2026-12-03): the active/lapsed, assigned-to and lifetime-giving filters; the adjustable giving colour bands and their legend; the find-a-donor box; drawing a shape to pick people for a report; the AI Briefing button on a pin (the briefing is on the profile); Export CSV, Save as Report and Pin to recent; the 5 to 100 mile slider and the typed minimum by lifetime giving.

## What leaves Vantage

The place typed, and up to eleven map positions per trip, go to Mapbox (already the map and address provider). When a place is looked up, the middle point of all the organisation's placed donors goes with it, so that "Springfield" means the nearby one. No names. Map positions go to Google only when the person opens or pastes the Google Maps link.

## Where this departs from the ui-ux-pro-max recommendation

- The skill asks for every function to be reachable by keyboard. A map layer of thousands of people cannot be a tab stop each (v1's is, and it is unusable that way), so trip stops and ready people are real buttons and everyone else is reached through the List.
- The skill prefers deep links for every state. The trip is remembered for the tab rather than kept in the address, because every dashboard view shares that address and its parameters leak between views (the donors list's reasoning).
- The skill suggests cards for phones. The stop list stays an ordered list at every width, because the order is the content.
