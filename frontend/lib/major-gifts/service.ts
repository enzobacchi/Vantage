import { loadIndex } from "@/lib/donors-list/service"
import type { IndexRow } from "@/lib/donors-list/types"
import { toDay, touchpointLabel, UNNAMED_DONOR } from "@/lib/home/derive"
import { loadWeekTouchpoints } from "@/lib/home/service"
import { localDate } from "@/lib/home/week"
import type { TouchpointKind } from "@/lib/meter/rules"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { ASK_STATUSES, closedOnOf, inWindow, isOpenStatus } from "./asks"
import { readyDetail } from "./readiness"
import { DEFAULT_RULES, parseRulesRow, reasonsFor } from "./rules"
import type {
  AskRow,
  AskStatus,
  CycleTouchpoint,
  FiscalYearWindow,
  LastTouch,
  MajorGiftRules,
  PersonMeter,
  PersonRow,
  ReadyDetail,
} from "./types"

/**
 * Reads (and the one settings write) for the Experience v2 Major gifts page.
 * Server-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `donors`, `donations`, `interactions`, `donor_meters` and
 * `org_major_gift_rules` by `org_id`; `organizations` by `id`; `opportunities`
 * by `organization_id` AND, through the donor join, `donors.org_id`;
 * `interactions` read for the week and the fallback also through
 * `donors!inner(org_id)`. The three database functions
 * (`donor_meter_fills`, `major_gift_amount_donors`, `donor_last_touchpoints`)
 * take the organisation as `p_org_id` and filter by it inside. Lists are read
 * whole with `fetchAllRows` / `fetchAllByIds`. Every function throws on a
 * database error rather than returning a partial result. Whether the feature
 * is on, and who may save the rules, are the caller's checks
 * (app/actions/major-gifts.ts). Nothing here creates a meter row.
 */

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

type DbError = { message: string; code?: string | null }

/** Ids per `.in()` request or database-function call. */
const ID_CHUNK = 200

/** Most full meters whose current cycle is read for the Ready card's line. */
const READY_DETAIL_CEILING = 100

/** A meter row's first cycle starts here (lib/meter/service.ts); it means "no ask recorded yet". */
const FIRST_CYCLE_START_MS = 0

const TABLE_MISSING = new Set(["42P01", "PGRST205"])
const FUNCTION_MISSING = new Set(["42883", "PGRST202"])

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

// ── The setting ─────────────────────────────────────────────────────────────

/** The organisation's rules; the defaults when it has no row or the table does not exist yet. */
export async function loadRules(admin: Admin, orgId: string): Promise<MajorGiftRules> {
  const { data, error } = await admin
    .from("org_major_gift_rules")
    .select("include_working, include_assigned, include_amount, amount, amount_measure")
    .eq("org_id", orgId)
    .maybeSingle()
  if (error) {
    if (TABLE_MISSING.has((error as DbError).code ?? "")) return DEFAULT_RULES
    throw new Error(error.message)
  }
  return data ? parseRulesRow(data) : DEFAULT_RULES
}

export async function saveRulesRow(admin: Admin, orgId: string, userId: string, rules: MajorGiftRules): Promise<void> {
  const { error } = await admin.from("org_major_gift_rules").upsert(
    {
      org_id: orgId,
      include_working: rules.includeWorking,
      include_assigned: rules.includeAssigned,
      include_amount: rules.includeAmount,
      amount: rules.amount ?? null,
      amount_measure: rules.amountMeasure,
      updated_by: userId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "org_id" }
  )
  if (error) throw new Error(error.message)
}

