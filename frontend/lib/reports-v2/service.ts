/**
 * v2 Reports: every database read and the two writes. Server-only.
 * Spec: design-system/vantage/pages/reports-v2.md.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `saved_reports`, `report_folders`, `organization_members` and `tags` by
 * `organization_id`; `donors`, `donations` and `custom_field_definitions` by
 * `org_id`; `organizations` by
 * its own `id`; `report_shares` (no organisation column) through its report
 * with `saved_reports!inner(organization_id)`. The shared engine
 * (lib/reports/run-filter-query.ts), `loadIndex`, `loadMonthlyStopped` and
 * `listMeterFills` take the same organisation and filter by it themselves.
 * Every function throws on a database error rather than returning a partial
 * result. Whether the feature is on is the caller's check
 * (app/actions/reports-v2.ts).
 */

import { loadIndex, loadMonthlyStopped } from "@/lib/donors-list/service"
import { loadFiscalStartMonth } from "@/lib/major-gifts/service"
import { listMeterFills } from "@/lib/meter/service"
import {
  REPORT_COLUMN_CONFIG,
  csvCell,
  mapRowToOutputColumns,
  runFilterQuery,
} from "@/lib/reports/run-filter-query"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"
import type { Json } from "@/types/database"

import { belongsToOrg, compile } from "./criteria"
import { fieldConditionOk, fieldDefFromRow, type FieldCondition, type FieldDef } from "./fields"
import { mayBeIncomplete, passesLate, type LateFacts } from "./members"
import { buildRows, defaultSort, sortRows, storedCell, totalOf } from "./results"
import {
  NO_OWNER,
  type Answer,
  type Clock,
  type Criteria,
  type ExportTable,
  type FolderOption,
  type StoredReport,
  type TagOption,
  type Teammate,
  type Visibility,
} from "./types"

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

// ── Team, tags, folders, fiscal year ────────────────────────────────────────

/** The name rule of lib/org-member-profiles.ts (`toProfile`), kept identical. */
function displayName(user: { email?: string | null; user_metadata?: Record<string, unknown> | null } | null): string {
  const email = user?.email ?? ""
  const name =
    (user?.user_metadata?.full_name as string) ?? (user?.user_metadata?.name as string) ?? email.split("@")[0] ?? "—"
  return String(name).trim() || "—"
}

/** Every member's user id. No auth lookups. */
export async function loadMemberIds(admin: Admin, orgId: string): Promise<Set<string>> {
  const rows = await fetchAllRows<{ user_id: string }>((from, to) =>
    admin
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", orgId)
      .order("user_id")
      .range(from, to)
  )
  return new Set(rows.map((r) => r.user_id))
}

/** The name shown for a member whose auth record could not be read. */
const UNKNOWN_TEAMMATE = "A teammate"

/**
 * Every member of the organisation with a display name, from the same sources
 * as `getOrgAssignees` (membership rows, then each user's auth record). A
 * membership whose login is gone (404) is skipped. When any other auth lookup
 * fails:
 * - `onUnknownName: "throw"` throws. Use it before asking the model: a
 *   teammate whose name is not loaded is a name that cannot be hidden.
 * - `onUnknownName: "placeholder"` keeps the member, named "A teammate", and
 *   logs the error (never the user id or a name), so one failed lookup does
 *   not break a screen that only shows names.
 * The membership query failing throws in both modes.
 */
