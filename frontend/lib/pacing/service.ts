import type { createAdminClient } from "@/lib/supabase/admin"

import {
  buildPacing,
  pacingWindow,
  summariseMetrics,
  type MonthlyRow,
  type Pacing,
  type PacingMetrics,
  type PeriodMetrics,
} from "./pacing"

type Admin = ReturnType<typeof createAdminClient>

export type GivingPacing = Pacing & {
  metrics: PacingMetrics
  /** The dates being compared: this fiscal year so far, and last year to the same day. */
  thisYear: { start: string; end: string }
  lastYearToDate: { start: string; end: string }
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

async function periodMetrics(admin: Admin, orgId: string, range: { start: string; end: string }): Promise<PeriodMetrics> {
  const { data, error } = await admin.rpc("giving_period_metrics", {
    p_org_id: orgId,
    p_start: range.start,
    p_end: range.end,
  })
  if (error) throw new Error(error.message)
  const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null
  return {
    total: num(row?.total),
    gifts: num(row?.gifts),
    donors: num(row?.donors),
    donorGifts: num(row?.donor_gifts),
    median: num(row?.median),
  }
}

/**
 * Giving pacing for one organisation. The caller supplies an organisation it
 * derived from the signed-in user. All sums are done in the database.
 */
export async function loadGivingPacing(admin: Admin, orgId: string, today: Date = new Date()): Promise<GivingPacing> {
  const { data: org, error: orgError } = await admin
    .from("organizations")
    .select("fiscal_year_start_month")
    .eq("id", orgId)
    .single()
  if (orgError) throw new Error(orgError.message)
  const rawMonth = Number(org?.fiscal_year_start_month)
  const startMonth = Number.isInteger(rawMonth) && rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 1

  const window = pacingWindow(today, startMonth)
  const [monthly, now, then] = await Promise.all([
    admin.rpc("giving_monthly_totals", { p_org_id: orgId, p_start: window.start, p_end: window.end }),
    periodMetrics(admin, orgId, window.thisYear),
    periodMetrics(admin, orgId, window.lastYearToDate),
  ])
  if (monthly.error) throw new Error(monthly.error.message)

  const rows: MonthlyRow[] = ((monthly.data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    month: String(r.month),
    total: num(r.total),
    gifts: num(r.gifts),
  }))

  return {
    ...buildPacing(rows, today, startMonth),
    metrics: summariseMetrics(now, then),
    thisYear: window.thisYear,
    lastYearToDate: window.lastYearToDate,
  }
}
