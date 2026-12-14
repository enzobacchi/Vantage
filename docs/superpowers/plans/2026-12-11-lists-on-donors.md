# Lists on Donors (slice 1a) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use
> checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person chooses, makes and changes saved lists on the v2 Donors screen, each with its
own columns, with nothing changing for an organisation that never makes one.

**Architecture:** A pure catalogue (`frontend/lib/catalogue/`) is the one definition of a column.
A list is a v2 saved report whose `filter_criteria` carries `listColumns`; Reports' two save
actions carry the key, so Donors adds no write path. Choosing a list calls a light action that
returns donor ids and the "may be incomplete" flag; the browser narrows its loaded index with
them, as the tag filter does.

**Tech Stack:** Next.js 16 server actions, React 19, Supabase (admin client, scoped by hand),
zod, Vitest (node), Playwright on the local stack, `@radix-ui/react-popover` / `-dropdown-menu`
/ `-dialog`.

**Spec:** `docs/superpowers/specs/2026-12-11-modular-vantage-design.md` (slice 1a) and
`design-system/vantage/pages/donor-lists.md` (every word on screen comes from it).

## Global Constraints

- v2 only: every new action takes the organisation from `getSessionContext()` and answers
  `disabled` unless `features.experience_v2`. v1 and `Mobile/` are untouched.
- Every query carries `.eq("org_id", orgId)` (donors, donations) or
  `.eq("organization_id", orgId)` (saved_reports, tags). Ids from the browser are zod UUIDs.
- No schema change, no API route added or changed, no AI model called, no donor or gift write.
- Caps in code: `MAX_COLUMNS = 8`; table values 50 ids a call; export 500 ids a call;
  conditions keep `MAX_CONDITIONS = 12`.
- With no list chosen: same HTML, same requests as today.
- Radix from `@radix-ui/react-*` only. Tokens from `MASTER.md`; no palette classes. Light and
  dark. Controls 44px. New `<Link>`s carry `prefetch={false}`.
- Screen loaders read the team with `listOrgAssignees(orgId)` / `loadTeam(admin, orgId)`, never
  the team server actions.
- Local stack only for browser tests: port 3117, `E2E_ORG_NAME="Sample Outreach (Lists)"`,
  rows named `Zz24 …`, logins `zz24-…@example.test`. Never `supabase db reset`.
- Local commits on the slice's branch as each task passes. Push, PR, merge and any production
  step are each asked of Enzo separately.

## Review Focus

1. **Stale stored columns** (unknown id, duplicates, more than 8, not an array, Meter with meters
   off): the list opens, the bad ones are left out and counted. → Task 1 tests.
2. **Reports rewrites `filter_criteria` whole** on "Save changes" and on an export column choice:
   `listColumns` must survive both. → Task 3 unit tests, Task 8 browser tests.
3. **A remembered list that is gone or no longer shared**: back to Everyone with one message, no
   retry loop. → Task 6 browser test.
4. **Count and rows disagree** when the index is older than the list (a person added since load):
   count is rows shown, one quiet reload. → Task 5 unit test, Task 6 browser test.
5. **Over 5,000 people with a late condition**: no count anywhere (header, "Showing" line, export
   toast). → Task 4 and 5 unit tests; `e2e/reports-scale.e2e.ts` gains one opt-in check in Task 10.