/** The month the organisation's fiscal year starts (1 to 12); 1 when it is not set. */
export async function loadFiscalStartMonth(admin: Admin, orgId: string): Promise<number> {
  const { data, error } = await admin
    .from("organizations")
    .select("fiscal_year_start_month")
    .eq("id", orgId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const month = Number((data as { fiscal_year_start_month?: unknown } | null)?.fiscal_year_start_month)
  return Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1
}

/** Donors meeting "givers over an amount"; empty when that rule is off. */
export async function loadAmountDonorIds(admin: Admin, orgId: string, rules: MajorGiftRules): Promise<Set<string>> {
  if (!rules.includeAmount || rules.amount === null) return new Set()
  const amount = rules.amount
  const rows = await fetchAllRows<{ donor_id: string }>((from, to) =>
    admin
      .rpc("major_gift_amount_donors", {
        p_org_id: orgId,
        p_measure: rules.amountMeasure,
        p_amount: amount,
      })
      .order("donor_id")
      .range(from, to)
  )
  return new Set(rows.map((r) => r.donor_id))
}

// ── Meters ──────────────────────────────────────────────────────────────────

type MeterFillRow = {
  donor_id: string
  capacity: number
  fill: number
  capacity_source: string | null
  cycle_started_at: string | null
}

function toPersonMeter(r: MeterFillRow): PersonMeter {
  const started = r.cycle_started_at
  return {
    fill: num(r.fill),
    capacity: num(r.capacity),
    manual: r.capacity_source === "manual",
    cycleStartedAt: started && Date.parse(started) !== FIRST_CYCLE_START_MS ? started : null,
  }
}

/**
 * Meters from `donor_meter_fills`, by donor id. Read-only: covers donors with
 * no meter row (suggested size, every point counts) without creating one.
 */
export async function loadMeters(
  admin: Admin,
  orgId: string,
  opts: { minFill?: number; donorIds?: string[] }
): Promise<Record<string, PersonMeter>> {
  const fetchPage = (donorIds: string[] | null) =>
    fetchAllRows<MeterFillRow>((from, to) =>
      admin
        .rpc("donor_meter_fills", {
          p_org_id: orgId,
          p_donor_ids: donorIds,
          p_min_fill: opts.minFill ?? 0,
        })
        .order("donor_id")
        .range(from, to)
    )

  let rows: MeterFillRow[]
  if (opts.donorIds === undefined) {
    rows = await fetchPage(null)
  } else {
    const ids = [...new Set(opts.donorIds)]
    if (ids.length === 0) return {}
    rows = []
    for (const chunk of chunks(ids, ID_CHUNK)) rows.push(...(await fetchPage(chunk)))
  }
  return Object.fromEntries(rows.map((r) => [r.donor_id, toPersonMeter(r)]))
}

/** Donors whose meter size someone set by hand. */
export async function loadManualMeterIds(admin: Admin, orgId: string): Promise<string[]> {
  const rows = await fetchAllRows<{ donor_id: string }>((from, to) =>
    admin
      .from("donor_meters")
      .select("donor_id")
      .eq("org_id", orgId)
      .eq("capacity_source", "manual")
      .order("donor_id")
      .range(from, to)
  )
  return rows.map((r) => r.donor_id)
}

// ── Asks ────────────────────────────────────────────────────────────────────

const isAskStatus = (v: unknown): v is AskStatus =>
  typeof v === "string" && (ASK_STATUSES as readonly string[]).includes(v)

/**
 * Every open ask of the organisation, and the closed asks that count in the
 * given fiscal year, newest first. `select("*", …)` so it works before the
 * `closed_at` column exists.
 */
export async function loadAsks(
  admin: Admin,
  orgId: string,
  opts: { fiscalYear: FiscalYearWindow; timeZone: string }
): Promise<AskRow[]> {
  type Row = {
    id: string
    donor_id: string
    title: string | null
    amount: unknown
    status: string
    expected_date: string | null
    created_at: string
    closed_at?: string | null
    donors: { display_name: string | null; assigned_to: string | null } | null
  }
  const rows = await fetchAllRows<Row>(
    (from, to) =>
      admin
        .from("opportunities")
        .select("*, donors!inner(display_name, assigned_to, org_id)")
        .eq("organization_id", orgId)
        .eq("donors.org_id", orgId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )

  const asks: AskRow[] = []
  for (const r of rows) {
    if (!isAskStatus(r.status)) continue
    const expectedDate = toDay(r.expected_date)
    const closedOn = closedOnOf(
      { status: r.status, closedAt: r.closed_at ?? null, expectedDate, createdAt: r.created_at },
      opts.timeZone
    )
    if (!isOpenStatus(r.status) && !inWindow(closedOn, opts.fiscalYear)) continue
    asks.push({
      id: r.id,
      donorId: r.donor_id,
      donorName: r.donors?.display_name?.trim() || UNNAMED_DONOR,
      ownerId: r.donors?.assigned_to ?? null,
      title: r.title?.trim() || "Opportunity",
      amount: num(r.amount),
      status: r.status,
      expectedDate,
      closedOn,
    })
  }
  return asks
}

// ── Last touchpoint ─────────────────────────────────────────────────────────

type LastTouchRow = { donor_id: string; type: string; touchpoint_type: string | null; date: string }

/** Fallback before `donor_last_touchpoints` exists: the same filters, reduced in JS. */
async function lastTouchRowsFromTable(admin: Admin, orgId: string, donorIds: readonly string[]): Promise<LastTouchRow[]> {
  const now = new Date().toISOString()
  const rows = await fetchAllByIds<LastTouchRow>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("interactions")
        .select("donor_id, type, touchpoint_type, date, donors!inner(org_id)")
        .eq("org_id", orgId)
        .eq("donors.org_id", orgId)
        .in("donor_id", ids)
        .neq("type", "task")
        .or("touchpoint_type.is.null,touchpoint_type.not.in.(bulk_email,receipt)")
        .not("date", "is", null)
        .lte("date", now)
        .order("donor_id")
        .order("date", { ascending: false })
        .order("id")
        .range(from, to) as unknown as PageResult<LastTouchRow>,
    ID_CHUNK
  )
  const latest = new Map<string, LastTouchRow>()
  for (const r of rows) {
    const seen = latest.get(r.donor_id)
    if (!seen || Date.parse(r.date) > Date.parse(seen.date)) latest.set(r.donor_id, r)
  }
  return [...latest.values()]
}

/** Each donor's last personal touchpoint: not a task, bulk email or receipt, not in the future. */
export async function loadLastTouches(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[],
  kinds: readonly TouchpointKind[],
  timeZone: string
): Promise<Record<string, LastTouch>> {
  const ids = [...new Set(donorIds)]
  if (ids.length === 0) return {}

  let rows: LastTouchRow[] = []
  for (const chunk of chunks(ids, ID_CHUNK)) {
    const { data, error } = await admin.rpc("donor_last_touchpoints", { p_org_id: orgId, p_donor_ids: chunk })
    if (error) {
      if (FUNCTION_MISSING.has((error as DbError).code ?? "")) {
        rows = await lastTouchRowsFromTable(admin, orgId, ids)
        break
      }
      throw new Error(error.message)
    }
    rows.push(...((data ?? []) as LastTouchRow[]))
  }

  const out: Record<string, LastTouch> = {}
  for (const r of rows) {
    if (!r.date || Number.isNaN(Date.parse(r.date))) continue
    out[r.donor_id] = {
      label: touchpointLabel(kinds, r.touchpoint_type, r.type),
      date: localDate(r.date, timeZone),
    }
  }
  return out
}

// ── Names ───────────────────────────────────────────────────────────────────

/** First names of individuals who have one (the donor profile's rule); others are absent. */
export async function loadShortNames(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[]
): Promise<Record<string, string>> {
  if (donorIds.length === 0) return {}
  type Row = { id: string; donor_type: string | null; first_name: string | null }
  const rows = await fetchAllByIds<Row>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("donors")
        .select("id, donor_type, first_name")
        .eq("org_id", orgId)
        .in("id", ids)
        .order("id")
        .range(from, to) as unknown as PageResult<Row>,
    ID_CHUNK
  )
  const out: Record<string, string> = {}
  for (const r of rows) {
    const first = r.first_name?.trim() ?? ""
    // As lib/donor-profile/service.ts: a missing type counts as an individual.
    if ((r.donor_type ?? "individual") === "individual" && first) out[r.id] = first
  }
  return out
}

