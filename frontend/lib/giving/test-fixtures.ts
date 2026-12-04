/** Builders for tests of the Giving modules. Not a test itself. */

import { compareMetric, type PacingMonth, type PacingMetrics } from "@/lib/pacing/pacing"
import type { GivingPacing } from "@/lib/pacing/service"

import { fiscalYearLabel } from "./period"
import type { TrendsPacing } from "./types"

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

export interface PacingOptions {
  /** Monthly totals, fiscal order, twelve entries; missing entries are 0. */
  twoYearsAgo?: number[]
  lastYear?: number[]
  /** This year's monthly totals for the months so far (the rest are "still to come"). */
  thisYear?: number[]
  /** Defaults to the last month given in `thisYear` (11 when none). */
  currentMonthIndex?: number
  startMonth?: number
  /** Start year of the current fiscal year. */
  fiscalYear?: number
  /** Overrides for the headline comparison; otherwise summed from the months. */
  raised?: { value: number; previous: number }
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

/** A `GivingPacing` with cumulative totals worked out from the monthly ones. */
export function makePacing(o: PacingOptions = {}): GivingPacing {
  const startMonth = o.startMonth ?? 1
  const fiscalYear = o.fiscalYear ?? 2026
  const thisYear = o.thisYear ?? []
  const currentMonthIndex = o.currentMonthIndex ?? (thisYear.length > 0 ? thisYear.length - 1 : 11)
  const at = (xs: number[] | undefined, i: number) => xs?.[i] ?? 0

  const running = [0, 0, 0]
  const months: PacingMonth[] = []
  for (let i = 0; i < 12; i++) {
    const m = [at(o.twoYearsAgo, i), at(o.lastYear, i), at(thisYear, i)]
    for (let y = 0; y < 3; y++) running[y] += m[y]
    const ahead = i > currentMonthIndex
    months.push({
      label: MONTH_NAMES[(startMonth - 1 + i) % 12],
      cumulative: [running[0], running[1], ahead ? null : running[2]],
      monthly: [m[0], m[1], ahead ? null : m[2]],
    })
  }

  const value = o.raised?.value ?? sum(thisYear.slice(0, currentMonthIndex + 1))
  const previous = o.raised?.previous ?? sum((o.lastYear ?? []).slice(0, currentMonthIndex + 1))
  const metrics: PacingMetrics = {
    raised: compareMetric(value, previous),
    donors: compareMetric(0, 0),
    giftsPerDonor: compareMetric(0, 0),
    averageGift: compareMetric(0, 0),
    medianGift: compareMetric(0, 0),
  }
  const years = [fiscalYear - 2, fiscalYear - 1, fiscalYear].map((y, i) => ({
    fiscalYear: y,
    label: fiscalYearLabel(y, startMonth),
    total: running[i],
    gifts: 0,
  })) as GivingPacing["years"]

  return {
    years,
    months,
    currentMonthIndex,
    metrics,
    thisYear: { start: `${fiscalYear}-01-01`, end: `${fiscalYear}-12-31` },
    lastYearToDate: { start: `${fiscalYear - 1}-01-01`, end: `${fiscalYear - 1}-12-31` },
  }
}

/** Pacing plus the two-years-ago figure to the same date. */
export function makeTrendsPacing(o: PacingOptions & { twoYearsAgoToDate?: number } = {}): TrendsPacing {
  const pacing = makePacing(o)
  const cmi = pacing.currentMonthIndex
  const toDate = o.twoYearsAgoToDate ?? sum((o.twoYearsAgo ?? []).slice(0, cmi + 1))
  return { pacing, twoYearsAgoToDate: toDate }
}

/** Twelve months of the same amount, or a list padded with zeros. */
export function months12(values: number | number[]): number[] {
  if (typeof values === "number") return new Array<number>(12).fill(values)
  return [...values, ...new Array<number>(Math.max(0, 12 - values.length)).fill(0)]
}
