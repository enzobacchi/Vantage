# Vantage that shapes itself: lists and layout by asking

Programme design. Direction chosen by Enzo on 2026-12-11 ("Ask Scout"). Approved by Enzo as
written on 2026-12-11, including the proposals under "Open questions for Enzo", which are now
decisions. Nothing here is built. Each slice below gets its own page spec in
`design-system/vantage/pages/` (through the `ui-ux-pro-max` skill) and its own build plan.
Checked against the code by a second reviewer on 2026-12-11; what that changed is marked
"(review)".

## Why

The complaint people make most about donor software is that it does not have the list, view or
report they need, and the second is clutter from things they never use. Enzo wants Vantage to be
the product that answers "can it show me…?" with yes, without becoming a builder that needs an
administrator, and without generating code. In his words: not a vibe-coder, but software that
listens to its users.

Research on 2026-12-11 (summary in "What we found" at the end) changed two things about the first
idea. "The first modular donor CRM" is not a claim that holds: Sumac, Neon, Beacon, Bloomerang
and Little Green Light all offer modules or customising. And the gap that is open is not more
settings, it is getting the list you asked for by asking.

## Goals

- A person can ask for a list of people in plain words and get it on the Donors screen: the right
  people, the columns they care about, saved under a name, one click away next time.
- Their own custom fields (church, board member, preferred contact) can be columns and conditions.
- Everything Scout can make, a person can also make and change by hand in a few clicks.
- When Scout cannot make what was asked, the ask reaches Enzo in one click, so the set of parts
  grows from what customers actually want.
- Later slices: the same for gifts; Home made of cards a person can pin; a menu that shows only
  the parts of Vantage the organisation uses.
- An organisation that never asks for anything sees exactly today's Vantage.

## Non-goals

- Custom record types ("add a Volunteers table").
- Free-form page layout, drag-anything dashboards, themes.
- A rules or automation builder.
- Custom fields on gifts, grouped reports and charts. Only if customers ask through the request
  capture below.
- The phone app. It keeps today's screens and today's Scout tools.

## Anti-goals

- A Settings area that grows a page per option. `PRODUCT.md` names "configuration sprawl, features
  that need an administrator" as what Vantage must not be. Customising happens where the work is
  (on the list, in Scout), never in a control panel.
- Scout writing or changing donor data while building a list. A list only reads.
- Anything made that is not from the fixed set of parts: no generated code, queries or layouts.
- Two organisations' Vantages drifting so far apart that Enzo cannot support them. Caps on every
  layer keep each one recognisable.
- A donor's name, a tag, a teammate, a custom-field label or a custom-field option reaching an AI
  model unhidden. (Values a person types freely are a separate decision: open question 2.)
- A list ever getting wider than it says. A condition that can no longer be checked stops the
  list; it is never quietly dropped.

## Approaches considered

- **A. Ask Scout (chosen).** Describe it; Scout assembles it from vetted parts; preview; save.
  Small manual controls beside it. Most distinctive, and Vantage already has much of the engine.
- **B. Manual controls only.** Column pickers, saved views, arrange Home, module switches in
  Settings. Predictable, but it is what Bloomerang and Little Green Light already offer, and it
  pulls toward settings pages.
- **C. Presets by organisation type.** Vantage arrives arranged for a ministry, a school, an
  outreach. Cheapest and least clutter, but nobody can make their own list. Kept as a small part
  of slice 5 (a starting layout), not as the answer.

## What already exists (checked against `main` on 2026-12-11)

- **Reports v2 is already "ask, get a list of people, save, share."** `askReportV2`
  (`frontend/app/actions/reports-v2.ts`, pipeline in `lib/reports-v2/ask.ts`) turns a typed
  question into checked conditions, with donor names, tags and teammates swapped for placeholders
  first. `lib/reports-v2/criteria.ts` holds the condition kinds. A report is stored in
  `saved_reports.filter_criteria`: the conditions under the key `v2`, beside the older engine's
  rows (`filters`) and export columns (`selectedColumns`). A new report is private to its maker
  until shared (`lib/reports-v2/access.ts`); only the maker can change it.
