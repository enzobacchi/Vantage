/** Fiscal-year periods for the Trends tab. Pure; dates are "YYYY-MM-DD" and the arithmetic is in UTC. */

import { fiscalYearOf, fiscalYearRange } from "@/lib/fiscal-year"
import { addMonths } from "@/lib/home/week"

import type { IsoDate, TrendsPeriod, TrendsYear } from "./types"

const MAX_EARLIER_YEARS = 10

/** A start month outside 1–12 (or not a whole number) is read as January. */
function safeStartMonth(startMonth: number): number {
  return Number.isInteger(startMonth) && startMonth >= 1 && startMonth <= 12 ? startMonth : 1
}

/** Midnight UTC of a day; what `loadGivingPacing` takes as its "today". */
export function toUtcDate(day: IsoDate): Date {
  return new Date(`${day}T00:00:00Z`)
}

const iso = (d: Date): IsoDate => d.toISOString().slice(0, 10)

/** The same day `years` earlier; 29 February becomes 28 February. */
function yearsEarlier(day: IsoDate, years: number): IsoDate {
  const d = toUtcDate(day)
  const year = d.getUTCFullYear() - years
  const month = d.getUTCMonth()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return iso(new Date(Date.UTC(year, month, Math.min(d.getUTCDate(), lastDay))))
}

/** "2026", or "FY 2026–27" when the fiscal year does not start in January. */
export function fiscalYearLabel(fiscalYear: number, startMonth: number): string {
  if (safeStartMonth(startMonth) === 1) return String(fiscalYear)
  return `FY ${fiscalYear}–${String((fiscalYear + 1) % 100).padStart(2, "0")}`
}

export function yearChoices(
  firstGiftDate: IsoDate | null,
  today: IsoDate,
  startMonth: number
): { year: TrendsYear; label: string }[] {
  const start = safeStartMonth(startMonth)
  const choices: { year: TrendsYear; label: string }[] = [{ year: "this", label: "This year" }]
  if (firstGiftDate === null) return choices
  const current = fiscalYearOf(toUtcDate(today), start)
  const first = fiscalYearOf(toUtcDate(firstGiftDate), start)
  const oldest = Math.max(first, current - MAX_EARLIER_YEARS)
  for (let y = current - 1; y >= oldest; y--) choices.push({ year: y, label: fiscalYearLabel(y, start) })
  return choices
}

/** How many of a fiscal year's months have their last day on or before `asOf`. */
function finishedMonthsOf(fiscalYear: number, start: number, asOf: IsoDate): number {
  let finished = 0
  for (let i = 0; i < 12; i++) {
    const lastDay = iso(new Date(Date.UTC(fiscalYear, start - 1 + i + 1, 0)))
    if (lastDay <= asOf) finished++
  }
  return finished
}

export function resolvePeriod(year: TrendsYear, today: IsoDate, startMonth: number): TrendsPeriod {
  const start = safeStartMonth(startMonth)
  const currentYear = fiscalYearOf(toUtcDate(today), start)
  const earlier = typeof year === "number" && Number.isInteger(year) && year < currentYear
  const fiscalYear = earlier ? year : currentYear
  const range = fiscalYearRange(fiscalYear, start)
  const last = fiscalYearRange(fiscalYear - 1, start)
  const labels = {
    thisYear: fiscalYearLabel(fiscalYear, start),
    lastYear: fiscalYearLabel(fiscalYear - 1, start),
    twoYearsAgo: fiscalYearLabel(fiscalYear - 2, start),
  }
  if (earlier) {
    return {
      year: fiscalYear,
      current: false,
      fiscalYear,
      start: range.start,
      asOf: range.end,
      lastStart: last.start,
      lastEnd: last.end,
      finishedMonths: 12,
      labels,
    }
  }
  return {
    year: "this",
    current: true,
    fiscalYear,
    start: range.start,
    asOf: today,
    lastStart: last.start,
    lastEnd: yearsEarlier(today, 1),
    finishedMonths: finishedMonthsOf(fiscalYear, start, today),
    labels,
  }
}

/** The period two fiscal years back: its first day to `asOf` moved back two years. */
export function twoYearsAgoRange(period: TrendsPeriod, startMonth: number): { start: IsoDate; end: IsoDate } {
  return {
    start: fiscalYearRange(period.fiscalYear - 2, safeStartMonth(startMonth)).start,
    end: yearsEarlier(period.asOf, 2),
  }
}

/** `firstOfMonth` moved back `n` whole months. */
export function monthsEarlier(firstOfMonth: IsoDate, n: number): IsoDate {
  return addMonths(firstOfMonth, -n)
}

/** The first days of the last three finished calendar months on `asOf`, oldest first. */
export function monthlyGiverMonths(asOf: IsoDate): [IsoDate, IsoDate, IsoDate] {
  const thisMonth = `${asOf.slice(0, 7)}-01`
  const lastDay = iso(new Date(Date.UTC(Number(asOf.slice(0, 4)), Number(asOf.slice(5, 7)), 0)))
  const latest = asOf >= lastDay ? thisMonth : monthsEarlier(thisMonth, 1)
  return [monthsEarlier(latest, 2), monthsEarlier(latest, 1), latest]
}
