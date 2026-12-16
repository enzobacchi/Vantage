# Your own fields on lists (slice 1b) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** An organisation's own custom fields work on v2 lists the way built-in data does: as
columns on Donors lists, and as conditions in the one conditions window, which Reports, Donors
and Mailings all use.

**Architecture:** A new condition kind, `field`, joins the v2 criteria. It produces no row for the
old engine. Like "Looked after by", it is checked after the engine's cut, in `passesLate`. All of
the field logic (reading answers, matching, words, the needs-attention check) lives in one pure
module, `lib/reports-v2/fields.ts`. A field column's id is `field:<definition id>`. The catalogue
functions take the organisation's fields as an argument, and a field's answers are fetched with
the 50 rows on screen, like Lifetime giving. There is no schema change.

**Tech Stack:** Next.js 16 server actions, React 19, Supabase (admin client, scoped by hand), zod,
Vitest (node), Playwright on the local stack, `@radix-ui/react-dropdown-menu` / `-dialog`.

**Spec:** `design-system/vantage/pages/donor-lists-fields.md`. Every word on screen comes from
it, plus the few words this plan adds, which are listed under Global Constraints. Background:
`design-system/vantage/pages/donor-lists.md`, `pages/reports-v2.md`, and slice 1b of
`docs/superpowers/specs/2026-12-11-modular-vantage-design.md`.

## Global Constraints

- **v2 only.** Every action takes the organisation from `getSessionContext()` and answers
  `disabled` unless `features.experience_v2` is on. v1 and `Mobile/` are untouched.
- **Org scoping.** Every query carries `.eq("org_id", orgId)` (donors, custom_field_definitions)
  or `.eq("organization_id", orgId)` (saved_reports). A field id from the browser is a zod UUID,
  and it is only ever looked up together with the session's organisation.
- **Server checks.** A condition's or a column's field must be one of the organisation's
  definitions, of the same kind. This is checked on the server on every run and every save.
- **Nothing new.** No schema change, no migration, no API route added or changed, no AI model
  called, and no donor, gift or field write.
- **Caps (unchanged).** `MAX_COLUMNS = 8` beside Person (field columns count). `MAX_CONDITIONS = 12`.
  At most one condition per field. Choices in a condition: 1 to 30, each 1 to 60 characters. Text
  in a condition: 1 to 100 characters.
- **Organisations with no fields.** Donors, Columns and the conditions window render exactly as
  today, and Donors with no list chosen makes no new request.
- **Words added by this plan** (not in the spec):
  - under an unfinished field row: "Enter some text.", "Enter a number.", "Enter a date.",
    "Tick at least one choice.";
  - for a "between" whose second end is smaller: "The second number can't be smaller." and
    "The second date can't be earlier.";
  - the menu group label "Your fields";
  - "a field that was removed", in place of a gone field's label in a sentence or a row.
- **Look.** Radix comes from `@radix-ui/react-*` only. Tokens come from `MASTER.md`; no palette
  classes. Light and dark. Controls 44px. Numbers use `tabular-nums`.
- **Test handles.** Local stack only. Handle `fields`, row 25 in
  `Platform/.claude/v2-parallel/README.md`, port 3118, `E2E_ORG_NAME="Sample Outreach (Fields)"`,
  rows and fields named `Zz25 …`, logins `zz25-…@example.test`. Never `supabase db reset`.
- **Git and production.** Local commits on `feat/list-fields` as each task passes. Push, PR, merge
  and any production step are each asked of Enzo separately.

## Review Focus

