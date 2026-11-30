import { fiscalYearOf, fiscalYearRange, type IsoDate } from "@/lib/fiscal-year"

/**
 * Giving pacing: how this fiscal year is adding up against the two before it.
 *
 * The database does the adding (one row per month, see the `giving_pacing`
 * migration); this module only arranges those rows into fiscal years. Dates
 * are handled in UTC, like the rest of `lib/fiscal-year`.
 */

/** One month of gifts. `month` is the first day of the month (YYYY-MM-DD). */
export type MonthlyRow = { month: string; total: number; gifts: number }

/** Totals for one stretch of time. `donorGifts` leaves out gifts with no donor attached. */
export type PeriodMetrics = { total: number; gifts: number; donors: number; donorGifts: number; median: number }

export type PacingWindow = {
  /** Start years of the three fiscal years, oldest first; the last is the current one. */
  fiscalYears: [number, number, number]
  start: IsoDate
  end: IsoDate
  thisYear: { start: IsoDate; end: IsoDate }
  /** Last fiscal year up to the same day, so the comparison is like for like. */
  lastYearToDate: { start: IsoDate; end: IsoDate }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

const iso = (d: Date): IsoDate => d.toISOString().slice(0, 10)

/** The same day one year earlier; 29 February becomes 28 February. */
function oneYearEarlier(d: Date): Date {
  const year = d.getUTCFullYear() - 1
  const month = d.getUTCMonth()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay)))
}

export function pacingWindow(today: Date, fiscalYearStartMonth: number): PacingWindow {
  const fy = fiscalYearOf(today, fiscalYearStartMonth)
  const end = iso(today)
  return {
    fiscalYears: [fy - 2, fy - 1, fy],
    start: fiscalYearRange(fy - 2, fiscalYearStartMonth).start,
    end,
    thisYear: { start: fiscalYearRange(fy, fiscalYearStartMonth).start, end },
    lastYearToDate: {
      start: fiscalYearRange(fy - 1, fiscalYearStartMonth).start,
      end: iso(oneYearEarlier(today)),
    },
  }
}

export type PacingYear = {
  fiscalYear: number
  /** "2026" for a January fiscal year, otherwise "FY 2026–27". */
  label: string
  /** Total for the year (so far, for the current one). */
  total: number
  gifts: number
}

export type PacingMonth = {
  label: string
  /** Running total at the end of this month, per year (oldest first). Null for months still to come. */
  cumulative: [number, number, number | null]
  /** This month alone, per year. Null for months still to come. */
  monthly: [number, number, number | null]
}

export type Pacing = {
  years: [PacingYear, PacingYear, PacingYear]
  months: PacingMonth[]
  /** Position (0–11) of the current month within the fiscal year. */
  currentMonthIndex: number
}

function yearLabel(fiscalYear: number, startMonth: number): string {
  if (startMonth === 1) return String(fiscalYear)
  return `FY ${fiscalYear}–${String((fiscalYear + 1) % 100).padStart(2, "0")}`
}

export function buildPacing(rows: MonthlyRow[], today: Date, fiscalYearStartMonth: number): Pacing {
  const { fiscalYears } = pacingWindow(today, fiscalYearStartMonth)
  const firstYear = fiscalYears[0]
  const position = (d: Date) => (d.getUTCMonth() + 1 - fiscalYearStartMonth + 12) % 12
  const currentMonthIndex = position(today)

  // totals[year][month position]
  const totals = fiscalYears.map(() => new Array<number>(12).fill(0))
  const gifts = [0, 0, 0]
  for (const r of rows) {
    const d = new Date(`${r.month}T00:00:00Z`)
    if (Number.isNaN(d.getTime())) continue
    const y = fiscalYearOf(d, fiscalYearStartMonth) - firstYear
    if (y < 0 || y > 2) continue
    const p = position(d)
    if (y === 2 && p > currentMonthIndex) continue
    totals[y][p] += Number(r.total) || 0
    gifts[y] += Number(r.gifts) || 0
  }

  const running = [0, 0, 0]
  const months: PacingMonth[] = []
  for (let p = 0; p < 12; p++) {
    for (let y = 0; y < 3; y++) running[y] += totals[y][p]
    const ahead = p > currentMonthIndex
    months.push({
      label: MONTHS[(fiscalYearStartMonth - 1 + p) % 12],
      cumulative: [running[0], running[1], ahead ? null : running[2]],
      monthly: [totals[0][p], totals[1][p], ahead ? null : totals[2][p]],
    })
  }

  const years = fiscalYears.map((fiscalYear, y) => ({
    fiscalYear,
    label: yearLabel(fiscalYear, fiscalYearStartMonth),
    total: running[y],
    gifts: gifts[y],
  })) as [PacingYear, PacingYear, PacingYear]

  return { years, months, currentMonthIndex }
}

export type MetricComparison = {
  value: number
  previous: number
  /** Percentage change against `previous`; null when there is nothing to compare with. */
  changePct: number | null
}

export function compareMetric(value: number, previous: number): MetricComparison {
  return {
    value,
    previous,
    changePct: previous > 0 ? Math.round(((value - previous) / previous) * 1000) / 10 : null,
  }
}

export type PacingMetrics = {
  raised: MetricComparison
  donors: MetricComparison
  giftsPerDonor: MetricComparison
  averageGift: MetricComparison
  medianGift: MetricComparison
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : 0)

export function summariseMetrics(now: PeriodMetrics, then: PeriodMetrics): PacingMetrics {
  return {
    raised: compareMetric(now.total, then.total),
    donors: compareMetric(now.donors, then.donors),
    giftsPerDonor: compareMetric(ratio(now.donorGifts, now.donors), ratio(then.donorGifts, then.donors)),
    averageGift: compareMetric(ratio(now.total, now.gifts), ratio(then.total, then.gifts)),
    medianGift: compareMetric(now.median, then.median),
  }
}