Plus the house scoping test (a second organisation's list and people never show): Task 6.

## Who does the work

Pure modules (Tasks 1, 4, 5, the csv half of 9): `implementer`, from the tests below. Reports'
writers, the new service reads and actions (Tasks 3, 6, 7, 9): the main model, since they are in
the scoping zone. Screens (2, 6, 7, 8): main model, `ui-styling` for components. Test and build
runs: `runner`. Whole-branch review before each PR: `reviewer`.

## Files

Create:
- `frontend/lib/catalogue/parts.ts`, `columns.ts`, `cells.ts` (pure) and `loaders.ts` (server)
- `frontend/lib/reports-v2/members.ts` (pure)
- `frontend/lib/donor-lists/view.ts`, `words.ts` (pure)
- `frontend/app/actions/donor-lists.ts`
- `frontend/components/v2/donor-lists/lists-picker.tsx`, `list-bar.tsx`, `columns-popover.tsx`,
  `name-list-dialog.tsx`, `use-list.ts`
- `frontend/components/v2/donors/cells.tsx`
- `frontend/e2e/donor-lists-v2.e2e.ts`
- a `*.test.ts` beside every pure module

Modify:
- `frontend/components/v2/donors/donors-table.tsx`, `donors-list-v2.tsx`, `show-me.tsx`, `bulk-bar.tsx`
- `frontend/lib/donors-list/types.ts`, `list-state.ts`, `query.ts`, `format.ts`, `csv.ts`
- `frontend/lib/reports-v2/types.ts`, `criteria.ts`, `results.ts`, `service.ts`
- `frontend/app/actions/reports-v2.ts`
- `frontend/components/v2/reports-v2/conditions-dialog.tsx`, `report-dialogs.tsx`
- `frontend/e2e/visual-parity.e2e.ts`
- `CLAUDE.md`, `PROJECT_CONTEXT.md`, `design-system/vantage/MASTER.md`, `pages/donors.md`,
  `pages/reports-v2.md`, `.claude/launch.json`

---

## Pull request A: the table reads the catalogue (no visible change)

### Task 0: Set up

- [ ] Confirm PR #87 (Settings 3b) is merged and AMI is on v2. If not, stop and tell Enzo.
- [ ] Worktree from `main` (superpowers:using-git-worktrees), branch `feat/donor-lists-catalogue`.

> **2026-12-11, Enzo's decision:** the check above failed (#86 and #87 open, AMI moves on
> 2026-12-14) and he chose to start anyway, on top of 3b. The branch is cut from
> `feat/settings-3b` (8be702f), not `main`. Nothing is pushed or merged until #86 and #87 are in
> `main` and AMI has moved; then rebase onto `main`, redo the pixel check, and ask.

- [ ] Add `vantage-lists` (port 3117) to `.claude/launch.json`; seed
  `E2E_ORG_NAME="Sample Outreach (Lists)" npx tsx scripts/seed-sample-org.ts`.
- [ ] Record handle, port, organisation and `Zz24` in `.claude/v2-parallel/README.md` (main checkout).
- [ ] Bring in the design doc, which is already committed on the local branch
  `docs/modular-vantage-design` (c57a327, not pushed): `git cherry-pick c57a327` unless it has
  reached `main` by then. Then commit the page spec and this plan (one docs commit). The main
  checkout holds untracked copies of all three; delete them there before pulling `main`.

### Task 1: The catalogue

**Files:** Create `lib/catalogue/parts.ts`, `columns.ts`, `parts.test.ts`, `columns.test.ts`.

**Interfaces (produces):**
```ts
// parts.ts
export type PartId = "given_this_year" | "last_gift" | "lifetime" | "first_gift" | "meter"
  | "stand" | "owner" | "tags" | "email" | "phone"
export type PartKind = "money" | "gift" | "meter" | "label" | "person" | "tags" | "text"
export interface Part {
  id: PartId; label: string; kind: PartKind
  group: "giving" | "relationship" | "contact"
  source: "index" | "standing" | "page"      // "page" = fetched for the 50 rows on screen
  width: number; align: "left" | "right"
  needs?: "touchpoint_meter"
  csvHeader: string | null                   // null: the Donors CSV already has it
  conditions: readonly ConditionKind[]       // from lib/reports-v2/types
}
export const PARTS: readonly Part[]
export const DEFAULT_COLUMNS: readonly PartId[]
export const MAX_COLUMNS = 8
export const PERSON_MIN_WIDTH = 208; export const TICK_WIDTH = 52
export function partOf(id: string): Part | null
export function availableParts(features: { meter: boolean }): Part[]
// columns.ts
export function readColumns(stored: unknown, features: { meter: boolean }): { columns: PartId[]; dropped: number }
export function checkColumns(raw: unknown): PartId[] | null
export function toggleColumn(columns: readonly PartId[], id: PartId, on: boolean): PartId[]
export function sameColumns(a: readonly string[], b: readonly string[]): boolean
export function pageParts(columns: readonly PartId[]): PartId[]
export function tableMinWidth(columns: readonly PartId[], phone: boolean): number
```

The ten parts, in catalogue order (label · width · source · csvHeader · conditions):
`given_this_year` Given this year · 108 right · page · "Given This Year" · gave, no_gift ·
`last_gift` Last gift · 152 · index · null · last_gift_amount, last_gift_date ·
`lifetime` Lifetime giving · 124 right · page · null · lifetime ·
`first_gift` First gift · 132 · page · "First Gift" · first_gift ·
`meter` Meter · 148 · standing · "Meter" · none · needs touchpoint_meter ·
`stand` Where they stand · 148 · standing · "Where They Stand" · none ·
`owner` Owner · 124 · index · "Owner" · owner ·
`tags` Tags · 200 · page · "Tags" · tagged ·
`email` Email · 220 · page · null · none ·
`phone` Phone · 148 · page · "Phone" · none.

