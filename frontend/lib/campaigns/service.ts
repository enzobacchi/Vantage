import { UNNAMED_DONOR } from "@/lib/home/derive"
import { listMeterFills } from "@/lib/meter/service"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds, fetchAllRows } from "@/lib/supabase/fetch-all"

import { isSetupError } from "./errors"
import { priorYearWindow } from "./status"
import { PRIOR_YEAR_PAGE, type Campaign, type DayTotal, type PriorYearList, type PriorYearPerson } from "./types"

/**
 * Reads for the Experience v2 Campaigns screen. Server-only, read-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `org_donation_options` and `donors` by `org_id`, and the three database
 * functions take it as `p_org_id` and filter both the campaign label and the
 * gifts by it. A campaign id is only ever used together with that
 * organisation. Every function throws on a database error rather than
 * returning a partial result, and throws `CampaignsSetupError` when the
 * database change behind the screen (migration 20261207000000) is missing.
 */

type Admin = ReturnType<typeof createAdminClient>

type DbError = { message: string; code?: string }
type PageResult<T> = { data: T[] | null; error: DbError | null }

/** The database change behind the Campaigns screen is not applied. */
export class CampaignsSetupError extends Error {
  constructor(message = "Campaign goals are not set up in the database.") {
    super(message)
    this.name = "CampaignsSetupError"
  }
}

/** Throws `CampaignsSetupError` for a missing column or function; otherwise passes the result on. */
function guard<R extends { error: DbError | null }>(result: R): R {
  if (result.error && isSetupError(result.error)) throw new CampaignsSetupError(result.error.message)
  return result
}

/** One page for `fetchAllRows`, with the setup check applied (fetchAllRows drops the error code). */
async function page<T>(query: PromiseLike<PageResult<T>>): Promise<PageResult<T>> {
  return guard(await query)
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const numOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const dayOrNull = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v.slice(0, 10) : null)

const nameOf = (displayName: string | null | undefined): string => displayName?.trim() || UNNAMED_DONOR

type DonorNameRow = { id: string; display_name: string | null }

/** Names of this organisation's donors among `ids`; ids not in the organisation are absent. */
async function loadDonorNames(admin: Admin, orgId: string, ids: readonly string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map()
  const rows = await fetchAllByIds<DonorNameRow>(ids, (chunk, from, to) =>
    page<DonorNameRow>(
      admin.from("donors").select("id, display_name").eq("org_id", orgId).in("id", chunk).order("id").range(from, to)
    )
  )
  return new Map(rows.map((r) => [r.id, nameOf(r.display_name)]))
}

// ── Every campaign with its totals ──────────────────────────────────────────

type LabelRow = {
  id: string
  name: string
  goal_amount: unknown
  starts_on: string | null
  ends_on: string | null
  sort_order: number
}

type TotalsRow = {
  campaign_id: string
  raised: unknown
  gift_count: unknown
  donor_count: unknown
  largest_amount: unknown
  largest_donor_id: string | null
  largest_date: string | null
  largest_is_anonymous: boolean | null
  first_gift_on: string | null
  last_gift_on: string | null
}

/** Every campaign label of the organisation, with what it has raised inside its own dates. */
export async function loadCampaigns(admin: Admin, orgId: string): Promise<Campaign[]> {
  const [labels, totals] = await Promise.all([
    fetchAllRows<LabelRow>((from, to) =>
      page<LabelRow>(
        admin
          .from("org_donation_options")
          .select("id, name, goal_amount, starts_on, ends_on, sort_order")
          .eq("org_id", orgId)
          .eq("type", "campaign")
          .order("sort_order")
          .order("id")
          .range(from, to)
      )
    ),
    fetchAllRows<TotalsRow>((from, to) =>
      page<TotalsRow>(admin.rpc("campaign_totals", { p_org_id: orgId }).order("campaign_id").range(from, to))
    ),
  ])

  const byCampaign = new Map(totals.map((t) => [t.campaign_id, t]))
  const donorIds = totals
    .filter((t) => t.largest_is_anonymous !== true && t.largest_donor_id)
    .map((t) => t.largest_donor_id as string)
  const names = await loadDonorNames(admin, orgId, donorIds)

  return labels.map((label): Campaign => {
    const t = byCampaign.get(label.id)
    const largestAmount = t ? numOrNull(t.largest_amount) : null
    let largest: Campaign["largest"] = null
    // A campaign holding only refunds has no largest gift to show.
    if (t && largestAmount !== null && largestAmount > 0) {
      const anonymous = t.largest_is_anonymous === true
      const found = !anonymous && t.largest_donor_id ? names.get(t.largest_donor_id) : undefined
      largest = {
        amount: largestAmount,
        date: dayOrNull(t.largest_date),
        donorId: found !== undefined ? (t.largest_donor_id as string) : null,
        donorName: found ?? null,
        anonymous,
      }
    }
    return {
      id: label.id,
      name: label.name,
      goal: numOrNull(label.goal_amount),
      startsOn: dayOrNull(label.starts_on),
      endsOn: dayOrNull(label.ends_on),
      raised: t ? num(t.raised) : 0,
      gifts: t ? num(t.gift_count) : 0,
      people: t ? num(t.donor_count) : 0,
      largest,
      firstGiftOn: t ? dayOrNull(t.first_gift_on) : null,
      lastGiftOn: t ? dayOrNull(t.last_gift_on) : null,
    }
  })
}

