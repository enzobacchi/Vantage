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
5. **The panel: Show me · Plan a trip** — a hairline panel, 360px wide beside the map from 1024px, full width under it below that. At its top, two tabs styled like the List / Map switch (a 44px `--surface-2` track, the open tab on `--bg`), with their icons: **Show me** (find a person, narrow who is on the map; see Show me) and **Plan a trip** (three fields, then the trip). It opens on Plan a trip. Beside the map the panel is exactly as tall as the map column and the open tab scrolls inside it, so a long trip or list never pushes the page past the map (2026-12-04, owner's feedback). Below 1024px, picking a stop or a person brings the map back into view. Tabs are real tabs (`role="tablist"`, arrow keys move between them); both stay in the page, so switching keeps each one's place and typing.

## The map

- Mapbox's light style in the light theme and dark style in the dark theme (`light-v11`, `dark-v11`), swapped with the theme. Mapbox paint cannot take `var()`: every colour is read from the v2 tokens with `cssColor()` and read again when the theme changes.
- Height: `min(72vh, 760px)`, never under 420px; from 1024px the window's height less the header (`min(100svh - 15rem, 860px)`, never under 420px), so the whole map is in view; on a phone `56vh`, never under 360px. Zoom buttons top-right, 44px each. No other map controls.
- Opens fitted to everyone placed: for an organisation across the country, the whole country. A planned trip fits the map to its circle.

| Pin | Means | Drawn as |
|---|---|---|
| Numbered, filled | A stop on the trip, in order | A 32px `--indigo` disc with the number in `--on-indigo`; a real button with a 44px target |
| Numbered, filled (ring) | — | The stop disc also has a 2px `--bg` ring, so it stands out from the darkest dots |
| Dot | Everyone else, one dot each, never grouped | Coloured **and** sized by lifetime giving in four bands (see Legend), with a 1px outline; on the map's own layer. While a trip is on screen they fade to 50% so the stops stand out |
| "Ready" tag | A full meter | A `--marigold-soft` pill reading "Ready" in `--marigold-ink` under the pin, and a 3px `--marigold` ring around it. Only with `touchpoint_meter` |
| Ringed | The selected person | A 3px `--indigo` ring outside a 4px `--bg` gap |

- People with a full meter are always drawn as real buttons (a band-coloured dot or numbered) so the tag is real text; the first 100 by name when there are more, the rest fall back to the dot layer.
- Where dots overlap, the larger givers are drawn on top, and a press picks the topmost. Each dot has an invisible press area 4px wider than itself (at least 8px). Dots are 85% of their size at country zoom and grow to 135% zoomed right in.

## Legend (2026-12-04, from the first design partner's feedback)

A hairline box over the map's top-left corner (the dashed-line pill sits under it), titled **Lifetime giving**, 44px title row that folds and unfolds it. Folded to its title (with the four swatches) at every width until pressed (owner's feedback, 2026-12-04: open, it crowded the map).