- [ ] **Write the failing tests**
```ts
expect(PARTS.map((p) => p.id)).toEqual(["given_this_year","last_gift","lifetime","first_gift","meter","stand","owner","tags","email","phone"])
expect(DEFAULT_COLUMNS).toEqual(["given_this_year","last_gift","meter","stand","owner"])
expect(tableMinWidth(DEFAULT_COLUMNS, false)).toBe(940)   // today's width with Meter
expect(tableMinWidth(["given_this_year","last_gift","stand","owner"], false)).toBe(792)
expect(tableMinWidth(DEFAULT_COLUMNS, true)).toBe(892)     // phone: no initials circle, 48 less
expect(readColumns(null, { meter: true })).toEqual({ columns: [...DEFAULT_COLUMNS], dropped: 0 })
expect(readColumns("x", { meter: true }).columns).toEqual([...DEFAULT_COLUMNS])
expect(readColumns(null, { meter: false }).columns).not.toContain("meter")
expect(readColumns(["meter","email"], { meter: false })).toEqual({ columns: ["email"], dropped: 0 })
expect(readColumns(["email","nope","email",7,"phone"], { meter: true })).toEqual({ columns: ["email","phone"], dropped: 2 })
expect(readColumns([], { meter: true })).toEqual({ columns: [], dropped: 0 })   // Person alone is a valid list
expect(readColumns(PARTS.map((p) => p.id), { meter: true }).columns).toHaveLength(8)
expect(checkColumns([])).toEqual([]); expect(checkColumns(["email","email"])).toBeNull()
expect(checkColumns(["nope"])).toBeNull(); expect(checkColumns(PARTS.map((p) => p.id))).toBeNull()
expect(toggleColumn(["phone"], "email", true)).toEqual(["email","phone"])        // catalogue order
const eight = PARTS.slice(0, 8).map((p) => p.id)
expect(toggleColumn(eight, "phone", true)).toBe(eight)                            // the cap
expect(pageParts(["last_gift","tags","owner","phone"])).toEqual(["tags","phone"])
```
- [ ] Run `npx vitest run lib/catalogue` → FAIL (module not found).
- [ ] Implement `parts.ts` and `columns.ts`. `readColumns` keeps the stored order.
- [ ] Run again → PASS. `npm run typecheck`. Commit.

### Task 2: The table reads its columns from the catalogue

**Files:** Create `components/v2/donors/cells.tsx`, `lib/catalogue/cells.ts`, `cells.test.ts`.
Modify `donors-table.tsx`, `donors-list-v2.tsx`, `e2e/visual-parity.e2e.ts`.

**Interfaces:**
- Consumes: Task 1.
- Produces:
```ts
// lib/catalogue/cells.ts
export type FirstGiftValue = { date: string; amount: number | null } | null
export type PageValues = {
  given_this_year?: Record<string, number>
  lifetime?: Record<string, number | null>
  first_gift?: Record<string, FirstGiftValue>
  tags?: Record<string, string[]>
  email?: Record<string, string | null>
  phone?: Record<string, string | null>
}
export function mergeValues(a: PageValues, b: PageValues): PageValues
// donors-table.tsx: DonorsTableProps loses `given` and `meterOn`, gains
columns: readonly PartId[]; values: PageValues
// cells.tsx
export function HeadCell(props: { part: Part; sort: SortKey; onSort(s: SortKey): void }): React.ReactElement
export function BodyCell(props: { part: Part; row: IndexRow; env: CellEnv }): React.ReactElement
```
Test ids stay (`row-given`, `row-last-gift`, `row-meter`, `row-stand`, `row-owner`, `sort-last-gift`).

- [ ] In `e2e/visual-parity.e2e.ts` add "v2 donors list" at 1440 and 375, light and dark, meter on
  and off. Record the baseline with app code untouched:
  `PARITY=1 npx playwright test e2e/visual-parity --update-snapshots`.
- [ ] Write `cells.test.ts`: `mergeValues` keeps earlier ids and overwrites the same id per part.
  Run → FAIL. Implement → PASS.
- [ ] Rewrite `donors-table.tsx`: colgroup, thead and tbody each map over `columns` through
  `partOf`; min width from `tableMinWidth`. Move today's five cells into `cells.tsx` unchanged.
- [ ] In `donors-list-v2.tsx` pass `columns={readColumns(null, { meter }).columns}` and
  `values={{ given_this_year: given }}`.
- [ ] `PARITY=1 npx playwright test e2e/visual-parity` → zero differences.
- [ ] `npx playwright test e2e/donors-list-v2` → all pass, file unedited.
- [ ] `npm run lint && npm run typecheck && npm test && npm run build`. Commit.
- [ ] `reviewer` on the branch diff. Report to Enzo; ask before push and PR A.

