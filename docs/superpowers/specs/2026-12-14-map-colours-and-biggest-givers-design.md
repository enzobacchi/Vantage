# Clearer map colours and "Biggest givers" on Donors

2026-12-14. Short design, approved by Enzo in conversation.

## Why

AMI moved to the new Vantage on 2026-12-14. Dan Hansen (AMI) said two things he relied on in the old one were missing:

1. On the map he could tell the giving bands apart by colour. The new map drew the same four bands as four shades of indigo.
2. On the Donors page he could "filter top donors". The old page had no such filter; it had a Sort by menu with "Highest lifetime". The new page sorted only by Person and Last gift.

Which of the old "top donors" tools Dan meant is not confirmed. The Donors page sort is the working assumption.

## Goals

- The four giving bands on the map read apart at a glance, in light and dark, with any kind of colour vision.
- Top givers are one press away on Donors.
- No new toolbar controls. The page stays calm.

Not goals: a Top 5 card on Home, a top-N cut-off, a sort saved with a list, any change to v1 or the phone app's API.

Would be a failure even if it works: orange or red dots (orange sits beside the marigold "Ready" ring, red reads as a warning), or a settings switch nobody finds.

## Map colours

Approaches considered:

- **A cool family with wide steps (chosen).** Gray, sky, blue, violet. Clearly different, the calmest of the sets shown and the closest to Vantage, nothing clashes with "Ready". Enzo picked it on 2026-12-14 after seeing a first set (stone, teal, indigo, plum) on the map and not liking it.
- Green to purple, a standard map scale. Its lightest green is faint on the light map and it has no gray for small givers.
- The old colours back exactly (gray, blue, orange, red). Familiar to Dan, but clashes as above.
- Keep indigo and add a "Bolder colours" switch in the legend. A setting to find, and two palettes to keep right in two themes.

As built: `BAND_COLOURS` in `frontend/lib/donor-map/bands.ts`.

| Band | Light map | Dark map |
|---|---|---|
| Under $500 | `#858C99` | `#6F7786` |
| $500 to $4,999 | `#128FC2` | `#1496B8` |
| $5,000 to $19,999 | `#3457D5` | `#93A2FF` |
| $20,000 and up | `#3B1A80` | `#F0E4FF` |

The values were picked by measurement, not by eye. Each step also moves one way in lightness (deeper on light, brighter on dark). With simulated protanopia, deuteranopia and tritanopia the closest two bands are still about 20 apart on the light map and about 17 on the dark one (CIE76 colour difference), and about 28 with full colour vision; the indigo ramp's closest pair was about 12 even with full colour vision. The first set measured a little wider (about 25 and 20). Every dot is at least 3:1 against the base map (measured against my reading of the Mapbox light and dark land colours, not sampled from a live tile). Unit tests hold the lightness order and that every pair of bands is more than 25 apart with full colour vision.

Unchanged: dot sizes, outline, band amounts, the legend (still folded until pressed), the marigold "Ready" ring, indigo for the selected person and trip stops.

## Top donors

Approaches considered:

- **Clickable money headings plus one "Biggest givers" suggestion (chosen).** The suggestion is the one-press answer Dan can find; the headings are the depth.
- Clickable headings only. Cleanest, but Lifetime giving is not in the usual table, so you would have to add the column before you could sort by it.
- The above plus the Top 5 card back on Home. A separate, larger piece; only if Dan says the card is what he misses.

As built:

- Lifetime giving and Given this year headings sort, biggest first on the first press, like Last gift. No amount on record sorts last.
- "Biggest givers" sits after "Everyone" in the suggestions. It keeps people who have given, orders them by lifetime giving, and shows the Lifetime giving column first while it is pressed. With a list chosen, the list's own columns are never changed.
- Lifetime giving sorts on the stored total the column and the map already show, now carried in the list's index. Given this year needs everyone's total, so it is read once, the first time that heading is pressed, and added up exactly as the cells are.
- A sort whose column is not on screen falls back to A to Z, as lists already did for Last gift.

No schema change, no migration, no AI call.

## Left to check

- Dan's real meaning of "filter top donors" (ask him after he has tried it).
- The colours on AMI's own map, where there are far more dots than in the sample organisation.
