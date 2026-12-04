import { PAGE_SIZE } from "@/lib/donors-list/sort"
import { loadGivingPacing } from "@/lib/pacing/service"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { monthlyGiverMonths, monthsEarlier, toUtcDate, twoYearsAgoRange } from "./period"
import { likePattern } from "./query"
import type {
  FundTotal,
  GiftRow,
  GiftsPage,
  GivingOption,
  GivingShell,
  IsoDate,
  MethodTotal,
  MonthlyGivers,
  OptionChoice,
  Pair,
  ResolvedGiftsQuery,
  TrendsPacing,
  TrendsPeriod,
} from "./types"

/**
 * Reads for the Experience v2 Giving screen. Server-only, read-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `donations` and `org_donation_options` by `org_id`, `organizations` by `id`.
 * The giver's name is read through the donor relation and dropped if the
 * joined donor belongs to another organisation; fund, campaign and category
 * names come from this organisation's own options, never through the foreign
 * key. Every database function takes the organisation as `p_org_id` and
 * filters by it inside. Every function throws on a database error rather than
 * returning a partial result; the trends breakdowns return null only when
 * their database function is not installed. Whether the feature is on is the
 * caller's check (app/actions/giving.ts).
 */

type Admin = ReturnType<typeof createAdminClient>

type DbError = { message: string; code?: string } | null

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const numOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

type QbStatus = GiftRow["qbStatus"]

function qbStatusOf(v: unknown): QbStatus {
  return v === "pending" || v === "synced" || v === "failed" ? v : null
}

/** The database function is not installed (PostgREST could not find it, or Postgres has no such function). */
export function isMissingFunction(error: DbError): boolean {
  return error?.code === "PGRST202" || error?.code === "42883"
}

// ── The organisation ────────────────────────────────────────────────────────

export async function loadOrgBasics(
  admin: Admin,
  orgId: string
): Promise<{ fiscalYearStartMonth: number; quickBooksConnected: boolean }> {
  const { data, error } = await admin
    .from("organizations")
    .select("fiscal_year_start_month, qb_realm_id")
    .eq("id", orgId)
    .single()
  if (error) throw new Error(error.message)
  const row = data as { fiscal_year_start_month: unknown; qb_realm_id: string | null } | null
  const month = Number(row?.fiscal_year_start_month)
  return {
    fiscalYearStartMonth: Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1,
    quickBooksConnected: typeof row?.qb_realm_id === "string" && row.qb_realm_id.length > 0,
  }
}

type OptionDbRow = { id: string; type: string; name: string }

/** Every donation option of the organisation, in the order the existing settings use (sort order, then name). */
async function loadOptions(admin: Admin, orgId: string): Promise<OptionDbRow[]> {
  return fetchAllRows<OptionDbRow>((from, to) =>
    admin
      .from("org_donation_options")
      .select("id, type, name")
      .eq("org_id", orgId)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to)
  )
}

/** The signed-in user's own full name from their profile; "" when unknown. */
async function loadViewerName(admin: Admin, userId: string): Promise<string> {
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error || !data?.user) return ""
  const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "")
  const full = text(meta.full_name) || text(meta.name)
  if (full) return full
  return [text(meta.first_name), text(meta.last_name)].filter(Boolean).join(" ")
}