---

## Pull request B: lists

Branch `feat/donor-lists` from `main` once A is merged.

### Task 3: Reports carry a list's columns, and a list may be everyone

**Files:** Modify `lib/reports-v2/types.ts`, `criteria.ts`, `criteria.test.ts`, `service.ts`,
`app/actions/reports-v2.ts`.

**Interfaces (produces):**
```ts
// types.ts: StoredReport gains
listColumns: unknown
// criteria.ts
export function buildFilterCriteria(args: { /* as today */; listColumns?: string[] }): Record<string, unknown>
export function storedListColumns(raw: unknown): string[] | undefined   // strings only, at most 8; else undefined
// classifyStored: valid v2 with zero conditions is "live" only when Array.isArray(report.listColumns)
// app/actions/reports-v2.ts: both gain an optional input
saveReportV2(input: { criteria: unknown; title: string; timeZone: string; listColumns?: unknown })
updateReportCriteriaV2(input: { reportId: string; criteria: unknown; exportColumns?: string[]; timeZone: string; listColumns?: unknown })
// service.ts (moved from the action file, exported)
export async function namesOnlyOwnOrg(admin: Admin, orgId: string, criteria: Criteria): Promise<boolean>
```
Rules: `listColumns` supplied must pass `checkColumns`, else `invalid`. An update that supplies
none writes `storedListColumns(found.stored.listColumns)`, unknown ids kept. Zero conditions are
accepted only when the write carries `listColumns`. `STORED_COLUMNS`, `StoredDbRow` and
`toStored` read `listColumns:filter_criteria->listColumns`.

- [ ] **Write the failing tests** in `criteria.test.ts`
```ts
expect("listColumns" in buildFilterCriteria(base)).toBe(false)                     // today's exact keys stand
expect(buildFilterCriteria({ ...base, listColumns: ["email"] }).listColumns).toEqual(["email"])
expect(storedListColumns(["email","future_part"])).toEqual(["email","future_part"])
expect(storedListColumns("x")).toBeUndefined(); expect(storedListColumns(null)).toBeUndefined()
expect(storedListColumns(["a",1,"b"])).toEqual(["a","b"])
expect(classifyStored(stored({ v2: { conditions: [] }, listColumns: ["email"] }))).toEqual({ kind: "live", criteria: { conditions: [] } })
expect(classifyStored(stored({ v2: { conditions: [] }, listColumns: null }))).toEqual({ kind: "copy" })
```
- [ ] Run `npx vitest run lib/reports-v2/criteria` → FAIL. Implement → PASS.
- [ ] Wire the two actions and the stored read as above. `npx vitest run lib/reports-v2` → PASS.
- [ ] `npx playwright test e2e/reports-v2-v2` → all pass, file unedited. Commit.

### Task 4: One rule for who is on a list

**Files:** Create `lib/reports-v2/members.ts`, `members.test.ts`. Modify `results.ts`, `service.ts`.

**Interfaces (produces):**
```ts
export type LateFacts = {
  windowSums: Array<Map<string, number>>
  ownerMatches(id: string): boolean
  monthlyMissedIds: Set<string> | null
}
export function ownerIs(owner: string, assignedTo: string | null): boolean   // NO_OWNER means unassigned
export function passesLate(id: string, compiled: Compiled, facts: LateFacts): boolean
export function mayBeIncomplete(a: { engineNeeded: boolean; orgCount: number; narrowsLate: boolean; matched: number }): boolean
```
`buildRows` and `run()` are changed to call these; their behaviour does not change.

- [ ] **Write the failing tests**
```ts
expect(ownerIs("none", null)).toBe(true); expect(ownerIs("none", "u1")).toBe(false); expect(ownerIs("u1", "u1")).toBe(true)
// a gave-total window, need $500: sum 500.00 passes "gte" and fails "gt"; no entry counts as 0
// compiled.owner set and ownerMatches false → false
// compiled.monthlyMissed with monthlyMissedIds null → throws "The monthly givers could not be loaded."
// nothing late → true
expect(mayBeIncomplete({ engineNeeded: false, orgCount: 9000, narrowsLate: true, matched: 9000 })).toBe(false)
expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5001, narrowsLate: true, matched: 3 })).toBe(true)
expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5001, narrowsLate: false, matched: 5000 })).toBe(true)
expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5001, narrowsLate: false, matched: 4999 })).toBe(false)
expect(mayBeIncomplete({ engineNeeded: true, orgCount: 5000, narrowsLate: true, matched: 5000 })).toBe(false)
```
- [ ] Run `npx vitest run lib/reports-v2/members` → FAIL. Implement → PASS.
- [ ] Refactor `buildRows` and `run()` onto them. `npx vitest run lib/reports-v2` → PASS with
  `results.test.ts` unedited. Commit.