- **The Donors list** loads a light index of everyone once and filters in the browser
  (`lib/donors-list/`). It already narrows to a set of ids fetched from the server for a tag
  (`getTagMembersV2`). Its columns are hand-written in `components/v2/donors/donors-table.tsx`;
  `getDonorsPageV2` fetches "given this year" for the 50 rows on screen.
- **Custom donor fields**: definitions in `custom_field_definitions` (text, number, date, select;
  20 per organisation), values stored as text in `donors.custom_fields`. Shown on the profile and
  in the Donors CSV; not usable as a column or a condition. The report engine
  (`lib/reports/filter-schema.ts`) has a fixed list of fields and cannot filter on them.
- **Scout's chat** (`lib/chat/tools.ts`) has `create_custom_report`, which saves a report at once
  with the older engine rows and no preview. The phone app depends on its exact answer shape
  (`Mobile/components/chat/results/`). It is a different path from `askReportV2`.
- **Feedback** is stored in `user_feedback` and emailed to Enzo with sender, organisation and
  page (`app/api/feedback/route.ts`); the kinds are fixed in the database to bug, feature request
  and general.
- **The menu** is data (`V2_MENU` in `lib/app-shell.ts`); the phone's More sheet reads it too.
- **Home** loads each section on its own (`getHomeV2`, `app/actions/home.ts`).
- `saved_lists` is a table nothing reads or writes. This design does not use it.

## The design

### One idea: a catalogue of parts

A new module, `frontend/lib/catalogue/`, is the single list of things a list can be made from.
Each entry says, once: its id and label, what kind of value it is (text, money, date, count,
tags, person), how its value is loaded for a set of donors, how it is shown as a column, and which
condition kinds filter on it. An organisation's custom donor fields join the catalogue at run
time from `custom_field_definitions`. Scout, the manual controls, the table and the CSV export
all read the catalogue; nothing can be shown or filtered that is not in it. Adding a part is a
code change by Enzo, which is the guardrail.

### One object: a list is a saved report that remembers its columns

A saved list is not a new thing. It is a v2 saved report that also remembers which columns to
show. (review) The columns cannot go inside `v2`, whose checker drops anything it does not know;
they go in `filter_criteria` under a new key of their own (not `selectedColumns`, which v1 and
the phone read as export columns), and every writer and reader of a report is taught to carry
it: `buildFilterCriteria`, the two save actions, and the stored-columns read in
`lib/reports-v2/service.ts`. No schema change. Sharing, folders and who may change it work as
they do for reports today, so a shared list changes for everyone when its maker changes it; a
teammate who wants their own version uses "Save a copy".

Reports stays the library. Donors gets a "Lists" picker showing every saved list the person can
see, newest first, with the last one used remembered in the browser like the rest of the list's
state. (review) There is no separate "pinned" set, so nothing new is stored per person.

Caps, fixed in code: 8 columns beside the person's name; the engine's existing limits on
conditions.

### Slice 1a: lists on Donors, by hand

- Choosing a list asks the server for the ids of the people in it and narrows the loaded list to
  them, as the tag filter does. (review) This is a new, light action that returns ids and the
  "may be incomplete" flag only; it does not reuse `runReportV2`, which reloads the whole
  organisation and builds full rows. The flag is worked out so that an organisation over the
  engine's 5,000-person stop is always told when a list may be cut short.
- A list replaces the suggestions and the tag filter while it is chosen (one way of narrowing at
  a time); search, sort and owner still work inside it. The header count is the list's.
- The table's columns become catalogue-driven: Person stays fixed, the rest are the list's, or
  today's five when no list is chosen, so the default screen does not change. Each part beyond
  the loaded index (tags, lifetime total, first gift, email, phone) gets a loader for the 50
  rows on screen, each filtered by the session's organisation.
- "Columns": tick parts. "Save as a list": name it. Rename, change, delete, Save a copy.
- Sorting stays on what the list can sort today. A list does not store a sort in this slice.
- Export uses the Donors CSV (already formula-safe), extended to the chosen columns.

