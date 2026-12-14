import { fetchGiftHistory } from "@/lib/home/service"
import { toCents, toDay, UNNAMED_DONOR } from "@/lib/home/derive"
import type { MeterReading } from "@/lib/home/types"
import { addDays, addMonths } from "@/lib/home/week"
import { listMeterFills } from "@/lib/meter/service"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { monthlyCandidateIds, monthlyHistoryFrom, monthlyStoppedIds } from "./slipping"
import type { ExportRow, FirstGift, IndexRow } from "./types"

/**
 * Reads for the Experience v2 donors list. Server-only, read-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `donors` and `donations` by `org_id`, `tags` by `organization_id`, and
 * `donor_tags` (which has no organisation column) through the donor with
 * `donors!inner(org_id)`. The two database functions take the organisation as
 * `p_org_id` and filter by it inside. Every function throws on a database
 * error rather than returning a partial result. Whether the feature is on is
 * the caller's check (app/actions/donors-list.ts).
 */

type Admin = ReturnType<typeof createAdminClient>

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

/** Ids per `.in()` request; keeps request URLs short. */
const ID_CHUNK = 100

const INDEX_COLUMNS =
  "id, display_name, donor_type, city, state, last_donation_date, last_donation_amount, total_lifetime_value, assigned_to"

type IndexDbRow = {
  id: string
  display_name: string | null
  donor_type: string | null
  city: string | null
  state: string | null
  last_donation_date: string | null
  last_donation_amount: unknown
  total_lifetime_value: unknown
  assigned_to: string | null
}

const numOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const nameOf = (displayName: string | null | undefined): string => displayName?.trim() || UNNAMED_DONOR

function toIndexRow(r: IndexDbRow): IndexRow {
  return {
    id: r.id,
    name: nameOf(r.display_name),
    donorType: r.donor_type ?? "individual",
    city: r.city,
    state: r.state,
    lastGiftDate: toDay(r.last_donation_date),
    lastGiftAmount: numOrNull(r.last_donation_amount),
    lifetime: numOrNull(r.total_lifetime_value),
    assignedTo: r.assigned_to,
  }
}

// ── The index ───────────────────────────────────────────────────────────────

/** Every donor of the organisation, light columns only. */
export async function loadIndex(admin: Admin, orgId: string): Promise<IndexRow[]> {
  const rows = await fetchAllRows<IndexDbRow>((from, to) =>
    admin.from("donors").select(INDEX_COLUMNS).eq("org_id", orgId).order("id").range(from, to)
  )
  return rows.map(toIndexRow)
}