### Task 5: List state, the query and the words

**Files:** Modify `lib/donors-list/types.ts`, `list-state.ts`, `query.ts`, `format.ts` and their
tests. Create `lib/donor-lists/view.ts`, `words.ts` and tests.

**Interfaces (produces):**
```ts
// lib/donors-list/types.ts
export type ListChoice = { id: string | null; criteria: Criteria | null; columns: PartId[] | null }
// id + nulls: a saved list as stored. id + values: unsaved changes. id null: a new, unsaved list.
// ListState gains: list: ListChoice | null        (DEFAULT_LIST_STATE.list = null)
// query.ts: fifth parameter
runQuery(rows, state, ctx, tagMembers, listMembers?: ReadonlySet<string> | null): QueryResult
// format.ts
showingLine(a: { from; to; total; orgTotal; incomplete?: boolean }): string
// lib/donor-lists/view.ts
export type ListMeta = { item: ReportListItem; criteria: Criteria; columns: PartId[]; droppedColumns: number }
export function isChanged(choice: ListChoice, meta: ListMeta | null): boolean
export function barState(choice: ListChoice, meta: ListMeta | null): { line: string; save: "save_as" | "save_changes" | "save_copy" | null; canUndo: boolean }
export function shownColumns(choice: ListChoice | null, meta: ListMeta | null, features: { meter: boolean }): PartId[]
export function listCount(members: ReadonlySet<string>, rows: readonly IndexRow[]): { count: number; unknown: number }
// words.ts: countLine, incompleteLine, droppedLine, the toasts, the empty and attention states
```

- [ ] **Write the failing tests**
```ts
// list-state
expect(parseListState(JSON.stringify({ list: { id: UUID, criteria: null, columns: null } }), chips).list).toEqual({ id: UUID, criteria: null, columns: null })
expect(parseListState(JSON.stringify({ list: { id: "not-an-id" } }), chips).list).toBeNull()
expect(parseListState(JSON.stringify({ list: { id: null, criteria: { conditions: [{ kind: "nope" }] }, columns: [] } }), chips).list).toBeNull()
expect(parseListState(JSON.stringify({ list: { id: null, criteria: { conditions: [] }, columns: ["email"] } }), chips).list).toEqual({ id: null, criteria: { conditions: [] }, columns: ["email"] })
expect(parseListState(JSON.stringify({ q: "ann" }), chips).list).toBeNull()         // old stored state still reads
// query: with a list, the suggestion and the tag are ignored; words and owner still apply
expect(runQuery(rows, state({ list: L, chip: "slipping", tagId: "t1" }), ctx, null, new Set(["a","b"])).total).toBe(2)
expect(runQuery(rows, state({ list: L }), ctx, null, null).total).toBe(0)            // members not loaded
expect(runQuery(rows, state({ list: L, q: "ann" }), ctx, null, new Set(["a","b"])).matching.map((r) => r.id)).toEqual(["a"])
// format
expect(showingLine({ from: 1, to: 50, total: 180, orgTotal: 3012, incomplete: true })).toBe("Showing 1–50")
// view
expect(barState({ id: null, criteria: C, columns: [] }, null)).toEqual({ line: "Not saved yet", save: "save_as", canUndo: false })
expect(barState(saved, mine).save).toBeNull()
expect(barState({ ...saved, columns: ["email"] }, mine)).toEqual({ line: "Changed, not saved", save: "save_changes", canUndo: true })
expect(barState({ ...saved, columns: ["email"] }, theirs).save).toBe("save_copy")
expect(isChanged({ ...saved, columns: [...mine.columns] }, mine)).toBe(false)        // same columns is not a change
expect(listCount(new Set(["a","b","gone"]), rows)).toEqual({ count: 2, unknown: 1 })
// words
expect(countLine(1)).toBe("1 on this list"); expect(countLine(24)).toBe("24 on this list")
expect(droppedLine(1)).toBe("1 column on this list is no longer available and was left out.")
```
- [ ] Run `npx vitest run lib/donors-list lib/donor-lists` → FAIL. Implement → PASS. Commit.

### Task 6: Choose a list

**Files:** Create `app/actions/donor-lists.ts`, `components/v2/donor-lists/lists-picker.tsx`,
`list-bar.tsx`, `use-list.ts`, `e2e/donor-lists-v2.e2e.ts`. Modify `lib/reports-v2/service.ts`,
`donors-list-v2.tsx`, `show-me.tsx`.

