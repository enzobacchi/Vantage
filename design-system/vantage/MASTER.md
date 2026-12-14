# Design System Master File — Vantage (Experience v2)

> **LOGIC:** When building a specific page, first check `design-system/vantage/pages/[page-name].md`.
> If that file exists, its rules **override** this Master file.
> If not, strictly follow the rules below.

> **STATUS: direction approved 2026-11-30; partly built.** What exists sits behind the `experience_v2` organisation switch (off by default; see `CLAUDE.md` → Experience v2). Screens not listed here still have their v1 layouts inside the frame. The shipped default is the v1 look in `CLAUDE.md` → UI Conventions. Apply this file only to work behind the switch (see `PROJECT_CONTEXT.md` → Roadmap). Do not restyle v1 screens with these tokens.
>
> Built (one line per screen; a slice adds its own line):
> - the frame: tokens, fonts, menu, capture bar
> - Home (`pages/home.md`)
> - donor profile (`pages/donor-profile.md`)
> - donors list (`pages/donors.md`)
> - lists on Donors: the Lists button, the list bar, Columns (`pages/donor-lists.md`)
> - Major gifts (`pages/major-gifts.md`)
> - Giving, All gifts and Trends (`pages/giving.md`)
> - donors map and Plan a trip (`pages/donor-map.md`)
> - Campaigns (`pages/campaigns.md`)
> - Reports (`pages/reports-v2.md`)
> - Connections (`pages/connections.md`)
> - Capture, sentence capture and voice (`pages/capture.md`)
> - Tasks (`pages/tasks.md`)
> - signed-out pages and Vantage's own emails (`pages/signed-out.md`): for everyone, not behind the switch
> - frame extras: top-bar Ask Scout and Feedback, the icon, points per touchpoint (`pages/frame-extras.md`)

**Project:** Vantage
**Scaffolded with:** the `ui-ux-pro-max` skill (`--design-system --persist`), then rewritten by hand to the approved brand. Every later design decision goes through that skill as well.
**Reference designs:** https://claude.ai/artifact/EhvnX588Kd83rZKtm3RM5r (page "Round 2 — blank page": brand board, Home and the other screens). The canvas wins over this file where they differ in a visual detail; this file wins on rules.
**Product intent:** `PRODUCT.md`.

---

## The idea

"See who needs you." Vantage is a colleague with a perfect memory, not a database. The screen leads with people and what they need; numbers sit underneath. The mark is a person at a lookout: two raised arms (a V) and a dot of first light above. The dot is Scout.

## Global Rules

### Color Palette

Tokens are semantic. Components never use raw hex.

| Role | Light | Dark | Use |
|------|-------|------|-----|
| `--bg` | `#FFFFFF` | `#0E0E1A` | Page and card background |
| `--surface` | `#F7F7FB` | `#161627` | Sidebar, quiet panels |
| `--surface-2` | `#EEEEF8` | `#1F1F36` | Hover, meter track |
| `--border` | `#E2E2EE` | `#2B2B47` | Hairlines |
| `--border-strong` | `#C9C9DC` | `#3D3D60` | Control outlines (decorative; never the only signal) |
| `--ink` | `#14132E` | `#F0F0FA` | Text |
| `--ink-2` | `#55546E` | `#B4B4CC` | Secondary text |
| `--ink-3` | `#6F6E87` | `#9090AD` | Placeholders, chart comparison lines |
| `--indigo` | `#312E81` | `#A5A3F7` | Primary action, current location, data |
| `--on-indigo` | `#FFFFFF` | `#14132E` | Text on indigo |
| `--indigo-soft` | `#EEEEFA` | `#24234A` | Selected state, avatars |
| `--indigo-text` | `#312E81` | `#B7B5FA` | Links, text buttons |
| `--marigold` | `#F5A20B` | `#F5A20B` | Scout's dot; a full meter |
| `--marigold-soft` | `#FFF3D6` | `#3A2A08` | "Ready to ask" surfaces |
| `--marigold-ink` | `#8A4B00` | `#F9C053` | Text on or beside marigold |
| `--green` | `#156F45` | `#5BC98D` | Arrived, done, connected |
| `--green-soft` | `#E4F3EA` | `#12301F` | Confirmation surfaces |
| `--red` | `#B42318` | `#F0867B` | Errors and deleting only |