### Slice 1b: custom fields as columns and conditions

- Custom donor fields become catalogue parts: a column each, and a new condition kind (text is or
  contains, number and date comparisons, select is one of).
- (review) The condition is checked outside the old engine, where owner and "monthly missed" are
  checked today, because the engine cannot express it and silently ignores a field it does not
  know. Numbers and dates are compared as numbers and dates, not as text.
- A condition's field must be one of this organisation's definitions, checked on the server on
  every run. If the field has since been deleted or changed type, the list says "This list needs
  attention" and shows nobody until it is fixed. It never runs without the condition.
- Group email: Mailings re-runs a saved report from the older engine rows only. A list with any
  condition those rows cannot carry is not offered as a group there (see "Found on the way").

### Slice 2: lists by asking, and "tell Enzo"

- (review) Asking goes through the report question pipeline (`askReportV2`), not through Scout's
  chat model, because only that pipeline hides tags and teammates and sends nothing from the
  database. It is reached from "Ask for a list" on Donors and from the Scout panel, which shows
  the answer as a new kind of message that is stored with the conversation.
- The pipeline is extended to choose columns from the catalogue and to use custom fields. Field
  labels and select options are swapped for placeholders, as tags are. The model is told each
  placeholder's kind (text, number, date, choice), which makes its instructions differ per
  organisation; nothing else about the organisation is sent.
- The answer is a preview: the conditions in words, the columns, how many people, the first few
  rows. Buttons: Open it, Save as a list, Change it. **Scout never saves; the person's click
  does**, through slice 1's save. An answer the checks reject is "unclear", never a query.
- `create_custom_report` stays exactly as it is, for the phone app and v1. In the v2 panel on the
  web, list requests are steered to the new path. So the phone keeps its older, save-at-once way
  until the phone app is next worked on; this is the one place two ways remain.
- When Scout cannot make it: it says so plainly, shows the closest thing it can make, and offers
  "Tell Enzo you need this". The person sees exactly what will be sent (their own words, which
  may name donors) and presses send. It is stored and emailed through the existing feedback path
  as a feature request whose text starts "[List request]", capped in length, so no database
  change is needed.
- The question-box test (`scripts/test-report-questions.ts`) gains custom-field and column cases.

### Slice 3: the same for Giving

Gift fields join the catalogue (date, amount, fund, campaign, category, method, thanked,
QuickBooks state). Giving filters on the server already (`lib/giving/query.ts`), so a gift list
stores that query plus columns. Needs its own design for where gift lists are kept, since
`saved_reports` holds lists of people.

### Slice 4: Home as cards

Home's sections become an ordered list of cards from a fixed set (today's sections, plus "a
saved list" and "a number from a saved list"). A person can pin a list to Home from the list
itself or by asking Scout, reorder, and unpin. Needs you stays first and cannot be removed. This
reverses the note in `design-system/vantage/pages/home.md` that the customise menu was not
carried over, so that page spec is rewritten as part of the slice. Where the order is stored is
decided then; it needs a small schema change.

### Slice 5: only the parts you use