/** One donor's index row, or null when the donor is not this organisation's. */
export async function loadIndexRow(admin: Admin, orgId: string, donorId: string): Promise<IndexRow | null> {
  const { data, error } = await admin
    .from("donors")
    .select(INDEX_COLUMNS)
    .eq("id", donorId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toIndexRow(data as IndexDbRow) : null
}

// ── Where they stand ────────────────────────────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/**
 * The `donors` list of `report_acquisition_rate`'s jsonb, by donor id.
 * Entries without a string id or a "YYYY-MM-DD" first gift date are skipped.
 */
export function parseFirstGifts(value: unknown): Record<string, FirstGift> {
  const out: Record<string, FirstGift> = {}
  if (!isRecord(value) || !Array.isArray(value.donors)) return out
  for (const entry of value.donors) {
    if (!isRecord(entry)) continue
    const id = entry.id
    if (typeof id !== "string" || !id) continue
    const date = typeof entry.first_gift_date === "string" ? toDay(entry.first_gift_date) : null
    if (!date) continue
    const raw = entry.first_gift_amount
    const amount = typeof raw === "number" || typeof raw === "string" ? numOrNull(raw) : null
    out[id] = { date, amount }
  }
  return out
}

/** The first day of the "New" window: first gifts in (today − 6 months, today]. */
export function firstGiftWindowStart(today: string): string {
  return addDays(addMonths(today, -6), 1)
}

/** Donors whose first gift on record (any amount) falls in (today − 6 months, today]. */
export async function loadFirstGifts(admin: Admin, orgId: string, today: string): Promise<Record<string, FirstGift>> {
  const { data, error } = await admin.rpc("report_acquisition_rate", {
    p_org_id: orgId,
    p_period_start: firstGiftWindowStart(today),
    p_period_end: today,
  })
  if (error) throw new Error(error.message)
  return parseFirstGifts(data as unknown)
}

/** Donors Home's rule calls a monthly giver who stopped, checked across everyone. */
export async function loadMonthlyStopped(
  admin: Admin,
  orgId: string,
  rows: readonly IndexRow[],
  today: string
): Promise<string[]> {
  const ids = monthlyCandidateIds(rows, today)
  if (ids.length === 0) return []
  const gifts = await fetchGiftHistory(admin, orgId, ids, monthlyHistoryFrom(today))
  const wanted = new Set(ids)
  const donors = rows.filter((r) => wanted.has(r.id)).map((r) => ({ donorId: r.id, name: r.name }))
  return monthlyStoppedIds(donors, gifts, today)
}

/** Meters with at least one point logged, by donor id. */
export async function loadMeters(admin: Admin, orgId: string): Promise<Record<string, MeterReading>> {
  const fills = await listMeterFills(admin, orgId, { minFill: 1 })
  return Object.fromEntries(fills.map((f) => [f.donorId, { fill: f.fill, capacity: f.capacity }]))
}

// ── Given this year ─────────────────────────────────────────────────────────

/** Total of the gifts dated in the calendar year of `today`, summed in cents. */
export function sumCalendarYear(gifts: ReadonlyArray<{ date: string | null; amount: number }>, today: string): number {
  const year = today.slice(0, 4)
  const from = `${year}-01-01`
  const through = `${year}-12-31`
  let cents = 0
  for (const g of gifts) {
    if (!g.date || g.date < from || g.date > through) continue
    cents += toCents(g.amount)
  }
  return cents / 100
}

/**
 * Each requested donor's total for the calendar year of `today`. Every id is
 * in the result; an id outside the organisation gets 0, since the gift read is
 * filtered by the organisation.
 */
export async function loadGivenThisYear(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[],
  today: string
): Promise<Record<string, number>> {
  const gifts = await fetchGiftHistory(admin, orgId, donorIds, `${today.slice(0, 4)}-01-01`)
  const byDonor = new Map<string, Array<{ date: string; amount: number }>>()
  for (const g of gifts) {
    if (!g.donorId) continue
    const list = byDonor.get(g.donorId)
    if (list) list.push(g)
    else byDonor.set(g.donorId, [g])
  }
  return Object.fromEntries(donorIds.map((id) => [id, sumCalendarYear(byDonor.get(id) ?? [], today)]))
}

/**
 * Everyone's total for the calendar year of `today`, for sorting the whole list by Given this year.
 * Reads the same gifts `loadGivenThisYear` does (amount above zero, dated, this organisation) and adds them
 * up the same way, so the order always agrees with the cells. Someone who gave nothing is left out.
 */
export async function loadGivenThisYearAll(admin: Admin, orgId: string, today: string): Promise<Record<string, number>> {
  const year = today.slice(0, 4)
  const rows = await fetchAllRows<{ donor_id: string | null; amount: unknown; date: string | null }>((from, to) =>
    admin
      .from("donations")
      .select("donor_id, amount, date")
      .eq("org_id", orgId)
      .gt("amount", 0)
      .gte("date", `${year}-01-01`)
      .order("id")
      .range(from, to)
  )
  const byDonor = new Map<string, Array<{ date: string | null; amount: number }>>()
  for (const r of rows) {
    if (!r.donor_id) continue
    const gift = { date: toDay(r.date), amount: numOrNull(r.amount) ?? 0 }
    const list = byDonor.get(r.donor_id)
    if (list) list.push(gift)
    else byDonor.set(r.donor_id, [gift])
  }
  const out: Record<string, number> = {}
  for (const [id, gifts] of byDonor) {
    const total = sumCalendarYear(gifts, today)
    if (total > 0) out[id] = total
  }
  return out
}

// ── Tags ────────────────────────────────────────────────────────────────────

/** Ids of every donor carrying the tag; null when the tag is not this organisation's. */
export async function loadTagMembers(admin: Admin, orgId: string, tagId: string): Promise<string[] | null> {
  const { data: tag, error } = await admin
    .from("tags")
    .select("id")
    .eq("id", tagId)
    .eq("organization_id", orgId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!tag) return null

  // donor_tags has no organisation column: scoped through the donor as well.
  const rows = await fetchAllRows<{ donor_id: string }>(
    (from, to) =>
      admin
        .from("donor_tags")
        .select("donor_id, donors!inner(org_id)")
        .eq("tag_id", tagId)
        .eq("donors.org_id", orgId)
        .order("donor_id")
        .range(from, to) as unknown as PageResult<{ donor_id: string }>
  )
  return rows.map((r) => r.donor_id)
}

// ── Export and email ────────────────────────────────────────────────────────

export async function loadExportRows(admin: Admin, orgId: string, donorIds: readonly string[]): Promise<ExportRow[]> {
  if (donorIds.length === 0) return []
  type Row = {
    id: string
    external_id: string | null
    display_name: string | null
    email: string | null
    state: string | null
    billing_address: string | null
    total_lifetime_value: unknown
    last_donation_date: string | null
    last_donation_amount: unknown
    notes: string | null
    custom_fields: unknown
  }
  const rows = await fetchAllByIds<Row>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("donors")
        .select(
          "id, external_id, display_name, email, state, billing_address, total_lifetime_value, last_donation_date, last_donation_amount, notes, custom_fields"
        )
        .eq("org_id", orgId)
        .in("id", ids)
        .order("id")
        .range(from, to) as unknown as PageResult<Row>,
    ID_CHUNK
  )
  return rows.map((r) => ({
    id: r.id,
    externalId: r.external_id,
    name: nameOf(r.display_name),
    email: r.email,
    state: r.state,
    billingAddress: r.billing_address,
    totalLifetimeValue: numOrNull(r.total_lifetime_value),
    lastDonationDate: toDay(r.last_donation_date),
    lastDonationAmount: numOrNull(r.last_donation_amount),
    notes: r.notes,
    customFields: isRecord(r.custom_fields) ? r.custom_fields : {},
  }))
}