1. **Answers stored in unusual forms.** Imports write cells as typed, unchecked (e.g. "$1,250",
   "3/15/2024", " grace "). Expected: numbers read with a dollar sign and thousands commas; dates
   read as `YYYY-MM-DD`, `M/D/YYYY` or `MM/DD/YYYY`; text and choices compared trimmed and
   ignoring capitals. An answer that does not read only matches "is filled in" (and "is not one
   of"). → Task 1 tests.
2. **A field changes under a saved list** (deleted, a choice removed, renamed). Expected: the
   first two show "needs attention" and nobody; a rename just works. Mailings never runs a list
   without its condition. → Task 1 and Task 3 tests, Task 7 browser test.
3. **Another organisation's field id** sent from the browser in conditions or columns. Expected:
   conditions are refused (`invalid`, or `needs_attention` for a list) and columns are refused
   (`invalid`). → Task 3 unit test, Task 7 browser scoping test.
4. **More than 5,000 people with a field condition.** Expected: "may be incomplete", no count,
   and Mailings refuses the group. → Task 2 test (`narrowsLate`), Task 3 test.
5. **"is not one of" and "is empty" for people with no `custom_fields` at all** (the default
   `{}`, a key that is missing, an empty string). Expected: all of them count as "no answer".
   → Task 1 tests.

## Who does the work

- Pure modules (Tasks 1 and 5's catalogue half): `implementer`, from the tests below.
- Criteria, the late check, the service reads and the actions (Tasks 2 and 3): the main model,
  because they enter the org-scoping protected area. The service reads follow `loadTags` and
  `namesOnlyOwnOrg`.
- UI (Tasks 4 and 6): the main model, following the spec through ui-ux-pro-max.
- Running suites: `runner`.
- The whole-branch review: `reviewer`.

---

### Task 0: Set-up and the spec commit

**Files:**
- Commit: `design-system/vantage/pages/donor-lists-fields.md`, the two cross-reference lines in
  `pages/donor-lists.md` and `pages/reports-v2.md`, and this plan (all in the worktree
  `Platform/.claude/worktrees/list-fields`)
- Modify (outside git): `Platform/.claude/v2-parallel/README.md` (row 25),
  `Vantage/.claude/launch.json` (entry `vantage-fields`, port 3118)
- Create (git-ignored): `.claude/launch-fields.sh` in the worktree, copied from
  `Vantage/backups/donor-lists-2026-12/launch-lists.sh` with the port and organisation changed

- [ ] **Step 1:** Seed the organisation from `frontend/`, with the local keys:
  `E2E_ORG_NAME="Sample Outreach (Fields)" npx tsx --env-file=/Users/enzobacchiocchi/Developer/Vantage/backups/phase0-env.local scripts/seed-sample-org.ts`.
  Expected: it prints the new organisation and owner `owner-fields@sample.local`.
- [ ] **Step 2:** Add row 25 (handle `fields`, port 3118, the organisation, `Zz25`) and the
  launch entry. Then check that `preview_start` with name `vantage-fields` serves the login page.
- [ ] **Step 3:** Commit: `git add design-system docs && git commit -m "Add the page spec and plan for your own fields on lists"`

---

### Task 1: The field rules (pure)

**Files:**
- Create: `frontend/lib/reports-v2/fields.ts`
- Test: `frontend/lib/reports-v2/fields.test.ts`

**Interfaces:**
- Produces, used by every later task:

```ts
export type FieldKind = "text" | "number" | "date" | "choice"
/** One of the organisation's custom fields. `kind` "choice" is field_type "select". */
export type FieldDef = { id: string; key: string; label: string; kind: FieldKind; choices: string[] }

export type FieldTest =
  | { type: "text"; op: "contains" | "is"; text: string }
  | { type: "number"; op: "eq" | "gte" | "lte" | "between"; value: number; value2?: number }
  | { type: "date"; op: "on" | "on_or_after" | "on_or_before" | "between"; date: IsoDate; date2?: IsoDate }
  | { type: "choice"; op: "one_of" | "not_one_of"; choices: string[] }
  | { type: "any"; op: "filled" | "empty" }

export type FieldCondition = { kind: "field"; fieldId: string; test: FieldTest }

export function fieldDefFromRow(row: { id: string; key: string; label: string; field_type: string; options: unknown }): FieldDef | null
export function readNumber(raw: string): number | null
export function readDate(raw: string): IsoDate | null
export function answerOf(def: FieldDef, answers: Record<string, unknown> | null | undefined): string | null
export function fieldPasses(test: FieldTest, def: FieldDef, answers: Record<string, unknown> | null | undefined): boolean
export function fieldConditionOk(c: FieldCondition, defs: ReadonlyMap<string, FieldDef>): boolean
export function testsFor(kind: FieldKind): Array<FieldTest["op"]>
export function defaultFieldTest(def: FieldDef): FieldTest
export function fieldClause(c: FieldCondition, def: FieldDef | undefined, count: number): string
export function fieldLabel(c: FieldCondition, def: FieldDef | undefined): string
export function fieldShort(c: FieldCondition, def: FieldDef | undefined): string
export function fieldProblem(test: FieldTest): "text" | "number" | "date" | "choice" | "number_order" | "date_order" | null
export const FIELD_WORDS: { group: "Your fields"; problems: Record<NonNullable<ReturnType<typeof fieldProblem>>, string>; gone: string; notOffered: (choice: string) => string; notFilled: "Not filled in" }
```

- [ ] **Step 1: Write the failing tests** in `fields.test.ts`, one `it` per line:
  - `fieldDefFromRow` maps `select` to `"choice"`, keeps only string choices (trimmed, no
    blanks), and returns null for an unknown `field_type`.
  - `readNumber`: `"1250"`→1250, `"$1,250.50"`→1250.5, `"-3"`→-3, `" 7 "`→7; `"1,25"`, `"abc"`,
    `""` and `"12 people"` give null.
  - `readDate`: `"2024-03-01"`, `"3/1/2024"` and `"03/01/2024"` all give `"2024-03-01"`;
    `"2024-02-30"`, `"March 1"` and `""` give null.
  - `answerOf`: a missing key, a non-string, `""` and `"   "` give null; `" Grace "` gives
    `"Grace"`; `{}`, null and undefined give null.
  - `fieldPasses`, text: `contains "pray"` matches `"Prayer team"`; `is "grace"` matches
    `" Grace "` and not `"Grace Church"`.
  - `fieldPasses`, number: `gte 500` matches `"$1,250"` and not `"abc"`; `between 100..500`
    includes both ends; `eq 3` matches `"3.00"`.
  - `fieldPasses`, date: `on_or_after 2024-03-01` matches `"3/1/2024"`; `between` includes both
    ends; `"soon"` matches nothing except `filled`.
  - `fieldPasses`, choice: `one_of ["Grace","Hope"]` matches `"hope"`;
    `not_one_of ["Grace"]` matches `"Hope"`, no answer, and `"Calvary"`, and not `"grace"`.
  - `fieldPasses`, any: `filled` matches `"abc"` (unreadable but present); `empty` matches `{}`
    and `"  "`.
  - `fieldConditionOk` is false for: a missing def; `type: "number"` on a text field; a `one_of`
    naming a choice the def no longer has (compared ignoring capitals). It is true for
    `type: "any"` on any kind.
  - `testsFor("choice")` is `["one_of", "not_one_of", "filled", "empty"]`, and the other kinds
    follow the spec's table order.
  - Clauses (count 2): `"whose Church is Grace or Hope"`,
    `"whose Church is not Grace or Hope (or not filled in)"`,
    `"whose Pledge amount is 500 or more"`, `"whose Pledge amount is between 100 and 500"`,
    `"whose Joined is on or after Mar 1, 2024"`, `"who have Board member filled in"`,
    `"who have no Church filled in"`. With count 1: `"who has Board member filled in"`.
  - `fieldLabel` and `fieldShort` give `"Church is Grace or Hope"`. A gone def gives
    `FIELD_WORDS.gone` (`"a field that was removed"`) in place of the label.
  - `fieldProblem` gives `"text"` for empty text, `"number_order"` for `between 500..100`,
    `"choice"` for `[]`, and null for a finished test.
- [ ] **Step 2:** Run `npx vitest run lib/reports-v2/fields.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `fields.ts`. Pure, no imports beyond `./types` and
  `@/lib/donor-profile/format` (for the `Mar 1, 2024` date). Numbers are compared in cents, as in
  `members.ts`. Numbers in words use `toLocaleString("en-US")`.
- [ ] **Step 4:** Run the test again. Expected: PASS.
- [ ] **Step 5:** Commit `"Add the rules for conditions on your own fields"`.

---

### Task 2: The `field` condition in the criteria

**Files:**
- Modify: `frontend/lib/reports-v2/types.ts` (the `Condition` union gains `FieldCondition`;
  `Compiled` gains `fields`; `Lookups`, `ReportsHome` gain `fields`)
- Modify: `frontend/lib/reports-v2/criteria.ts` (schema, compile, compare, window helpers)
- Modify: `frontend/lib/reports-v2/results.ts` (the three `switch`es on condition kind)
- Test: `frontend/lib/reports-v2/criteria.test.ts`, `results.test.ts`

**Interfaces:**
- Consumes: Task 1's types and word functions.
- Produces:
  - `Compiled.fields: FieldCondition[]`;
  - `Lookups.fields: readonly FieldDef[]` and `ReportsHome.fields: FieldDef[]` (both required,
    so typecheck finds every place they are built);
  - `addableFields(criteria: Criteria, defs: readonly FieldDef[]): FieldDef[]`, the fields not yet
    used, empty at `MAX_CONDITIONS`;
  - `defaultFieldCondition(def: FieldDef): FieldCondition`.

- [ ] **Step 1: Write the failing tests:**
  - `parseCriteria` accepts each `FieldTest` shape. It refuses:
    - a non-UUID `fieldId`;
    - two conditions with the same `fieldId`;
    - text over 100 characters;
    - a number `between` with `value2 < value` or without `value2`;
    - a date that is not a real day;
    - 31 choices, or a choice over 60 characters.
    It drops a stray `value2`/`date2` when the op is not `between` (like `withoutStrayAmount2`),
    and removes duplicate choices.
  - `compile` adds no engine filter for a field condition, puts it in `compiled.fields`, and sets
    `narrowsLate: true`.
  - `classifyStored` still says "live" for a report whose only condition is a field.
  - `sameCriteria` treats `one_of ["Hope","Grace"]` as equal to `["Grace","Hope"]`.
  - `addableFields` leaves out a field already used, and gives `[]` at 12 conditions.
  - `results.test.ts`: `answerSentence` with a field condition reads
    `"3 people whose Church is Grace or Hope."` (count first, as the other clauses), and
    `proposedName` gives `"Church is Grace or Hope"`.
- [ ] **Step 2:** Run `npx vitest run lib/reports-v2`. Expected: the new tests FAIL.
- [ ] **Step 3:** Implement: the zod branch of `conditionSchema`; the `superRefine` checks; the
  `normalise` case; the `compile` case; `comparable` sorting choices; `addableFields` and
  `defaultFieldCondition` beside `addableKinds`. Each results `switch` delegates to the
  `fieldClause` / `fieldLabel` / `fieldShort` from Task 1, finding the def in `lookups.fields`.
  `KIND_ORDER` / `SINGLE_KINDS` are unchanged: fields are added by their own menu group, and
  "one per field" is the `superRefine` rule.
- [ ] **Step 4:** Run `npx vitest run lib/reports-v2 && npm run typecheck`. Expected: tests pass.
  Typecheck fails only where `Lookups` / `ReportsHome` are built; Task 3 fixes those.
- [ ] **Step 5:** Commit `"Add the field condition to v2 report criteria"` (after Task 3's
  Step 4 if typecheck must be clean at each commit).

---

### Task 3: Checking and running field conditions on the server

**Files:**
- Modify: `frontend/lib/reports-v2/members.ts` (`LateFacts`, `passesLate`)
- Modify: `frontend/lib/reports-v2/results.ts` (`buildRows` passes the field facts)
- Modify: `frontend/lib/reports-v2/service.ts` (two new reads; `run`, `runMembers`,
  `namesOnlyOwnOrg`)
- Modify: `frontend/app/actions/reports-v2.ts` (`getReportsV2` returns `fields`; the ask path's
  `belongsToOrg` is unchanged, because the model never produces a field condition)
- Modify: `frontend/app/actions/donor-lists.ts` (`ListsHome` gains `fields` and
  `canManageFields`; `openListV2` returns `fields`)
- Test: `frontend/lib/reports-v2/members.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `LateFacts.fieldDefs: ReadonlyMap<string, FieldDef>` and
    `LateFacts.fieldAnswers: Map<string, Record<string, unknown>> | null`;
  - `loadFieldDefs(admin: Admin, orgId: string): Promise<FieldDef[]>`: `custom_field_definitions`
    `id, key, label, field_type, options`, ordered by `sort_order` then `created_at` (the same
    order as `loadCustomFieldLabels`), filtered by `org_id`;
  - `loadFieldAnswers(admin: Admin, orgId: string): Promise<Map<string, Record<string, unknown>>>`:
    every donor's `id, custom_fields` through `fetchAllRows`, filtered by `org_id`. It is only
    called when `compiled.fields.length > 0`.
  - `ListsHome` = `Pick<ReportsHome, … | "fields">` plus `canManageFields: boolean` (the
    session's role is owner or admin).

- [ ] **Step 1: Write the failing tests** in `members.test.ts`:
  - `passesLate` keeps a donor whose answers match a field condition and drops one that does not.
  - It drops everyone when the condition's def is missing from `fieldDefs`, or no longer has a
    named choice. The condition is never ignored.
  - It throws `"The field answers could not be loaded."` when `compiled.fields` is not empty and
    `fieldAnswers` is null.
  - A donor missing from `fieldAnswers` counts as having no answers ("is empty" keeps them).
  - `mayBeIncomplete` is true for an engine-filtered field list in an organisation of 5,001.
- [ ] **Step 2:** Run `npx vitest run lib/reports-v2/members.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `passesLate`'s field loop (each condition via `fieldConditionOk`, then
  `fieldPasses`). In `run()` and `runMembers()`, when `compiled.fields` is not empty, load
  `loadFieldDefs` and `loadFieldAnswers` alongside the other reads, and pass them through
  `buildRows` / the facts. `namesOnlyOwnOrg` loads the defs only when there is a field condition
  and returns false unless every field condition passes `fieldConditionOk`. That one function
  makes `openListV2` / `previewListV2` say `needs_attention` and makes Reports'
  `checkedCriteria` say `invalid`. Mailings runs `runCriteria`, so a gone field gives it nobody,
  never a wider group.
- [ ] **Step 4:** Run `npx vitest run lib/reports-v2 && npm run typecheck`, fixing each
  `Lookups` / `ReportsHome` / `ListsHome` construction to pass `fields` (`[]` where none are
  loaded). Expected: PASS, typecheck clean.
- [ ] **Step 5:** Commit `"Check field conditions after the engine, on every run"`.

---

### Task 4: Field rows in the conditions window

**Files:**
- Modify: `frontend/components/v2/reports-v2/conditions-dialog.tsx` (`ConditionsHome` gains
  `"fields"`; the add menu; `ConditionControls` gains a `field` case; per-field error lines)
- Create: `frontend/components/v2/reports-v2/field-controls.tsx` (the four input sets and the
  choice ticks)

**Interfaces:**
- Consumes: `addableFields`, `defaultFieldCondition`, `testsFor`, `fieldProblem`, `FIELD_WORDS`,
  `fieldLabel`, and `CheckRow` (already exported from the dialog file).

- [ ] **Step 1:** Add a "Your fields" group at the end of "Add a condition": a
  `DropdownMenuLabel`, then one `DropdownMenuItem` per `addableFields(criteria, home.fields)`.
  The group is not rendered when that list is empty. The menu shows while either list has
  something to add.
- [ ] **Step 2:** In a field row:
  - the row label is the field's label (or `FIELD_WORDS.gone`), with `data-kind="field"`;
  - a `select` holds the field's rules in `testsFor(kind)` order, with words from the spec's
    table ("contains", "is", "is at least", …);
  - then the inputs:
    - text: one 44px box;
    - number: one or two boxes, `inputmode="decimal"`, labelled "from" / "to" for "between";
    - date: one or two `DateField`s;
    - choice: a `role="group"` named by the field, holding one `CheckRow` per current choice plus
      any stored choice no longer offered, shown with `FIELD_WORDS.notOffered(choice)` and still
      ticked;
    - filled / empty: no input.
  - Each input's accessible name is "{label}, {rule}" (e.g. "Pledge amount, at least").
- [ ] **Step 3:** Errors. With `showErrors` on, a field row shows its
  `FIELD_WORDS.problems[fieldProblem(test)]` line (in place of "Finish this one, or remove it."),
  tied to the first input with `aria-describedby`. The existing submit logic already focuses the
  first unfinished row.
- [ ] **Step 4:** Run `npm run lint && npm run typecheck`. Expected: clean. (The window is checked
  in the browser in Task 7.)
- [ ] **Step 5:** Commit `"Add your own fields to the conditions window"`.

---

### Task 5: Field columns in the catalogue (pure, plus the server reads)

**Files:**
- Modify: `frontend/lib/catalogue/parts.ts`, `columns.ts`, `cells.ts`, `export.ts`, `loaders.ts`
- Modify: `frontend/app/actions/donor-lists.ts` (`pagePartsOf`, `getColumnValuesV2`, `metaOf`)
- Modify: `frontend/app/actions/reports-v2.ts` (`chosenListColumns` checks against the
  organisation's fields)
- Modify: `frontend/lib/donor-lists/view.ts`, `frontend/lib/donors-list/types.ts` (`PartId` →
  `ColumnId` in `ListMeta`, `ListChoice`, `shownColumns`, `sortFor`)
- Test: `frontend/lib/catalogue/columns.test.ts`, `cells.test.ts`, `parts.test.ts`

**Interfaces:**
- Consumes: `FieldDef`, `answerOf`, `readNumber`, `readDate` (Task 1); `loadFieldDefs` (Task 3).
- Produces:
  - `type FieldColumnId = \`field:${string}\``;
  - `type ColumnId = PartId | FieldColumnId`;
  - `fieldColumnId(def: FieldDef): FieldColumnId`;
  - `fieldOfColumn(id: string, fields: readonly FieldDef[]): FieldDef | null`;
  - `type Column = Omit<Part, "id" | "group"> & { id: ColumnId; group: Part["group"] | "fields"; field?: FieldDef }`;
  - `availableColumns(features: { meter: boolean }, fields: readonly FieldDef[]): Column[]`
    (the parts, then one column per field in the fields' order: `source: "page"`,
    `csvHeader: null`, `conditions: []`, width text 180 / number 120 / date 132 / choice 148,
    align right for number);
  - `columnOf(id: string, fields: readonly FieldDef[]): Column | null`;
  - `readColumns(stored, features, fields)`, `checkColumns(raw, fields)`,
    `toggleColumn(columns, id, on, fields)`, `pageParts(columns, fields)`,
    `tableMinWidth(columns, phone, fields)`: the same jobs, now over `ColumnId`;
  - `PageValues.fields?: Record<string, Record<string, unknown>>` (donor id → that donor's
    `custom_fields`);
  - `fieldCellText(def: FieldDef, answers: Record<string, unknown> | undefined): string`
    (number → `"1,250"`, date → `"Mar 3, 2019"`, unreadable → as typed, none → `""`).

- [ ] **Step 1: Write the failing tests:**
  - `readColumns(["lifetime", "field:<id of a gone field>"], …, fields)` gives `["lifetime"]` with
    `dropped: 1`.
  - `checkColumns` refuses a field id not in `fields`, and accepts 8 mixed columns.
  - `toggleColumn` puts field columns after every part, in the fields' order, whatever order they
    were ticked in.
  - `pageParts` includes field columns.
  - `tableMinWidth` adds the per-kind widths.
  - `fieldCellText` for each kind, including an unreadable number shown as typed and
    `"Not filled in"` absent (the cell's `"—"` is the component's job).
  - `exportParts` / `fetchedExportParts` leave field columns out (the file already has them).
- [ ] **Step 2:** Run `npx vitest run lib/catalogue`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - `loadPageValues` reads `id, custom_fields` for the ids (filtered by `org_id`) once if any field
    column is asked for.
  - `pagePartsOf(raw, fields)` accepts field columns of the organisation's fields.
  - `getColumnValuesV2` loads `loadFieldDefs` only when a `field:` id is sent.
  - `metaOf` reads columns with the fields.
  - `chosenListColumns` loads the fields and refuses any it does not know (`invalid`).
- [ ] **Step 4:** Run `npx vitest run lib/catalogue lib/donor-lists && npm run typecheck`.
  Expected: PASS. Typecheck errors remain only in the components that Task 6 widens.
- [ ] **Step 5:** Commit `"Let a list's columns be the organisation's own fields"` (with Task 6
  if typecheck must be clean).

---

### Task 6: Field columns on screen

**Files:**
- Modify: `frontend/components/v2/donor-lists/columns-popover.tsx` (a "Your fields" group; the
  no-fields line)
- Modify: `frontend/components/v2/donors/donors-table.tsx`, `components/v2/donors/cells.tsx`
  (the field header and cell)
- Modify: `frontend/components/v2/donor-lists/use-column-values.ts`, `export-list.ts`,
  `list-manager.tsx`, `components/v2/donors/donors-list-v2.tsx` (`PartId` → `ColumnId`, and pass
  `fields` from `ListsHome` / `openListV2`)

- [ ] **Step 1: Columns window.**
  - Add a fourth group from `availableColumns(...).filter(c => c.group === "fields")`, headed
    `FIELD_WORDS.group`.
  - With no fields and `canManageFields`, show the spec's line "Your own fields show here. Add one
    in **Fields and tags**." where **Fields and tags** is a text button that closes the window and
    opens the Fields and tags sheet (the same `setSetup(true)` as the page button).
  - Members see nothing.
- [ ] **Step 2: Header and cell.**
  - The header is the label, cut past 24 characters with an ellipsis, with the whole label in
    `title`.
  - The cell is `fieldCellText`:
    - text: one line with `truncate` and the whole value in `title`;
    - number: right-aligned `tabular-nums`;
    - choice: plain text.
  - Empty is `"—"` with an `sr-only` "Not filled in".
  - While the value is loading the cell shows the existing short bar.
- [ ] **Step 3: Needs attention.** Widen the needs-attention sentence in
  `frontend/lib/donor-lists/words.ts` to the spec's wording: "It uses a tag, teammate or field
  that is no longer here, so it shows no one until that is fixed." Update its test in
  `words.test.ts` to match.
- [ ] **Step 4:** Run `npm run lint && npm run typecheck && npm test`. Expected: clean, all pass.
- [ ] **Step 5:** Commit `"Show the organisation's own fields as list columns"`.

---

### Task 7: Browser tests

**Files:**
- Create: `frontend/e2e/list-fields-v2.e2e.ts`
- Modify: `frontend/e2e/mailing-report-audience.e2e.ts` (field cases)

Set-up:
- Insert four `Zz25` fields into the test organisation:
  - "Zz25 Notes" (text);
  - "Zz25 Pledge" (number);
  - "Zz25 Joined" (date);
  - "Zz25 Church" (choice: Grace, Hope, Calvary).
- Insert six `Zz25` people with chosen answers, including:
  - "$1,250";
  - "3/1/2024";
  - " hope ";
  - one person with `{}`.
- Insert a second organisation with its own field.
- Remove all of it in `afterAll`.

- [ ] **Step 1: Write the tests** (they fail before Tasks 1 to 6 land, so write them first if
  working strictly in order; otherwise write them now and expect them to pass):
  - **Columns:** ticking "Zz25 Pledge" shows `1,250` right-aligned. "Zz25 Joined" shows
    `Mar 1, 2024`. An empty cell reads "Not filled in". Field columns sit after the built-in
    ones. Save, reload, and the columns are still there.
  - **Each rule kind:** through "Who is on this list", the count and rows equal the expected Zz25
    people. "Church is not one of Grace" includes the `{}` person.
  - **Counts agree:** the same list opened in Reports states the same count.
  - **Rename:** renaming the field in Fields and tags keeps the list's people, and the sentence
    shows the new label.
  - **Removing a choice** the list names gives "This list needs attention." In the window that
    choice reads "Grace (no longer offered)". Unticking it and saving fixes the list.
  - **Deleting the field** gives needs attention with no count. Deleting a field used only as a
    column shows the "1 column … left out" line.
  - **Scoping:**
    - `previewListV2` with the other organisation's field id answers `needs_attention`;
    - `saveReportV2` with that id answers `invalid`;
    - `getColumnValuesV2` with `field:<that id>` answers `invalid`.
    (Call the actions through the page, as `donor-lists-v2.e2e.ts` does.)
  - **No fields:** the Columns window has no "Your fields" group; the owner sees the line and a
    member does not.
  - **Errors:** an empty number shows "Enter a number." and focus lands on it.
  - **Phone (375px):** the choice ticks are inside the window, and every control is ≥44px.
  - **Review screenshots** (`reviewShot`) in light and dark at 375 and 1440: Columns with fields,
    the window with each kind, needs attention.
  - **`mailing-report-audience.e2e.ts`:** for a report with each field rule, the Mailings group
    equals Reports' rows. A report whose field is deleted gives no recipients.
- [ ] **Step 2: Run them** from `frontend/`, through `runner`, with `vantage-fields` stopped:
  `SEED_OWNER_PASSWORD= E2E_ORG_NAME="Sample Outreach (Fields)" E2E_BASE_URL=http://localhost:3118 NEXT_PUBLIC_APP_URL=http://localhost:3118 node --env-file=/Users/enzobacchiocchi/Developer/Vantage/backups/phase0-env.local node_modules/@playwright/test/cli.js test e2e/list-fields-v2.e2e.ts e2e/mailing-report-audience.e2e.ts`.
  Expected: all pass. Look at the screenshots before going on.
- [ ] **Step 3:** Commit `"Test your own fields on lists in the browser"`.

---

### Task 8: Docs, the whole check, and review

**Files:**
- Modify: `CLAUDE.md` (the v2 lists line: field conditions and columns, `lib/reports-v2/fields.ts`,
  the test), `PROJECT_CONTEXT.md` (roadmap tick), `design-system/vantage/pages/donor-lists-fields.md`
  (Status: built, plus any words added while building)

- [ ] **Step 1:** Update the docs.
- [ ] **Step 2: Whole check** through `runner`, from `frontend/`, on the local stack:
  - `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`;
  - then the suites `e2e/list-fields-v2`, `e2e/donor-lists-v2`, `e2e/donors-list-v2`,
    `e2e/reports-v2-v2`, `e2e/mailing-report-audience`, `e2e/mailings-v2`;
  - then the Donors pixel check against `main` with no list chosen (`PARITY=1`, as in
    `CLAUDE.md` → Commands);
  - then `LISTS_SCALE=1 e2e/reports-scale`, which 1a left un-run on `main`.

  Expected: every one passes, and the pixel check shows zero differences.
- [ ] **Step 3:** Whole-branch review by `reviewer`, focused on org scoping, a condition never
  dropped, and Review Focus 1 to 5. Fix anything above minor, then re-run what it touched.
- [ ] **Step 4:** Commit `"Document your own fields on lists"`. Then ask Enzo before push / PR.