- Four rows: a swatch at the band's real dot size and colour, the range, and how many people on the map are in it ("Under $500 · 2,285", "$500 to $4,999", "$5,000 to $19,999", "$20,000 and up"). The counts add up to the people the map shows: everyone placed, or the people Show me keeps. Screen readers get one sentence with every count instead of the rows.
- **Change bands** (text button) opens a small window: "Second band starts at", "Third band starts at", "Top band starts at", each a dollar field. A change applies as it is typed, once all three are whole amounts from $1, each more than the one before; otherwise the field being typed in says why ("Must be less than $5,000.") and nothing changes. **Reset** goes back to $500 / $5,000 / $20,000 (v1's bands); **Done** closes.
- Saved per user in this browser, like v1's bands. Lifetime giving is the donor's cached `total_lifetime_value`, as v1's map uses.
- Colours: a cool family (gray, sky, blue, violet) whose steps are far apart and also move one way in lightness, so the bands read apart with any kind of colour vision (owner's choice, 2026-12-14, after a customer could not tell the earlier four shades of indigo apart; a first set of stone, teal, indigo and plum was tried and turned down). Never marigold or orange (kept for Ready) and never red (reads as a warning). Light: `#858C99`, `#128FC2`, `#3457D5`, `#3B1A80`, white outline. Dark: `#6F7786`, `#1496B8`, `#93A2FF`, `#F0E4FF`, `#14132E` outline. Dot radius 3.5 / 5 / 6.5 / 8.5px, so the bands are told apart by size as well as colour. Literals in `lib/donor-map/bands.ts` because Mapbox paint cannot take `var()`.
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

## Show me (2026-12-04, owner's request)

Two questions the trip does not answer: "Where is this person?" and "Show me everyone who…". In order:

1. **Name or town** — a text box with a visible label. Every word typed must be in the name or the town (case and accents ignored, as the donors list's matching); the list narrows as it is typed.
2. **Filters** — a secondary pill button ("Filters", "Filters · 2" in the indigo-soft chip style when two are in use) that folds the filters away, so a name typed shows its answer right under the box. Starts folded unless a filter is in use. Inside, each with a visible label, every control 44px (the touch rule wins over MASTER's 28–30px chip height on this page):
   - **Where they stand** — New · No gifts yet · Giving · Slipping away · Gone quiet: toggle chips (`aria-pressed`), the donors list's own rule and words. Hidden if that read failed.
   - **Lifetime giving** — four toggle chips, one per band, each with its swatch and the legend's label; they follow the bands the user set.
   - **Looks after them** — a select: Anyone · You · each team member by name · No one. Hidden if the team could not be read.
   - **Meter** — one "Ready to ask" chip (a full meter). Only with `touchpoint_meter`.
   - Choices in one filter add together; every filter in use must match; a filter with nothing chosen means anyone.
3. **The count line** (`aria-live="polite"`): "2,950 people on the map", or once something narrows it "128 of 2,950 people on the map". Under it **Zoom to fit** (fits the map to the people kept; only when something narrows it and someone matches) and **Clear** (only when something is set), both text buttons. With a trip on screen, a quiet line: "The trip's numbered stops stay on the map whatever is chosen here."
4. **The list** — the map's text alternative for the people kept, by name: each row's name is a button that selects the person, moves the map to them (zooming in to town level when the map is further out than that) and opens their card; pressing it again clears the selection. Under the name: town · where they stand, then "$4,200 in all" · the meter. The selected row is `--indigo-soft`. 50 rows, then "Show 50 more".
5. **Nobody matches**: "No one on the map matches." / "Try fewer filters."

The count line, the legend's counts and the dots on the map come from the one list Show me keeps, so they always agree. Show me and a trip are separate (owner's decision, 2026-12-04): Show me changes only the dots, the Ready pins, the legend counts and its own list; a trip's numbered stops always show, and the trip keeps its own rule. A selected person who is filtered out is no longer selected, unless they are a stop. No filled indigo button in this tab.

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
- **The stop list and Show me's list are the map's text alternative.** The stop list carries everything the numbered pins do, and every stop is a button; Show me lists everyone the map shows, each a button. If the map cannot start (no WebGL, no key, it crashes) the map box says "The map can't be shown here. You can still plan a trip and open it in Google Maps." and the rest of the page works. People in a counted circle or on a hollow pin cannot be reached with the keyboard on the map; they are in the List.
- Selecting from a pin or from the stop list selects the same person; selecting again or pressing Close clears it.
- Where, Within and Giving at least are remembered for the browser tab (never a name or an id). A fresh visit opens on everyone with those fields filled in but no trip planned (owner's feedback, 2026-12-04: it should not open on the last town). Only the way Back from a profile opened with Open profile while a trip was on screen or Show me was open (a plain click, within half an hour) plans the same trip again and reopens the same tab with Show me's words and filters. A fresh visit opens on Plan a trip with Show me empty.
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

Not carried over from the v1 map and planner (owner's decision, 2026-12-03; on 2026-12-04 the giving colour bands and their legend came back, and the find-a-donor box and the status, assigned-to and lifetime-giving filters came back in v2 form as Show me, above): drawing a shape to pick people for a report; the AI Briefing button on a pin (the briefing is on the profile); Export CSV, Save as Report and Pin to recent; the 5 to 100 mile slider and the typed minimum by lifetime giving.

## What leaves Vantage

The place typed, and up to eleven map positions per trip, go to Mapbox (already the map and address provider). When a place is looked up, the middle point of all the organisation's placed donors goes with it, so that "Springfield" means the nearby one. No names. Map positions go to Google only when the person opens or pastes the Google Maps link.

## Where this departs from the ui-ux-pro-max recommendation

- The skill asks for every function to be reachable by keyboard. A map layer of thousands of people cannot be a tab stop each (v1's is, and it is unusable that way), so trip stops and ready people are real buttons and everyone else is reached through the List.
- The skill prefers deep links for every state. The trip is remembered for the tab rather than kept in the address, because every dashboard view shares that address and its parameters leak between views (the donors list's reasoning).
- The skill suggests cards for phones. The stop list stays an ordered list at every width, because the order is the content.