// ── The current cycle of a full meter ───────────────────────────────────────

/**
 * Interactions logged (`created_at`) at or after each donor's own cycle start,
 * oldest first. At most `READY_DETAIL_CEILING` donors; the caller picks which.
 */
export async function loadCycleTouchpoints(
  admin: Admin,
  orgId: string,
  meters: Record<string, PersonMeter>
): Promise<Record<string, CycleTouchpoint[]>> {
  const entries = Object.entries(meters).slice(0, READY_DETAIL_CEILING)
  if (entries.length === 0) return {}

  const startMs = new Map<string, number>()
  for (const [id, m] of entries) {
    const ms = m.cycleStartedAt ? Date.parse(m.cycleStartedAt) : FIRST_CYCLE_START_MS
    startMs.set(id, Number.isNaN(ms) ? FIRST_CYCLE_START_MS : ms)
  }
  // One read from the earliest start, then each donor keeps only their own cycle.
  const earliest = new Date(Math.min(...startMs.values())).toISOString()

  type Row = { donor_id: string; created_at: string; points: unknown; type: string; touchpoint_type: string | null }
  const rows = await fetchAllByIds<Row>(
    [...startMs.keys()],
    (ids, from, to) =>
      admin
        .from("interactions")
        .select("donor_id, created_at, points, type, touchpoint_type")
        .eq("org_id", orgId)
        .in("donor_id", ids)
        .gte("created_at", earliest)
        .order("created_at")
        .order("id")
        .range(from, to) as unknown as PageResult<Row>,
    ID_CHUNK
  )

  const out: Record<string, CycleTouchpoint[]> = {}
  for (const r of rows) {
    const start = startMs.get(r.donor_id)
    if (start === undefined || Date.parse(r.created_at) < start) continue
    const list = out[r.donor_id] ?? (out[r.donor_id] = [])
    list.push({ createdAt: r.created_at, points: num(r.points), type: r.type, touchpointType: r.touchpoint_type })
  }
  return out
}