**Color rules**

- Indigo means "act here" or "you are here". One filled indigo button per screen.
- Marigold means Scout is pointing at something: Scout's dot, and "ready to ask". It is not a warning colour and is never used for decoration.
- Green means a thing arrived or is finished. Red is only for errors and destructive actions.
- Colour is never the only signal: a full meter also says "Ready"; a connection also says "On".
- Text contrast is at least 4.5:1 in both themes. `--ink-3` is the lightest text allowed on `--bg`.
- No gradients. The v1 green-to-cyan gradient does not appear in v2.

### Typography

- **Interface:** Plus Jakarta Sans (400, 500, 600, 700) for everything a person reads or presses.
- **Scout's voice:** Lora (400, 500, italic). Used **only** for words Scout wrote, always with the marigold dot beside the first line. Anything a person typed stays in the sans. This is how AI is marked in v2: by typeface and dot, not by a colour or badge.
- Load both with `next/font` (self-hosted; no CDN, so the CSP in `frontend/proxy.ts` does not change).

| Style | Size / line | Weight | Use |
|-------|-------------|--------|-----|
| Page title | 36 / 44 | 700, tracking -0.03em | One per page |
| Scout headline | 40 / 50 (Lora) | 400 | Home greeting only |
| Scout summary | 22–26 / 34–38 (Lora) | 400 | One per page, top |
| Scout line | 17–18 / 27–28 (Lora) | 400 | Reason beside a person or gift |
| Section title | 20 / 28 | 700 | |
| Card title | 18 / 26 | 700 | |
| Body | 16 / 24 | 400 | Default. Never below 14 |
| Small | 14 / 20 | 400–600 | Labels, dates, who logged it |
| Figure | 32–36 / 40–44 | 700, `tabular-nums` | One key number per card |

Sentence case everywhere, including buttons and titles. Money and counts use `font-variant-numeric: tabular-nums`. Prose lines stay under about 62 characters.

### Spacing, shape, depth

| Token | Value | Usage |
|-------|-------|-------|
| `--space-xs` | 4px | Tight gaps |
| `--space-sm` | 8px | Icon gaps, chip gaps |
| `--space-md` | 16px | Standard padding |
| `--space-lg` | 24px | Card padding, card gaps |
| `--space-xl` | 40px | Page padding, column gaps |

- Radius: 12px controls, 16px capture bar, 20px cards, full for chips, avatars and meters.
- Depth: hairline borders, **no shadows** on resting surfaces. Dialogs and menus may use one soft shadow.
- Controls are 44px tall (48px for the single primary action on a review screen). Touch targets are at least 44px with 8px between them.
- Page content max width about 1208px; sidebar 232px.

---

## Component Specs

### Buttons

- **Primary:** `background: var(--indigo); color: var(--on-indigo); height: 44px; padding: 0 20px; border-radius: 12px; font-weight: 600`. Hover: opacity 0.9. One per screen.
- **Secondary:** `border: 1.5px solid var(--border-strong); background: var(--bg)`, same size. Hover: `var(--surface-2)`.
- **Text:** no border, `color: var(--indigo-text)`, same height.
- Destructive actions use `--red` and always ask for confirmation in the page.

### Capture bar

The one input that is on every screen, in the top bar: marigold dot, placeholder "Tell Scout what happened, or ask anything", a ⌘K hint and a microphone button. It is search, command menu, Scout chat and touchpoint logging in one place. Height 52px, radius 16px, `1.5px` outline that turns indigo on focus. It writes touchpoints only through `logTouchpoint()` and never saves without showing what it understood first.

### Scout line

```
● Vanessa is one coffee from ready.
```

A 10–14px marigold dot, then Lora text. One summary per page at most, plus short lines beside the people or gifts they explain. Scout never states a number that is not in the data.

### Meter

A 10px pill track (`--surface-2`) with an indigo fill and the text "n of cap" beside it. When full, the fill is marigold and the text reads "n of cap · Ready". The profile version may show each touchpoint as a segment.

### Chips