**Interfaces:**
- Consumes: Tasks 1, 3, 4, 5.
- Produces:
```ts
// lib/reports-v2/service.ts
export async function runMembers(admin: Admin, orgId: string, a: { criteria: Criteria; clock: Clock }): Promise<{ donorIds: string[]; mayBeIncomplete: boolean }>
// app/actions/donor-lists.ts
type Refusal = "unauthorized" | "disabled"
export type ListsHome = Pick<ReportsHome, "viewerId" | "today" | "team" | "teamSize" | "tags" | "fiscalYearStartMonth">
export async function getListsV2(input: { timeZone?: string }): Promise<
  { ok: true; mine: ReportListItem[]; shared: ReportListItem[]; home: ListsHome } | { ok: false; reason: Refusal | "error" }>
export async function openListV2(input: { reportId: string; timeZone?: string }): Promise<
  | { ok: true; state: "ready"; list: ListMeta; donorIds: string[]; mayBeIncomplete: boolean }
  | { ok: true; state: "needs_attention"; list: ListMeta }
  | { ok: false; reason: Refusal | "not_found" | "error" }>
```
`runMembers` reads only what the conditions need (**scoping zone**, each read filtered by `orgId`):
the engine's ids (`runFilterQuery`, no columns) when there are engine filters; a head count of the
organisation's donors for the flag; ids by `assigned_to` when there is an owner condition; window
sums as `run()` does; `loadIndex` only for `monthly_missed`; every donor id when there are no
engine filters and no owner. It never builds rows. `openListV2` answers `not_found` for a report
that is not this organisation's, not visible to the viewer (`canSee`), or not `live`; and
`needs_attention` when `namesOnlyOwnOrg` is false. `getListsV2` lists only `live` reports.

- [ ] **Write the failing browser tests** (fixtures: people "Zz24 …" with gifts, tag "Zz24 Board",
  a teammate, reports inserted with `buildFilterCriteria`: tagged, owner, gave-with-total,
  everyone-with-columns, one shared by the teammate, one private to the teammate, one naming a
  deleted tag; a second organisation "Zz24 Other Organisation" with its own list and person)
  1. with no list chosen the page is today's: no list bar, the usual columns, the suggestions
  2. Lists opens the picker: Everyone first, Your lists then Shared with you, newest first; the teammate's private list is not there
  3. choosing a list narrows to its people; the header says "N on this list"; the suggestions are replaced by the bar
  4. the count on Donors equals the count Reports states, for the tagged, owner and gave-with-total lists
  5. words narrow inside the list; "Show the whole list" clears them; Show everyone returns to the suggestions
  6. the list comes back after Open profile and Back
  7. a person who newly matches shows after the list reloads, and the count follows
  8. a list naming a deleted tag: "This list needs attention.", no rows, no count
  9. a remembered list deleted meanwhile: back on Everyone with "That list is no longer here.", once
  10. another organisation's list id in the tab's memory opens nothing; its person never shows
  11. with `experience_v2` off the old list is back
- [ ] Run `E2E_ORG_NAME="Sample Outreach (Lists)" E2E_BASE_URL=http://localhost:3117 npx playwright test e2e/donor-lists-v2` → FAIL.
- [ ] Implement `runMembers`, the two actions, `use-list.ts` (fetch keyed on list id and
  `listVersion`, as the tag effect is; one quiet index reload when `listCount().unknown > 0`),
  the picker (loaded on first open) and the read-only bar. Screenshots first, then the suite.
- [ ] Run → PASS. `npx playwright test e2e/donors-list-v2` → still passes. Commit.

### Task 7: Columns

**Files:** Create `lib/catalogue/loaders.ts`, `components/v2/donor-lists/columns-popover.tsx`.
Modify `lib/catalogue/cells.ts` (+ test), `components/v2/donors/cells.tsx`,
`app/actions/donor-lists.ts`, `donors-list-v2.tsx`, the e2e file.