// ── This week ───────────────────────────────────────────────────────────────

/** Touchpoints logged this week per team member (user id → count), as Home counts them. */
export async function loadWeekCounts(
  admin: Admin,
  orgId: string,
  opts: { today: string; timeZone: string; people: Record<string, string> }
): Promise<Record<string, number>> {
  const panels = await loadWeekTouchpoints(admin, orgId, opts)
  return Object.fromEntries(panels.map((p) => [p.userId, p.count]))
}

// ── The people on the page ──────────────────────────────────────────────────

const isFull = (m: PersonMeter): boolean => m.capacity > 0 && m.fill >= m.capacity

/**
 * Everyone the organisation's rules put on the page. If only the amount rule
 * cannot be read, everyone else is still returned with `amountRuleFailed`.
 */
export async function loadPeople(
  admin: Admin,
  orgId: string,
  opts: {
    rules: MajorGiftRules
    meterOn: boolean
    today: string
    timeZone: string
    kinds: readonly TouchpointKind[]
    openAskByDonor: Record<string, string>
  }
): Promise<{ rows: PersonRow[]; amountRuleFailed: boolean }> {
  const { rules, meterOn, timeZone, kinds, openAskByDonor } = opts

  const [index, meters, manualIds, amount] = await Promise.all([
    loadIndex(admin, orgId),
    meterOn ? loadMeters(admin, orgId, { minFill: 1 }) : Promise.resolve<Record<string, PersonMeter>>({}),
    meterOn && rules.includeWorking ? loadManualMeterIds(admin, orgId) : Promise.resolve<string[]>([]),
    loadAmountDonorIds(admin, orgId, rules).then(
      (ids) => ({ ok: true as const, ids }),
      (e: unknown) => {
        console.error("[major-gifts] amount rule failed", e)
        return { ok: false as const, ids: new Set<string>() }
      }
    ),
  ])

  const byId = new Map<string, IndexRow>(index.map((r) => [r.id, r]))

  // A size set by hand brings someone in even at 0 points, so read those meters before deciding.
  if (meterOn) {
    const missing = manualIds.filter((id) => byId.has(id) && !(id in meters))
    if (missing.length > 0) Object.assign(meters, await loadMeters(admin, orgId, { donorIds: missing }))
  }

  const candidateIds = new Set<string>()
  for (const r of index) if (r.assignedTo) candidateIds.add(r.id)
  for (const id of Object.keys(meters)) candidateIds.add(id)
  for (const id of manualIds) candidateIds.add(id)
  for (const id of Object.keys(openAskByDonor)) candidateIds.add(id)
  for (const id of amount.ids) candidateIds.add(id)

  const kept: Array<{ row: IndexRow; reasons: PersonRow["reasons"] }> = []
  for (const id of candidateIds) {
    // Not in this organisation's donors: dropped.
    const row = byId.get(id)
    if (!row) continue
    const reasons = reasonsFor(
      {
        id,
        ownerId: row.assignedTo,
        meter: meterOn ? (meters[id] ?? null) : null,
        hasOpenAsk: id in openAskByDonor,
        meetsAmount: amount.ids.has(id),
      },
      rules,
      { meterOn }
    )
    if (reasons.length > 0) kept.push({ row, reasons })
  }
  if (kept.length === 0) return { rows: [], amountRuleFailed: !amount.ok }

  const keptIds = kept.map((k) => k.row.id)

  // Someone with nothing logged still shows 0 of their suggested size.
  if (meterOn) {
    const missing = keptIds.filter((id) => !(id in meters))
    if (missing.length > 0) Object.assign(meters, await loadMeters(admin, orgId, { donorIds: missing }))
  }

  // Full meters in the Ready section's own order (largest first, then by name, then id; see ORDER.ready
  // in rules.ts), so the cap keeps exactly the ones that section shows first.
  const fullMeters: Record<string, PersonMeter> = {}
  if (meterOn) {
    const full = kept
      .flatMap(({ row }) => {
        const m = meters[row.id]
        return m && isFull(m) ? [{ id: row.id, name: row.name, m }] : []
      })
      .sort((a, b) => b.m.capacity - a.m.capacity || a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id))
      .slice(0, READY_DETAIL_CEILING)
    for (const { id, m } of full) fullMeters[id] = m
  }

  const [lastTouches, shortNames, cycles] = await Promise.all([
    loadLastTouches(admin, orgId, keptIds, kinds, timeZone),
    loadShortNames(admin, orgId, keptIds),
    loadCycleTouchpoints(admin, orgId, fullMeters),
  ])

  const rows: PersonRow[] = kept.map(({ row, reasons }) => {
    const meter = meterOn ? (meters[row.id] ?? null) : null
    let ready: ReadyDetail | null = null
    const fullMeter = fullMeters[row.id]
    if (fullMeter) {
      ready = readyDetail({ meter: fullMeter, touchpoints: cycles[row.id] ?? [], kinds, timeZone })
    }
    return {
      id: row.id,
      name: row.name,
      shortName: shortNames[row.id] ?? row.name,
      donorType: row.donorType,
      ownerId: row.assignedTo,
      meter,
      lastTouch: lastTouches[row.id] ?? null,
      lastGift: row.lastGiftDate ? { amount: row.lastGiftAmount, date: row.lastGiftDate } : null,
      reasons,
      openAskId: openAskByDonor[row.id] ?? null,
      ready,
    }
  })
  return { rows, amountRuleFailed: !amount.ok }
}