// ── One campaign ────────────────────────────────────────────────────────────

export type CampaignLabel = {
  id: string
  name: string
  goal: number | null
  startsOn: string | null
  endsOn: string | null
}

/** One campaign label of the organisation, or null when the id is not one of its campaigns. */
export async function loadCampaignLabel(admin: Admin, orgId: string, campaignId: string): Promise<CampaignLabel | null> {
  const { data, error } = guard(
    await admin
      .from("org_donation_options")
      .select("id, name, goal_amount, starts_on, ends_on")
      .eq("id", campaignId)
      .eq("org_id", orgId)
      .eq("type", "campaign")
      .maybeSingle()
  )
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as Omit<LabelRow, "sort_order">
  return {
    id: row.id,
    name: row.name,
    goal: numOrNull(row.goal_amount),
    startsOn: dayOrNull(row.starts_on),
    endsOn: dayOrNull(row.ends_on),
  }
}

type DayRow = { day: string; amount: unknown; gifts: unknown }

/** One campaign's gifts inside its dates, one row per day with gifts. */
export async function loadCampaignDays(admin: Admin, orgId: string, campaignId: string): Promise<DayTotal[]> {
  const rows = await fetchAllRows<DayRow>((from, to) =>
    page<DayRow>(
      admin
        .rpc("campaign_daily_totals", { p_org_id: orgId, p_campaign_id: campaignId })
        .order("day")
        .range(from, to)
    )
  )
  return rows.map((r) => ({ day: String(r.day).slice(0, 10), amount: num(r.amount), gifts: num(r.gifts) }))
}

// ── Who gave this time last year ────────────────────────────────────────────

type PriorRow = {
  donor_id: string
  prior_total: unknown
  prior_gifts: unknown
  largest_amount: unknown
  largest_date: string
  people_count: unknown
  people_total: unknown
  prior_from: string
  prior_to: string
}

/** One page (at most `PRIOR_YEAR_PAGE` people) of the last-year list, largest total first. */
export async function loadPriorYearPage(
  admin: Admin,
  orgId: string,
  campaign: { id: string; startsOn: string; endsOn: string },
  opts: { offset: number; meterOn: boolean }
): Promise<PriorYearList> {
  const { data, error } = guard(
    await admin.rpc("campaign_prior_year_people", {
      p_org_id: orgId,
      p_campaign_id: campaign.id,
      p_limit: PRIOR_YEAR_PAGE,
      p_offset: opts.offset,
    })
  )
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as PriorRow[]
  const donorIds = rows.map((r) => r.donor_id)

  const names = await loadDonorNames(admin, orgId, donorIds)

  const ready = new Set<string>()
  if (opts.meterOn && donorIds.length > 0) {
    try {
      for (const fill of await listMeterFills(admin, orgId, { donorIds })) {
        if (fill.ready) ready.add(fill.donorId)
      }
    } catch (e) {
      console.error("[campaigns-v2] meter fills failed; showing everyone as not ready", e)
    }
  }

  const people: PriorYearPerson[] = []
  for (const r of rows) {
    const name = names.get(r.donor_id)
    if (name === undefined) continue
    people.push({
      donorId: r.donor_id,
      name,
      total: num(r.prior_total),
      gifts: num(r.prior_gifts),
      largestAmount: num(r.largest_amount),
      largestDate: String(r.largest_date).slice(0, 10),
      ready: ready.has(r.donor_id),
    })
  }

  const first = rows[0]
  const window = first
    ? { from: String(first.prior_from).slice(0, 10), to: String(first.prior_to).slice(0, 10) }
    : priorYearWindow(campaign.startsOn, campaign.endsOn)

  return {
    people: first ? num(first.people_count) : 0,
    total: first ? num(first.people_total) : 0,
    from: window.from,
    to: window.to,
    rows: people,
  }
}