**Interfaces (produces):**
```ts
// lib/catalogue/loaders.ts (server; scoping zone)
export async function loadPageValues(admin: Admin, orgId: string, donorIds: readonly string[], parts: readonly PartId[], today: string): Promise<PageValues>
// lib/catalogue/cells.ts
export function cellText(part: PartId, donorId: string, values: PageValues, today: string): string   // CSV and screen-reader text
export function tagChips(names: readonly string[]): { shown: string[]; more: number }                 // two, then "+n"
// app/actions/donor-lists.ts
export async function getColumnValuesV2(input: { ids: string[]; parts: string[]; timeZone?: string }): Promise<
  { ok: true; values: PageValues } | { ok: false; reason: Refusal | "invalid" | "error" }>
```
Reads: `given_this_year` through `loadGivenThisYear`; `lifetime`, `email`, `phone` in one read of
`donors` (`id, total_lifetime_value, email, phone`); `tags` from `donor_tags` joined to `tags`
with `tags.organization_id` and `donors!inner(org_id)`; `first_gift` as the earliest of the
donors' gifts read through `fetchAllRows`. `ids` is 1 to 50 UUIDs; `parts` must be `source: "page"`.

- [ ] **Write the failing tests**
```ts
expect(tagChips(["Board","Alumni","Monthly"])).toEqual({ shown: ["Board","Alumni"], more: 1 })
expect(cellText("lifetime", "a", { lifetime: { a: 12400 } }, TODAY)).toBe("$12,400")
expect(cellText("lifetime", "a", { lifetime: { a: 0 } }, TODAY)).toBe("")
expect(cellText("first_gift", "a", { first_gift: { a: { date: "2019-03-03", amount: 250 } } }, TODAY)).toBe("$250 · Mar 3, 2019")
expect(cellText("tags", "a", { tags: { a: ["Board","Alumni"] } }, TODAY)).toBe("Board; Alumni")
expect(cellText("phone", "a", { phone: { a: null } }, TODAY)).toBe("")
```
  Browser tests: Columns opens with Person fixed and the list's columns ticked · ticking Tags,
  Lifetime giving, First gift, Email and Phone adds each column with the fixture's real values ·
  the ninth tick is disabled with "That's 8. Untick one to add another." · Put back the usual
  columns · a list stored with an unknown column shows "1 column on this list…" · a list with no
  Last gift column opens A to Z · no sideways page scroll at 375, 768, 1024, 1440 with 8 columns.
- [ ] Run unit and browser tests → FAIL. Implement → PASS. Commit.

### Task 8: Make, change, save, copy, rename, share, delete

**Files:** Create `components/v2/donor-lists/name-list-dialog.tsx`. Modify
`app/actions/donor-lists.ts`, `list-bar.tsx`, `use-list.ts`, `donors-list-v2.tsx`,
`conditions-dialog.tsx`, `report-dialogs.tsx`, the e2e file.

**Interfaces (produces):**
```ts
// app/actions/donor-lists.ts
export async function previewListV2(input: { criteria: unknown; timeZone?: string }): Promise<
  { ok: true; state: "ready"; donorIds: string[]; mayBeIncomplete: boolean } | { ok: true; state: "needs_attention" }
  | { ok: false; reason: Refusal | "invalid" | "error" }>
// conditions-dialog.tsx: ConditionsDialogProps gains
home: ListsHome-compatible Pick of ReportsHome; words?: { title: string; description: string; submit: string }; allowEmpty?: boolean
// report-dialogs.tsx: Rename, Share and Delete gain
noun?: "report" | "list"      // default "report": Reports' words do not change
```
Saving uses Task 3's actions: `saveReportV2({ criteria, title, timeZone, listColumns })` for
Save as a list and Save a copy; `updateReportCriteriaV2({ reportId, criteria, timeZone,
listColumns })` for Save changes. Rename and Delete call `/api/reports/[id]`; Share its `/shares`.

- [ ] **Write the failing browser tests**
  1. New list with nothing added shows everyone as "Not saved yet"; Save as a list proposes "Everyone"
  2. New list while "Tagged Zz24 Board" is on starts with that condition
  3. Save as a list: named, private, in the picker, and in Reports under the same name
  4. the maker changes columns and people, Save changes; the teammate's next load shows both
  5. Undo changes puts the stored columns and people back
  6. a teammate's shared list offers Save a copy, not Save changes; the original is untouched
  7. in Reports, Save changes on that report keeps its `listColumns` (read from the database)
  8. in Reports, choosing export columns keeps its `listColumns`
  9. Rename, Share (three modes) and Delete from More, with a list's words; Delete lands on Everyone
  10. leaving an unsaved list shows "Left … without saving."; Go back restores it
  11. a save that carries 9 columns or an unknown column is refused (posted by the test, not the screen)
  12. keyboard only: open the picker, choose, open Columns, tick, save
- [ ] Run → FAIL. Implement → PASS. `npx playwright test e2e/reports-v2-v2` → still passes. Commit.

### Task 9: Export this list

**Files:** Modify `lib/donors-list/csv.ts` (+ test), `app/actions/donor-lists.ts`,
`list-bar.tsx`, `bulk-bar.tsx`, the e2e file.