export async function loadGivingShell(
  admin: Admin,
  orgId: string,
  ctx: { today: IsoDate; userId: string }
): Promise<GivingShell> {
  const [basics, options, failed, withStatus, first, viewerName] = await Promise.all([
    loadOrgBasics(admin, orgId),
    loadOptions(admin, orgId),
    admin
      .from("donations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("qb_sync_status", "failed"),
    admin.from("donations").select("id").eq("org_id", orgId).not("qb_sync_status", "is", null).limit(1),
    admin
      .from("donations")
      .select("date")
      .eq("org_id", orgId)
      .not("date", "is", null)
      .order("date", { ascending: true })
      .limit(1),
    loadViewerName(admin, ctx.userId),
  ])
  if (failed.error) throw new Error(failed.error.message)
  if (withStatus.error) throw new Error(withStatus.error.message)
  if (first.error) throw new Error(first.error.message)

  const byType = (type: string): GivingOption[] =>
    options.filter((o) => o.type === type).map((o) => ({ id: o.id, name: o.name }))
  const firstRow = ((first.data ?? []) as Array<{ date: string | null }>)[0]

  return {
    funds: byType("fund"),
    campaigns: byType("campaign"),
    categories: byType("category"),
    showQuickBooks: basics.quickBooksConnected || (withStatus.data ?? []).length > 0,
    failedPushes: failed.count ?? 0,
    firstGiftDate: firstRow?.date ? firstRow.date.slice(0, 10) : null,
    fiscalYearStartMonth: basics.fiscalYearStartMonth,
    today: ctx.today,
    viewerName,
  }
}

// ── All gifts ───────────────────────────────────────────────────────────────

const GIFT_COLUMNS =
  "id, donor_id, amount, date, payment_method, fund_id, campaign_id, category_id, memo, notes, check_number, " +
  "acknowledgment_sent_at, acknowledgment_sent_by, source, qb_sync_status, qb_sync_error"

type DonorEmbed = { display_name: string | null; org_id: string | null }

type GiftDbRow = {
  id: string
  donor_id: string | null
  amount: unknown
  date: string | null
  payment_method: string | null
  fund_id: string | null
  campaign_id: string | null
  category_id: string | null
  memo: string | null
  notes: string | null
  check_number: string | null
  acknowledgment_sent_at: string | null
  acknowledgment_sent_by: string | null
  source: string | null
  qb_sync_status: string | null
  qb_sync_error: string | null
  donors: DonorEmbed | DonorEmbed[] | null
}

function donorNameOf(embed: GiftDbRow["donors"], orgId: string): string | null {
  const donor = Array.isArray(embed) ? embed[0] : embed
  if (!donor || donor.org_id !== orgId) return null
  return donor.display_name
}

function toGiftRow(r: GiftDbRow, orgId: string, names: Map<string, string>): GiftRow {
  const nameFor = (id: string | null) => (id ? (names.get(id) ?? null) : null)
  return {
    id: r.id,
    donorId: r.donor_id,
    donorName: donorNameOf(r.donors, orgId),
    amount: numOrNull(r.amount),
    date: r.date,
    method: r.payment_method ?? "other",
    fundId: r.fund_id,
    fundName: nameFor(r.fund_id),
    campaignId: r.campaign_id,
    campaignName: nameFor(r.campaign_id),
    categoryId: r.category_id,
    categoryName: nameFor(r.category_id),
    memo: r.memo,
    notes: r.notes,
    checkNumber: r.check_number,
    thankedAt: r.acknowledgment_sent_at,
    thankedBy: r.acknowledgment_sent_by,
    source: r.source ?? "manual",
    qbStatus: qbStatusOf(r.qb_sync_status),
    qbError: r.qb_sync_error,
  }
}

type PageQueryResult = { data: unknown[] | null; error: DbError; count: number | null }

export async function loadGiftsPage(
  admin: Admin,
  orgId: string,
  resolved: ResolvedGiftsQuery,
  page: number
): Promise<GiftsPage> {
  const words = resolved.nameWords
  const donorEmbed = words.length > 0 ? "donors!inner(display_name, org_id)" : "donors(display_name, org_id)"

  const optionFilters: Array<[string, OptionChoice]> = [
    ["fund_id", resolved.fund],
    ["campaign_id", resolved.campaign],
    ["category_id", resolved.category],
  ]

  const run = (from: number, to: number): PromiseLike<PageQueryResult> => {
    let q = admin
      .from("donations")
      .select(`${GIFT_COLUMNS}, ${donorEmbed}`, { count: "exact" })
      .eq("org_id", orgId)
    // A name search matches only givers of this organisation, so a gift that
    // points at another organisation's donor can never be found by that name.
    if (words.length > 0) q = q.eq("donors.org_id", orgId)
    for (const word of words) q = q.ilike("donors.display_name", likePattern(word))
    if (resolved.amount !== null) q = q.eq("amount", resolved.amount)
    if (resolved.from) q = q.gte("date", resolved.from)
    if (resolved.to) q = q.lte("date", resolved.to)
    for (const [column, choice] of optionFilters) {
      if (choice === "none") q = q.is(column, null)
      else if (choice !== "any") q = q.eq(column, choice)
    }
    if (resolved.method !== "any") q = q.eq("payment_method", resolved.method)
    if (resolved.thanked === "yes") q = q.not("acknowledgment_sent_at", "is", null)
    if (resolved.thanked === "no") q = q.is("acknowledgment_sent_at", null)
    if (resolved.quickbooks !== "any") q = q.eq("qb_sync_status", resolved.quickbooks)

    switch (resolved.sort) {
      case "date_desc":
      case "date_asc":
        q = q
          .order("date", { ascending: resolved.sort === "date_asc", nullsFirst: false })
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
        break
      case "amount_desc":
      case "amount_asc":
        q = q
          .order("amount", { ascending: resolved.sort === "amount_asc", nullsFirst: false })
          .order("date", { ascending: false, nullsFirst: false })
          .order("id", { ascending: true })
        break
    }
    return q.range(from, to)
  }

  const fetchPage = async (p: number): Promise<PageQueryResult> => run(p * PAGE_SIZE, p * PAGE_SIZE + PAGE_SIZE - 1)

  let current = Number.isInteger(page) && page >= 0 ? page : 0
  const [first, names] = await Promise.all([fetchPage(current), loadOptionNames(admin, orgId)])
  let result = first

  // PostgREST answers an offset past the end with 416 (PGRST103) and no count;
  // otherwise with no rows and the count. Either way, fall back to the last page.
  if (result.error?.code === "PGRST103" || (!result.error && (result.data ?? []).length === 0 && current > 0)) {
    let total = result.count
    if (result.error) {
      const head = await run(0, 0)
      if (head.error) throw new Error(head.error.message)
      total = head.count
    }
    const last = Math.max(0, Math.ceil((total ?? 0) / PAGE_SIZE) - 1)
    if (last !== current) {
      current = last
      result = await fetchPage(current)
    } else if (result.error) {
      current = 0
      result = await fetchPage(0)
    }
  }
  if (result.error) throw new Error(result.error.message)

  const rows = ((result.data ?? []) as GiftDbRow[]).map((r) => toGiftRow(r, orgId, names))
  return { rows, total: result.count ?? rows.length, page: current }
}

/** Option id → name, for this organisation only. */
async function loadOptionNames(admin: Admin, orgId: string): Promise<Map<string, string>> {
  const options = await loadOptions(admin, orgId)
  return new Map(options.map((o) => [o.id, o.name]))
}

export interface FoundGift {
  id: string
  donorId: string | null
  thankedAt: string | null
  qbStatus: QbStatus
}

/** The gifts among `ids` that belong to the organisation. */
export async function findGifts(admin: Admin, orgId: string, ids: readonly string[]): Promise<FoundGift[]> {
  if (ids.length === 0) return []
  const rows = await fetchAllByIds<{
    id: string
    donor_id: string | null
    acknowledgment_sent_at: string | null
    qb_sync_status: string | null
  }>(ids, (chunk, from, to) =>
    admin
      .from("donations")
      .select("id, donor_id, acknowledgment_sent_at, qb_sync_status")
      .eq("org_id", orgId)
      .in("id", chunk)
      .order("id")
      .range(from, to)
  )
  return rows.map((r) => ({
    id: r.id,
    donorId: r.donor_id,
    thankedAt: r.acknowledgment_sent_at,
    qbStatus: qbStatusOf(r.qb_sync_status),
  }))
}

/** True when the option exists in this organisation with that type. */
export async function findOption(
  admin: Admin,
  orgId: string,
  id: string,
  type: "fund" | "campaign" | "category"
): Promise<boolean> {
  const { data, error } = await admin
    .from("org_donation_options")
    .select("id")
    .eq("org_id", orgId)
    .eq("id", id)
    .eq("type", type)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data !== null
}

// ── Trends ──────────────────────────────────────────────────────────────────

/** Amount raised between two dates (inclusive), from `giving_period_metrics`. Mirrors lib/pacing/service.ts. */
async function raisedBetween(admin: Admin, orgId: string, range: { start: IsoDate; end: IsoDate }): Promise<number> {
  const { data, error } = await admin.rpc("giving_period_metrics", {
    p_org_id: orgId,
    p_start: range.start,
    p_end: range.end,
  })
  if (error) throw new Error(error.message)
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
  return num(row?.total)
}

export async function loadTrendsPacing(
  admin: Admin,
  orgId: string,
  period: TrendsPeriod,
  fiscalYearStartMonth: number
): Promise<TrendsPacing> {
  const [pacing, twoYearsAgoToDate] = await Promise.all([
    loadGivingPacing(admin, orgId, toUtcDate(period.asOf)),
    raisedBetween(admin, orgId, twoYearsAgoRange(period, fiscalYearStartMonth)),
  ])
  return { pacing, twoYearsAgoToDate }
}

/** A scalar function's result, or null when the function is not installed. */
async function scalar(
  admin: Admin,
  fn: string,
  args: Record<string, string>
): Promise<number | null> {
  const { data, error } = await admin.rpc(fn, args)
  if (isMissingFunction(error)) return null
  if (error) throw new Error(error.message)
  return num(data)
}

export async function loadNewDonors(admin: Admin, orgId: string, period: TrendsPeriod): Promise<Pair | null> {
  const [value, previous] = await Promise.all([
    scalar(admin, "giving_new_donor_count", { p_org_id: orgId, p_start: period.start, p_end: period.asOf }),
    scalar(admin, "giving_new_donor_count", { p_org_id: orgId, p_start: period.lastStart, p_end: period.lastEnd }),
  ])
  if (value === null || previous === null) return null
  return { value, previous }
}

export async function loadMonthlyGivers(
  admin: Admin,
  orgId: string,
  period: TrendsPeriod
): Promise<MonthlyGivers | null> {
  const months = monthlyGiverMonths(period.asOf)
  const [value, previous] = await Promise.all([
    scalar(admin, "giving_monthly_giver_count", { p_org_id: orgId, p_first_month: months[0] }),
    scalar(admin, "giving_monthly_giver_count", { p_org_id: orgId, p_first_month: monthsEarlier(months[0], 12) }),
  ])
  if (value === null || previous === null) return null
  return { value, previous, months }
}

export async function loadTotalsByMethod(
  admin: Admin,
  orgId: string,
  period: TrendsPeriod
): Promise<MethodTotal[] | null> {
  const { data, error } = await admin.rpc("giving_totals_by_method", {
    p_org_id: orgId,
    p_start: period.start,
    p_end: period.asOf,
  })
  if (isMissingFunction(error)) return null
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<{ payment_method: string | null; total: unknown; gifts: unknown }>
  return rows
    .map((r) => ({ method: r.payment_method ?? "other", total: num(r.total), gifts: num(r.gifts) }))
    .sort((a, b) => b.total - a.total || a.method.localeCompare(b.method))
}

export async function loadTotalsByFund(
  admin: Admin,
  orgId: string,
  period: TrendsPeriod
): Promise<FundTotal[] | null> {
  const { data, error } = await admin.rpc("giving_totals_by_fund", {
    p_org_id: orgId,
    p_start: period.start,
    p_end: period.asOf,
  })
  if (isMissingFunction(error)) return null
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<{ fund_id: string | null; fund_name: string | null; total: unknown; gifts: unknown }>
  return rows
    .map((r) => ({ fundId: r.fund_id, name: r.fund_name, total: num(r.total), gifts: num(r.gifts) }))
    .sort(
      (a, b) =>
        b.total - a.total ||
        (a.name ?? "").localeCompare(b.name ?? "") ||
        (a.fundId ?? "").localeCompare(b.fundId ?? "")
    )
}

export async function hasAnyGift(admin: Admin, orgId: string): Promise<boolean> {
  const { count, error } = await admin
    .from("donations")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
  if (error) throw new Error(error.message)
  return (count ?? 0) > 0
}