export async function loadTeam(
  admin: Admin,
  orgId: string,
  opts: { onUnknownName: "throw" | "placeholder" }
): Promise<Teammate[]> {
  const rows = await fetchAllRows<{ user_id: string; created_at: string }>((from, to) =>
    admin
      .from("organization_members")
      .select("user_id, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .order("user_id")
      .range(from, to)
  )
  const seen = new Set<string>()
  const unique = rows.filter((r) => (seen.has(r.user_id) ? false : (seen.add(r.user_id), true)))
  const team = await Promise.all(
    unique.map(async (r): Promise<Teammate | null> => {
      const { data, error } = await admin.auth.admin.getUserById(r.user_id)
      // A membership left behind by a deleted login has no name to hide and no one to share with.
      if (error && error.status === 404) return null
      if (error) {
        if (opts.onUnknownName === "throw") throw new Error(error.message)
        console.error("[reports-v2] teammate name lookup failed", error.message)
        return { userId: r.user_id, name: UNKNOWN_TEAMMATE }
      }
      return { userId: r.user_id, name: displayName(data?.user ?? null) }
    })
  )
  return team.filter((t): t is Teammate => t !== null)
}

/**
 * Every distinct, non-empty town and state on the organisation's donors, as
 * stored. Words of these are never hidden as parts of donor names, so "who
 * lives in Austin" keeps Austin even with a donor called Austin Reed.
 */
/**
 * What a question's names are checked against, beyond `display_name` (which
 * the chat redactor already has): the words of every donor's first name, last
 * name and household greeting, and every town and state, whose words are never
 * hidden. Distinct, non-empty, raw.
 */
export async function loadDonorWordSources(
  admin: Admin,
  orgId: string
): Promise<{ nameParts: string[]; places: string[] }> {
  const rows = await fetchAllRows<{
    first_name: string | null
    last_name: string | null
    household_greeting: string | null
    city: string | null
    state: string | null
  }>((from, to) =>
    admin
      .from("donors")
      .select("first_name, last_name, household_greeting, city, state")
      .eq("org_id", orgId)
      .order("id")
      .range(from, to)
  )
  const nameParts = new Set<string>()
  const places = new Set<string>()
  const keep = (into: Set<string>, value: string | null) => {
    if (typeof value === "string" && value.trim() !== "") into.add(value)
  }
  for (const r of rows) {
    keep(nameParts, r.first_name)
    keep(nameParts, r.last_name)
    keep(nameParts, r.household_greeting)
    keep(places, r.city)
    keep(places, r.state)
  }
  return { nameParts: [...nameParts], places: [...places] }
}

export async function loadTags(admin: Admin, orgId: string): Promise<TagOption[]> {
  const rows = await fetchAllRows<{ id: string; name: string | null }>((from, to) =>
    admin.from("tags").select("id, name").eq("organization_id", orgId).order("name").order("id").range(from, to)
  )
  return rows.map((r) => ({ id: r.id, name: r.name ?? "" }))
}

/**
 * The organisation's own fields, in the order `loadCustomFieldLabels` (lib/catalogue/loaders.ts)
 * lists them. A row of a type the conditions cannot use is left out.
 */
export async function loadFieldDefs(admin: Admin, orgId: string): Promise<FieldDef[]> {
  type Row = { id: string; key: string; label: string; field_type: string; options: unknown }
  const rows = await fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("custom_field_definitions")
        .select("id, key, label, field_type, options")
        .eq("org_id", orgId)
        .order("sort_order")
        .order("created_at")
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  return rows.map(fieldDefFromRow).filter((d): d is FieldDef => d !== null)
}

/** Every donor's `custom_fields`, by donor id. Only read when there is a field condition. */
export async function loadFieldAnswers(admin: Admin, orgId: string): Promise<Map<string, Record<string, unknown>>> {
  type Row = { id: string; custom_fields: unknown }
  const rows = await fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("donors")
        .select("id, custom_fields")
        .eq("org_id", orgId)
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  const out = new Map<string, Record<string, unknown>>()
  for (const r of rows) {
    const v = r.custom_fields
    out.set(r.id, v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
  }
  return out
}

const byId = (defs: FieldDef[]): Map<string, FieldDef> => new Map(defs.map((d) => [d.id, d]))

export async function loadFolders(admin: Admin, orgId: string): Promise<FolderOption[]> {
  const rows = await fetchAllRows<{ id: string; name: string }>((from, to) =>
    admin
      .from("report_folders")
      .select("id, name")
      .eq("organization_id", orgId)
      .order("name")
      .order("id")
      .range(from, to)
  )
  return rows.map((r) => ({ id: r.id, name: r.name }))
}

/**
 * Whether the conditions name only this organisation's tags, members and fields, and every
 * field condition can still be checked (its field is the organisation's own, of the same kind,
 * still offering every named choice). Reads only what they name: nothing when there is no tag,
 * no owner and no field.
 */
export async function namesOnlyOwnOrg(admin: Admin, orgId: string, criteria: Criteria): Promise<boolean> {
  const needsTags = criteria.conditions.some((c) => c.kind === "tagged")
  const needsMembers = criteria.conditions.some((c) => c.kind === "owner" && c.who !== NO_OWNER)
  const fieldConditions = criteria.conditions.filter((c): c is FieldCondition => c.kind === "field")
  const [tags, members, defs] = await Promise.all([
    needsTags ? loadTags(admin, orgId) : Promise.resolve<TagOption[]>([]),
    needsMembers ? loadMemberIds(admin, orgId) : Promise.resolve(new Set<string>()),
    fieldConditions.length > 0 ? loadFieldDefs(admin, orgId) : Promise.resolve<FieldDef[]>([]),
  ])
  const fieldDefs = byId(defs)
  if (!fieldConditions.every((c) => fieldConditionOk(c, fieldDefs))) return false
  return belongsToOrg(criteria, new Set(tags.map((t) => t.id)), members)
}

/** 1 to 12; 1 when not set. Reads the organisation's own row. */
export async function loadFiscalStart(admin: Admin, orgId: string): Promise<number> {
  return loadFiscalStartMonth(admin, orgId)
}

// ── Stored reports ──────────────────────────────────────────────────────────

/**
 * Never `content` or the whole `filter_criteria`: older rows keep a
 * multi-megabyte table inside. Named paths of it only.
 */
const STORED_COLUMNS =
  "id, title, type, created_at, created_by_user_id, visibility, folder_id, " +
  "source:filter_criteria->>reportSource, filters:filter_criteria->filters, " +
  "v2:filter_criteria->v2, selectedColumns:filter_criteria->selectedColumns, " +
  "listColumns:filter_criteria->listColumns"

type StoredDbRow = {
  id: string
  title: string
  type: string | null
  created_at: string
  created_by_user_id: string | null
  visibility: string | null
  folder_id: string | null
  source: string | null
  filters: unknown
  v2: unknown
  selectedColumns: unknown
  listColumns: unknown
}

/**
 * The column is `text`, default 'shared'. Anything that is not one of the
 * three known values is read as "private": shown only to its maker (or to
 * everyone when it has none), never wider than the existing routes show it.
 */
function toVisibility(v: string | null): Visibility {
  return v === "shared" || v === "specific" || v === "private" ? v : "private"
}

function toStored(r: StoredDbRow): StoredReport {
  return {
    id: r.id,
    title: r.title,
    type: r.type,
    createdAt: r.created_at,
    createdBy: r.created_by_user_id,
    visibility: toVisibility(r.visibility),
    folderId: r.folder_id,
    source: typeof r.source === "string" ? r.source : null,
    filters: r.filters ?? null,
    v2: r.v2 ?? null,
    selectedColumns: r.selectedColumns ?? null,
    listColumns: r.listColumns ?? null,
  }
}

/** Every report of the organisation, newest first then id. Visibility is the caller's check. */
export async function listStoredReports(admin: Admin, orgId: string): Promise<StoredReport[]> {
  const rows = await fetchAllRows<StoredDbRow>(
    (from, to) =>
      admin
        .from("saved_reports")
        .select(STORED_COLUMNS)
        .eq("organization_id", orgId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<StoredDbRow>
  )
  return rows.map(toStored)
}

/** One report, pinned by id AND organisation; null when there is none. */
export async function loadStoredReport(admin: Admin, orgId: string, reportId: string): Promise<StoredReport | null> {
  const { data, error } = await admin
    .from("saved_reports")
    .select(STORED_COLUMNS)
    .eq("id", reportId)
    .eq("organization_id", orgId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toStored(data as unknown as StoredDbRow) : null
}

/** Report id → the user ids it is shared with. Scoped through the report's organisation. */
export async function loadShares(admin: Admin, orgId: string, reportIds?: string[]): Promise<Map<string, string[]>> {
  type Row = { report_id: string; user_id: string }
  const base = () =>
    admin
      .from("report_shares")
      .select("report_id, user_id, saved_reports!inner(organization_id)")
      .eq("saved_reports.organization_id", orgId)

  let rows: Row[]
  if (reportIds === undefined) {
    rows = await fetchAllRows<Row>(
      (from, to) => base().order("id").range(from, to) as unknown as PageResult<Row>
    )
  } else if (reportIds.length === 0) {
    rows = []
  } else {
    rows = await fetchAllByIds<Row>(
      reportIds,
      (ids, from, to) => base().in("report_id", ids).order("id").range(from, to) as unknown as PageResult<Row>
    )
  }

  const out = new Map<string, string[]>()
  for (const r of rows) {
    const list = out.get(r.report_id)
    if (list) {
      if (!list.includes(r.user_id)) list.push(r.user_id)
    } else {
      out.set(r.report_id, [r.user_id])
    }
  }
  return out
}

// ── Running conditions ──────────────────────────────────────────────────────

const toCents = (amount: unknown): number => {
  const n = Number(amount)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

/** Each donor's gifts dated from `from` to `to`, both included (refunds are negative), in dollars. */
async function loadWindowSums(admin: Admin, orgId: string, from: string, to: string): Promise<Map<string, number>> {
  type Row = { id: string; donor_id: string | null; amount: unknown }
  const rows = await fetchAllRows<Row>(
    (start, end) =>
      admin
        .from("donations")
        .select("id, donor_id, amount")
        .eq("org_id", orgId)
        .gte("date", from)
        .lte("date", to)
        .order("id")
        .range(start, end) as unknown as PageResult<Row>
  )
  const cents = new Map<string, number>()
  for (const r of rows) {
    if (!r.donor_id) continue
    cents.set(r.donor_id, (cents.get(r.donor_id) ?? 0) + toCents(r.amount))
  }
  const out = new Map<string, number>()
  for (const [id, c] of cents) out.set(id, c / 100)
  return out
}

type Run = {
  answer: Answer
  /** The engine's rows by donor id, with the requested columns; empty when no columns were asked for. */
  columnRows: Map<string, Record<string, unknown>>
}

/**
 * The one place a report is worked out. With `columns`, the same engine call
 * that picks the people also reads those columns, so an export runs the
 * conditions once.
 */
async function run(
  admin: Admin,
  orgId: string,
  args: { criteria: Criteria; clock: Clock; touchpointMeter: boolean; columns: string[] }
): Promise<Run> {
  const { criteria, clock, touchpointMeter, columns } = args
  const compiled = compile(criteria, clock)
  const engineNeeded = compiled.filters.length > 0
  const wantColumns = columns.length > 0

  const needsFields = compiled.fields.length > 0
  const [engine, index, fieldDefs, fieldAnswers] = await Promise.all([
    engineNeeded || wantColumns
      ? runFilterQuery({ orgId, filters: compiled.filters, selectedColumns: columns, allowEmpty: true })
      : Promise.resolve(null),
    loadIndex(admin, orgId),
    needsFields ? loadFieldDefs(admin, orgId) : Promise.resolve<FieldDef[]>([]),
    needsFields ? loadFieldAnswers(admin, orgId) : Promise.resolve(null),
  ])

  const matchedIds: string[] = engineNeeded
    ? (engine?.rows ?? []).map((r) => r.id).filter((id): id is string => typeof id === "string")
    : index.map((r) => r.id)

  // Identical windows are read once.
  const byKey = new Map<string, Promise<Map<string, number>>>()
  const windowSums = await Promise.all(
    compiled.windows.map((w) => {
      const key = `${w.from}|${w.to}`
      let p = byKey.get(key)
      if (!p) {
        p = loadWindowSums(admin, orgId, w.from, w.to)
        byKey.set(key, p)
      }
      return p
    })
  )

  const [monthly, fills] = await Promise.all([
    compiled.monthlyMissed ? loadMonthlyStopped(admin, orgId, index, clock.today) : Promise.resolve(null),
    touchpointMeter ? listMeterFills(admin, orgId, { minFill: 1 }) : Promise.resolve([]),
  ])
  const readyIds = new Set(fills.filter((f) => f.ready).map((f) => f.donorId))

  const rows = sortRows(
    buildRows({
      matchedIds,
      index,
      compiled,
      windowSums,
      readyIds,
      monthlyMissedIds: monthly === null ? null : new Set(monthly),
      fieldDefs: byId(fieldDefs),
      fieldAnswers,
    }),
    defaultSort(compiled.windows.length > 0)
  )

  const first = compiled.windows[0]
  const answer: Answer = {
    criteria,
    rows,
    window: first ? { from: first.from, to: first.to } : null,
    total: totalOf(rows),
    // Without engine filters nothing is cut: every donor in the index is read.
    mayBeIncomplete: mayBeIncomplete({
      engineNeeded,
      orgCount: index.length,
      narrowsLate: compiled.narrowsLate,
      matched: matchedIds.length,
    }),
    today: clock.today,
  }

  const columnRows = new Map<string, Record<string, unknown>>()
  if (wantColumns) {
    for (const r of engine?.rows ?? []) if (typeof r.id === "string") columnRows.set(r.id, r)
    // With no engine filters the engine still stops at MAX_ROWS donors; read the rest directly.
    const missing = rows.map((r) => r.id).filter((id) => !columnRows.has(id))
    if (missing.length > 0) {
      for (const r of await loadDonorColumns(admin, orgId, missing, columns)) columnRows.set(r.id as string, r)
    }
  }
  return { answer, columnRows }
}

// ── Who is on a list (ids only) ─────────────────────────────────────────────

/** The organisation's donor ids, optionally only those one person (or no one) looks after. */
async function loadDonorIds(admin: Admin, orgId: string, owner: string | null): Promise<string[]> {
  type Row = { id: string }
  const rows = await fetchAllRows<Row>((start, end) => {
    let query = admin.from("donors").select("id").eq("org_id", orgId)
    if (owner !== null) query = owner === NO_OWNER ? query.is("assigned_to", null) : query.eq("assigned_to", owner)
    return query.order("id").range(start, end) as unknown as PageResult<Row>
  })
  return rows.map((r) => r.id)
}

async function countDonors(admin: Admin, orgId: string): Promise<number> {
  const { count, error } = await admin.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
  if (error || count === null) throw new Error(error?.message ?? "The donor count could not be read.")
  return count
}

/**
 * The people a list holds, as ids: the same rule as `run()` (the engine's cut, then
 * `passesLate`), reading only what the conditions need and never building rows. The Donors
 * screen joins the ids to the people it already has.
 */
export async function runMembers(
  admin: Admin,
  orgId: string,
  a: { criteria: Criteria; clock: Clock }
): Promise<{ donorIds: string[]; mayBeIncomplete: boolean }> {
  const compiled = compile(a.criteria, a.clock)
  const engineNeeded = compiled.filters.length > 0
  const owner = compiled.owner

  // Identical windows are read once.
  const byKey = new Map<string, Promise<Map<string, number>>>()
  const sums = compiled.windows.map((w) => {
    const key = `${w.from}|${w.to}`
    let p = byKey.get(key)
    if (!p) {
      p = loadWindowSums(admin, orgId, w.from, w.to)
      byKey.set(key, p)
    }
    return p
  })

  const needsFields = compiled.fields.length > 0
  const [engine, orgCount, ownerIds, index, windowSums, fieldDefs, fieldAnswers] = await Promise.all([
    engineNeeded
      ? runFilterQuery({ orgId, filters: compiled.filters, selectedColumns: [], allowEmpty: true })
      : Promise.resolve(null),
    // Only the "may be incomplete" flag needs the size of the organisation, and only after an engine cut.
    engineNeeded ? countDonors(admin, orgId) : Promise.resolve(0),
    owner !== null ? loadDonorIds(admin, orgId, owner) : Promise.resolve(null),
    compiled.monthlyMissed ? loadIndex(admin, orgId) : Promise.resolve(null),
    Promise.all(sums),
    needsFields ? loadFieldDefs(admin, orgId) : Promise.resolve<FieldDef[]>([]),
    needsFields ? loadFieldAnswers(admin, orgId) : Promise.resolve(null),
  ])
  const monthly = index === null ? null : new Set(await loadMonthlyStopped(admin, orgId, index, a.clock.today))

  let candidates: string[]
  if (engine !== null) {
    candidates = engine.rows.map((r) => r.id).filter((id): id is string => typeof id === "string")
  } else if (ownerIds !== null) {
    candidates = ownerIds
  } else if (index !== null) {
    candidates = index.map((r) => r.id)
  } else {
    candidates = await loadDonorIds(admin, orgId, null)
  }
  const matched = candidates.length

  const owned = ownerIds === null ? null : new Set(ownerIds)
  const facts: LateFacts = {
    windowSums,
    ownerMatches: (id) => owned !== null && owned.has(id),
    monthlyMissedIds: monthly,
    fieldDefs: byId(fieldDefs),
    fieldAnswers,
  }
  return {
    donorIds: candidates.filter((id) => passesLate(id, compiled, facts)),
    mayBeIncomplete: mayBeIncomplete({ engineNeeded, orgCount, narrowsLate: compiled.narrowsLate, matched }),
  }
}

/** The export columns' database fields for these donors, filtered by the organisation. */
async function loadDonorColumns(
  admin: Admin,
  orgId: string,
  donorIds: string[],
  columns: string[]
): Promise<Array<Record<string, unknown>>> {
  const fields = new Set<string>(["id"])
  for (const c of columns) for (const f of REPORT_COLUMN_CONFIG[c]?.dbColumns ?? []) fields.add(f)
  return fetchAllByIds<Record<string, unknown>>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("donors")
        .select([...fields].join(","))
        .eq("org_id", orgId)
        .in("id", ids)
        .order("id")
        .range(from, to) as unknown as PageResult<Record<string, unknown>>
  )
}

/** A cell as v1's generate route writes it before quoting: null is empty, anything else its text. */
const cellText = (value: unknown): string => (value == null ? "" : String(value))

function tableOf(answer: Answer, columnRows: Map<string, Record<string, unknown>>, columns: string[]): ExportTable {
  const headers = columns.map((id) => REPORT_COLUMN_CONFIG[id]?.label ?? id)
  const rows = answer.rows.map((row) => {
    const raw = columnRows.get(row.id) ?? { id: row.id }
    const out = mapRowToOutputColumns(raw, columns)
    return columns.map((id) => cellText(out[id]))
  })
  return { headers, rows }
}

export async function runCriteria(
  admin: Admin,
  orgId: string,
  args: { criteria: Criteria; clock: Clock; touchpointMeter: boolean }
): Promise<Answer> {
  return (await run(admin, orgId, { ...args, columns: [] })).answer
}

/** The answer and its table in one run (used when saving, so the conditions run once). */
export async function runWithTable(
  admin: Admin,
  orgId: string,
  args: { criteria: Criteria; clock: Clock; columns: string[]; touchpointMeter: boolean }
): Promise<{ answer: Answer; table: ExportTable }> {
  const { answer, columnRows } = await run(admin, orgId, args)
  return { answer, table: tableOf(answer, columnRows, args.columns) }
}

/** The people `runCriteria` returns, in the same order, with the chosen columns as text. */
export async function exportTable(
  admin: Admin,
  orgId: string,
  args: { criteria: Criteria; clock: Clock; columns: string[]; touchpointMeter: boolean }
): Promise<ExportTable> {
  return (await runWithTable(admin, orgId, args)).table
}

/**
 * The stored CSV copy the phone app and the v1 screen read: v1's `csvCell`
 * quoting and "\n" between lines, as the generate route and Scout's chat tool
 * write it, plus `storedCell`'s formula guard, because v1's download saves
 * this copy to a file as is.
 */
export function contentCsv(table: ExportTable): string {
  const cell = (value: string) => csvCell(storedCell(value))
  return [table.headers.map(cell).join(","), ...table.rows.map((r) => r.map(cell).join(","))].join("\n")
}

// ── Writes ──────────────────────────────────────────────────────────────────

/** A new report, private to its maker. Same columns as Scout's `create_custom_report`. */
export async function insertReport(
  admin: Admin,
  orgId: string,
  args: {
    userId: string
    title: string
    filterCriteria: Record<string, unknown>
    content: string
    rowCount: number
    summary: string
  }
): Promise<StoredReport> {
  const { data, error } = await admin
    .from("saved_reports")
    .insert({
      organization_id: orgId,
      title: args.title,
      type: "CSV",
      content: args.content,
      query: "",
      summary: args.summary,
      records_count: args.rowCount,
      visibility: "private",
      created_by_user_id: args.userId,
      filter_criteria: args.filterCriteria as Json,
    })
    .select(STORED_COLUMNS)
    .single()
  if (error) throw new Error(error.message)
  if (!data) throw new Error("insert returned no row")
  return toStored(data as unknown as StoredDbRow)
}

/**
 * Pinned by id, organisation AND the maker the caller checked (`createdBy`, or
 * no maker on record), so a report whose maker changed after that check is not
 * written; null when no row matched. Title, maker and visibility are left as they are.
 */
export async function updateReport(
  admin: Admin,
  orgId: string,
  reportId: string,
  createdBy: string | null,
  args: { filterCriteria: Record<string, unknown>; content: string; rowCount: number; summary: string }
): Promise<StoredReport | null> {
  const base = admin
    .from("saved_reports")
    .update({
      content: args.content,
      summary: args.summary,
      records_count: args.rowCount,
      filter_criteria: args.filterCriteria as Json,
    })
    .eq("id", reportId)
    .eq("organization_id", orgId)
  const pinned = createdBy === null ? base.is("created_by_user_id", null) : base.eq("created_by_user_id", createdBy)
  const { data, error } = await pinned.select(STORED_COLUMNS).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toStored(data as unknown as StoredDbRow) : null
}