Owners and admins choose which of Major gifts, Campaigns, Mailings, Grants and Tasks show in the
menu, on one short screen and at sign-up through a starting layout by kind of organisation.
Hiding removes the menu item only: nothing is deleted, the page still opens from a link, and
switching it back restores everything. This is a lasting preference, so it does not go in
`org_features`, which is for rollouts that end in the switch being deleted; storage is decided
in the slice (schema change, Enzo's sign-off).

## Guardrails

1. Catalogue only: a list is checked against the catalogue, the criteria schema and the
   organisation's own field definitions when it is made, saved and opened.
2. A part that no longer exists stops the list ("needs attention"); a missing column is left out
   and said so. A condition is never dropped.
3. Preview before save; the person saves; rename, change, copy and delete are always there.
4. A list only reads. No tool or action in this programme writes donor or gift data.
5. Every read is filtered by the session's organisation, and a list id from the address is only
   looked up together with it (multi-tenant scoping is a protected area in `PROJECT_CONTEXT.md`).
6. The AI boundary: the model gets the typed question with names, tags, teammates, field labels
   and options as placeholders, today's date, and a description of the parts. Nothing is read
   from the database for it. If the name list cannot be loaded, nothing is sent. This is a
   protected area and a public promise; slice 2 needs Enzo's sign-off before it is built.
7. Caps on every layer, in code.
8. The count stated equals the rows shown; when a list may be cut short it says so and states no
   count.
9. v2 only, behind `experience_v2`. v1 and the phone app are untouched.

## Found on the way (not part of this programme)

Group email can already reach more people than a saved report shows. Mailings runs only the older
engine rows of a report (`lib/mailings/service.ts`), and three v2 conditions are not in those
rows: "looked after by", "stopped monthly giving" and a total given within dates
(`compile` in `lib/reports-v2/criteria.ts`). A report such as "people Sarah looks after who gave
last year" used as a group would be sent to everyone who gave last year. Read from the code on
2026-12-11, not reproduced in a browser. Needs its own fix before SALT relies on saved reports
as groups.

## Positioning

Do not say "first modular donor CRM". Lines to test with SALT and AMI once slice 2 exists: "The
donor CRM that shapes itself to how you work." "Ask for the list you need. It's there."

## Size

Larger than a first reading suggests. Slice 1a touches the Donors list's state, table and
export; 1b adds a condition kind end to end (schema, run, sentences, the conditions editor,
ownership checks, Mailings' refusal); slice 2 adds a message kind to the Scout panel and changes
the question pipeline's placeholders and instructions. Each is its own plan, tests first, with a
browser test on a temporary organisation like the other v2 suites.

## Left to the builder (per slice plan)

- The catalogue's exact shape and each part's loader.
- The name of the new key in `filter_criteria`.
- Whether the saved CSV copy a report keeps today (which the phone shows) is kept for lists.
- How "Lists" is laid out on Donors and on a phone (page spec, `ui-ux-pro-max`).
- Whether the suggestions' counts show while a list is chosen.

## Open questions for Enzo (proposals accepted 2026-12-11)

1. **What do we call them?** "Reports" in the library and whatever shows on Donors are one thing.
   Proposal: "lists" wherever a person sees them on Donors ("Lists", "Save as a list"), and the
   Reports page keeps its name.
2. **May freely typed values reach the model?** In "church is Riverside Chapel", the label and a
   choice from a fixed set can be hidden, but a typed text, number or date cannot; it would go to
   the model as typed, the way a town name does today. Proposal: asking works for choice fields
   only; text, number and date fields can be used by hand in slice 1b but not by asking, until
   you decide otherwise. This touches the privacy promise.
3. **Lists as group-email audiences.** Proposal: a list with a custom-field condition is not
   offered in Mailings until Mailings can run it exactly (after the fix above).
4. **Asks count against the Scout allowance?** Today a typed report question counts as one chat
   message. Proposal: the same.
5. **Parts by price plan?** Proposal: no. Everything here is in every plan; plans keep limiting
   amounts (donors, Scout messages).
6. **Where in the queue?** A new programme beside "Scout and parity". Proposal: slice 1a after
   Settings 3b merges and AMI has moved; nothing here touches what AMI or SALT use today.

## What we found (2026-12-11)

- Competitors: Sumac sold as modular; Neon has add-on modules and custom record types; Beacon
  "fully customisable"; Bloomerang and Little Green Light let users arrange home tiles;
  Givebutter turns a typed sentence into its existing filters.
- Reviews (from search snippets, not checked word for word; Reddit could not be reached):
  reports and lists called rigid, confusing or clunky across Bloomerang, DonorPerfect, Neon,
  Virtuous and Little Green Light; Salesforce and CiviCRM called too complex without a dedicated
  person.
- Most people never change defaults (old studies, consistent); Intercom and Airtable both pulled
  back from free-form building toward opinionated defaults.
- Products that let AI customise safely share one pattern: a fixed catalogue, preview, drafts,
  approval for anything that writes, undo. Airtable and Retool users have reported AI edits that
  touched the wrong things, which is why Scout here proposes and never saves.