28–30px tall, full radius, 14px semibold. "Ready to ask" is `--marigold-soft` with `--marigold-ink` text and a dot. "Arrived" is `--green-soft` with a check. Neutral states are outlined. A tag Scout chose carries a small marigold dot.

### Cards and lists

Prefer ruled lists to grids of cards. A card is a `1px` hairline box with 20px radius and 24–28px padding, or a `--surface` panel with no border. Never nest cards.

### Confirmation

After an action, show a short green line in place ("Saved. …") with **Undo**. Use Sonner toasts for actions whose result is elsewhere on the screen. Never `alert()`.

### Navigation

Sidebar, in this order: Home · Donors, Major gifts · Giving, Campaigns, Grants · Mailings, Reports · (bottom) Connections, Settings. Items are 44px with icon and label; the current item is `--indigo-soft` with `--indigo-text` and weight 600. Phone: a bottom bar of five labelled items (Home, Donors, Capture, Giving, More). Built for under 768px, where it replaces the sidebar and the top bar; More is a sheet with every other screen, then Connections and Settings, then the account. See `pages/phone.md`.

### Charts

- This year: indigo, 3px solid. Last year: `--ink-3`, 1.5px solid. Two years ago: `--ink-3`, 1.5px dashed.
- Always a legend and direct labels for the key values; series are told apart by line style or weight, never hue alone.
- Every chart has a text summary for screen readers that states the numbers.

### Icons

Lucide only, 18px, stroke 1.75, `currentColor`. No emoji. The sparkle icon is not used; Scout is the dot.

---

## Voice

Plain, warm, short. Say what happened and what to do, in the user's words.

| Say | Not |
|-----|-----|
| Arrived overnight | Sync completed: 12 records imported |
| Ready to ask | Engagement score: 87 |
| Tell Scout what happened | Log interaction |
| Needs a look | Exception queue |
| Slipping away, gone quiet | Lapsed, lost (keep these only in reports and filters where the computed lifecycle is meant) |

Scout drafts and suggests; a person approves. Every drafted email, tag and touchpoint shows what will be saved or sent before it happens.

## Motion

150–200ms, ease-out, colour and opacity only. A meter may animate its fill once when it changes. Honour `prefers-reduced-motion`.

One named exception (owner's decision, 2026-12-09): Scout's dot, where Scout is live, splits into three and circles while Scout thinks (`pages/scout.md` → The dot). Nothing else may move this way.

---

## Where this departs from the ui-ux-pro-max recommendation

The skill was run under several descriptions of Vantage. It consistently recommended a flat, minimal, high-contrast style with 16px text and no heavy effects, which is followed. Two deliberate departures:

- **Colour.** It proposed professional blue with green, purple with gold, or navy with blue. v2 uses deep indigo (between its blue and purple answers) and marigold (between its gold and orange), so Vantage does not look like every other blue donor tool while keeping the same trust.
- **Type.** It proposed Plus Jakarta Sans for a product interface and Lora with a sans body for a nonprofit. v2 uses both, but gives Lora one job: Scout's voice.

## Anti-Patterns (Do NOT Use)

- ❌ Gradients, glass effects, drop shadows on resting cards
- ❌ A dashboard of identical metric cards as the first thing on a page
- ❌ Marigold as decoration or as a warning colour
- ❌ Lora for anything a person wrote, or for page titles
- ❌ More than one filled indigo button on a screen
- ❌ Emojis as icons; the sparkle icon for AI
- ❌ Text below 14px, or grey text lighter than `--ink-3`
- ❌ Saving or sending anything Scout produced without showing it first

## Pre-Delivery Checklist

Before delivering any v2 UI code, verify:

- [ ] Only the tokens above; no raw hex in components
- [ ] Light and dark both checked; text contrast at least 4.5:1 in each
- [ ] One primary button; all controls at least 44px tall
- [ ] Scout's words are in Lora with the dot; nothing else is
- [ ] Every state has words as well as colour (Ready, Arrived, On)
- [ ] Hover and focus states visible; `cursor: pointer` on everything clickable
- [ ] `prefers-reduced-motion` respected
- [ ] Works at 375px, 768px, 1024px and 1440px; wide tables scroll inside their own box
- [ ] Empty, loading (skeleton) and error states exist and say what to do next
- [ ] The switch `experience_v2` off leaves v1 untouched