**Interfaces (produces):**
```ts
// csv.ts: third, optional argument; without it the output is byte-for-byte today's
buildDonorCsv(rows, customDefs, extra?: { headers: string[]; cells(donorId: string): string[] }): string
export function listFileName(title: string, today: string): string    // "vantage-board-members-2026-12-11.csv"
// app/actions/donor-lists.ts (ids: 1 to 500 UUIDs; scoping zone)
export async function getListExportV2(input: { ids: string[]; parts: string[]; timeZone?: string }): Promise<
  { ok: true; rows: ExportRow[]; customFields: Array<{ key: string; label: string }>; values: PageValues }
  | { ok: false; reason: Refusal | "invalid" | "error" }>
// bulk-bar.tsx: optional prop; when given it replaces the built-in export
onExport?: (ids: string[]) => Promise<void>
```
The browser asks in batches of 500, then builds the file: Where they stand, Meter and Owner come
from what it already holds, the rest from `values`. Extra headers are the chosen parts' non-null
`csvHeader`, in catalogue order.

- [ ] **Write the failing tests**
```ts
expect(buildDonorCsv(rows, defs)).toBe(TODAYS_OUTPUT)                                   // existing tests stand
const out = buildDonorCsv(rows, defs, { headers: ["Tags","Phone"], cells: () => ["=cmd|x", "+1 555 0100"] })
expect(out.split("\n")[0].endsWith(",Tags,Phone")).toBe(true)
expect(out.split("\n")[1].endsWith(",'=cmd|x,'+1 555 0100")).toBe(true)                 // formula guard on the new cells
expect(listFileName("Board members!", "2026-12-11")).toBe("vantage-board-members-2026-12-11.csv")
expect(listFileName("???", "2026-12-11")).toBe("vantage-list-2026-12-11.csv")
```
  Browser tests: Export this list on a 55-person list downloads one file with 55 rows, today's
  header first, then the list's extra headers · ticked people in a list export the same columns ·
  with no list chosen the ticked export is today's file exactly.
- [ ] Run → FAIL. Implement → PASS. Commit.

### Task 10: Phone, review pictures, documents, checks

- [ ] Phone pass at 375: Lists button full width, both sheets, the bar wrapping, last row clear of
  the bottom bar. Add its tests to the e2e file; run → PASS.
- [ ] Review screenshots to `e2e/.v2-review/`: picker, list bar (saved, changed, unsaved), Columns
  at the limit, needs attention, empty list, at 375 / 768 / 1024 / 1440, light and dark.
  Look at them before the full suite.
- [ ] `e2e/reports-scale.e2e.ts` (opt-in): one check that a late-condition list in an organisation
  over 5,000 people shows no count and the incomplete line on Donors.
- [ ] Documents, own lines only: `CLAUDE.md` ("What is built" line, a "v2 lists on Donors"
  paragraph, Key Files rows; correct the two stale statements found: v2 criteria are
  `{ conditions }` and there is no `app/actions/report-shares.ts`); `PROJECT_CONTEXT.md` roadmap
  line; `MASTER.md` Built line; `pages/donors.md` one pointer to `donor-lists.md`;
  `pages/reports-v2.md` one line (a report may carry a list's columns; an everyone list).
- [ ] `PARITY=1 npx playwright test e2e/visual-parity` → zero differences (no list chosen).
- [ ] `npm run lint && npm run typecheck && npm test && npm run build`; then the browser suites
  `donor-lists-v2`, `donors-list-v2`, `reports-v2-v2`, `mailings-v2`, `donor-map-v2`.
- [ ] `reviewer` on the whole branch against both specs; fix what it finds. Commit.
- [ ] Report to Enzo with the screenshots. Ask separately before push, PR B and merge.

## Known and accepted

- A list's saved CSV copy (what the phone shows) is written on every save, as for reports. For an
  everyone list in a large organisation that is a large `content` cell; nothing reads it on Donors.
- A saved list is offered as a group in Mailings like any report, and is not offered when it has
  no conditions (an everyone list). The "group wider than the report" problem found in the
  design was its own fix (PR #88). Since that fix Mailings reads a report the way Reports does, so
  after the rebase onto `main` (2026-12-14) an everyone list would have been offered; Enzo chose
  to leave it out, and `reportGroupCriteria` (`lib/mailings/audience.ts`) now says so in code.
- v1's regenerate route can replace `filter_criteria` for a report its maker names, dropping
  `listColumns` as it already drops `v2`. A v2 organisation has no screen that calls it.
- The remembered list is per browser tab; a new tab opens on Everyone.
