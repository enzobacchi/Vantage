/** Arranging the Trends tab's numbers into rows, legends and sentences. Pure. */

import { monthNameOf } from "@/lib/donor-profile/format"
import { monthName } from "@/lib/home/week"
import type { GivingPacing } from "@/lib/pacing/service"

import { compactMoney, wholeMoney } from "./format"
import { shareOf, type BreakdownRow } from "./methods"
import type { FundTotal, IsoDate, Pair, TrendsPacing, TrendsPeriod } from "./types"

const MAX_FUNDS = 6

const thousands = (n: number): string => n.toLocaleString("en-US")
const cents = (n: number): number => Math.round(n * 100) / 100

/** The full name of the month at `index` (0–11) of a fiscal year that starts in `startMonth`. */
export function monthNameAt(index: number, startMonth: number): string {
  const start = Number.isInteger(startMonth) && startMonth >= 1 && startMonth <= 12 ? startMonth : 1
  return monthNameOf(((start - 1 + index) % 12) + 1)
}

// ── Month rows ──────────────────────────────────────────────────────────────

export interface MonthRow {
  /** "Jan", "Feb"… as the pacing numbers label them. */
  label: string
  index: number
  thisYear: number | null
  lastYear: number
  twoYearsAgo: number
  runningThisYear: number | null
  runningLastYear: number
  runningTwoYearsAgo: number
  finished: boolean
  current: boolean
  /** This year minus last year, for finished months only. */
  gap: number | null
}

export function monthRows(pacing: GivingPacing, period: TrendsPeriod): MonthRow[] {
  return pacing.months.map((m, index) => {
    const thisYear = m.monthly[2]
    const finished = index < period.finishedMonths
    return {
      label: m.label,
      index,
      thisYear,
      lastYear: m.monthly[1],
      twoYearsAgo: m.monthly[0],
      runningThisYear: m.cumulative[2],
      runningLastYear: m.cumulative[1],
      runningTwoYearsAgo: m.cumulative[0],
      finished,
      current: period.current && index === pacing.currentMonthIndex,
      gap: finished && thisYear !== null ? cents(thisYear - m.monthly[1]) : null,
    }
  })
}

/** "December so far: $12,000. Last December brought $84,000 in all." Only while the current month is unfinished. */
export function currentMonthNote(rows: MonthRow[], period: TrendsPeriod, startMonth: number): string | null {
  if (!period.current) return null
  const row = rows.find((r) => r.current)
  if (!row || row.finished) return null
  const name = monthNameAt(row.index, startMonth)
  return `${name} so far: ${wholeMoney(row.thisYear ?? 0)}. Last ${name} brought ${wholeMoney(row.lastYear)} in all.`
}

// ── Hover tips ──────────────────────────────────────────────────────────────

export interface ChartTipContent {
  title: string
  lines: { label: string; value: string; strong?: boolean }[]
}

const thisYearLabel = (period: TrendsPeriod): string => (period.current ? "This year" : period.labels.thisYear)

/** What the running-total chart says about one month: the three lines at the end of it. */
export function runningTip(row: MonthRow, period: TrendsPeriod, startMonth: number): ChartTipContent {
  const name = monthNameAt(row.index, startMonth)
  const title = row.finished ? `End of ${name}` : row.current ? `${name} so far` : name
  const lines: ChartTipContent["lines"] = []
  if (row.runningThisYear !== null) {
    lines.push({
      label: thisYearLabel(period),
      value: wholeMoney(row.runningThisYear),
      strong: true,
    })
  }
  lines.push({
    label: period.labels.lastYear,
    value: wholeMoney(row.runningLastYear),
  })
  lines.push({
    label: period.labels.twoYearsAgo,
    value: wholeMoney(row.runningTwoYearsAgo),
  })
  return { title, lines }
}

/** What the month-by-month chart says about one month. Over or under last year only for a finished month. */
export function monthTip(row: MonthRow, period: TrendsPeriod, startMonth: number): ChartTipContent {
  const name = monthNameAt(row.index, startMonth)
  const lines: ChartTipContent["lines"] = []
  if (row.finished) {
    if (row.thisYear !== null)
      lines.push({
        label: thisYearLabel(period),
        value: wholeMoney(row.thisYear),
        strong: true,
      })
    lines.push({
      label: period.labels.lastYear,
      value: wholeMoney(row.lastYear),
    })
    if (row.gap !== null) {
      const diff = Math.round(row.gap)
      lines.push({
        label: "Change",
        value:
          diff === 0 ? "Same as last year" : `${wholeMoney(Math.abs(diff))} ${diff < 0 ? "under" : "over"} last year`,
      })
    }
    return { title: name, lines }
  }
  if (row.current) {
    if (row.thisYear !== null)
      lines.push({
        label: thisYearLabel(period),
        value: wholeMoney(row.thisYear),
        strong: true,
      })
    lines.push({
      label: `All of last ${name}`,
      value: wholeMoney(row.lastYear),
    })
    return { title: `${name} so far`, lines }
  }
  lines.push({
    label: period.labels.lastYear,
    value: wholeMoney(row.lastYear),
  })
  return { title: name, lines }
}

// ── Running total chart ─────────────────────────────────────────────────────

export interface LegendEntry {
  key: "thisYear" | "lastYear" | "twoYearsAgo"
  label: string
  figure: string
}

export function legendEntries(tp: TrendsPacing, period: TrendsPeriod): LegendEntry[] {
  const { pacing } = tp
  const { labels } = period
  if (period.current) {
    return [
      {
        key: "thisYear",
        label: "This year",
        figure: wholeMoney(pacing.metrics.raised.value),
      },
      {
        key: "lastYear",
        label: `${labels.lastYear} at this date`,
        figure: wholeMoney(pacing.metrics.raised.previous),
      },
      {
        key: "twoYearsAgo",
        label: `${labels.twoYearsAgo} at this date`,
        figure: wholeMoney(tp.twoYearsAgoToDate),
      },
    ]
  }
  return [
    {
      key: "thisYear",
      label: labels.thisYear,
      figure: wholeMoney(pacing.years[2].total),
    },
    {
      key: "lastYear",
      label: labels.lastYear,
      figure: wholeMoney(pacing.years[1].total),
    },
    {
      key: "twoYearsAgo",
      label: labels.twoYearsAgo,
      figure: wholeMoney(pacing.years[0].total),
    },
  ]
}

export interface EndLabel {
  key: "lastYear" | "twoYearsAgo" | "thisYear"
  text: string
  value: number
}

/** The finished years' final totals, written at the right end of their lines: "2025 · $455k". */
export function endLabels(tp: TrendsPacing, period: TrendsPeriod): EndLabel[] {
  const { years } = tp.pacing
  const { labels } = period
  const out: EndLabel[] = [
    {
      key: "lastYear",
      text: `${labels.lastYear} · ${compactMoney(years[1].total)}`,
      value: years[1].total,
    },
    {
      key: "twoYearsAgo",
      text: `${labels.twoYearsAgo} · ${compactMoney(years[0].total)}`,
      value: years[0].total,
    },
  ]
  if (!period.current) {
    out.push({
      key: "thisYear",
      text: `${labels.thisYear} · ${compactMoney(years[2].total)}`,
      value: years[2].total,
    })
  }
  return out
}

/** The sentence a screen reader gets for the running-total chart. */
export function chartSummary(tp: TrendsPacing, period: TrendsPeriod): string {
  const [now, last, before] = legendEntries(tp, period)
  const { years } = tp.pacing
  const { labels } = period
  if (period.current) {
    return (
      `Running total by month. ${now.label}: ${now.figure}. ${last.label}: ${last.figure}. ` +
      `${before.label}: ${before.figure}. ` +
      `${labels.lastYear} finished at ${wholeMoney(years[1].total)} and ${labels.twoYearsAgo} at ${wholeMoney(years[0].total)}.`
    )
  }
  return (
    `Running total by month. ${labels.thisYear} finished at ${now.figure}, ${labels.lastYear} at ${last.figure} ` +
    `and ${labels.twoYearsAgo} at ${before.figure}.`
  )
}

// ── Month bars ──────────────────────────────────────────────────────────────

/** The sentence a screen reader gets for the month-by-month chart. */
export function monthBarsSummary(rows: MonthRow[], period: TrendsPeriod, startMonth: number): string {
  const parts: string[] = ["Month by month, this year against last year."]
  const finished = rows.filter((r) => r.gap !== null)
  if (finished.length === 0) {
    parts.push("No month has finished yet.")
  } else {
    const ahead = finished.filter((r) => (r.gap ?? 0) > 0).length
    parts.push(
      `${ahead} of ${finished.length} finished ${finished.length === 1 ? "month was" : "months were"} ahead of last year.`
    )
    const under = finished.filter((r) => (r.gap ?? 0) < 0)
    if (under.length > 0) {
      const worst = under.reduce((a, b) => ((b.gap ?? 0) < (a.gap ?? 0) ? b : a))
      parts.push(
        `The largest shortfall was ${monthNameAt(worst.index, startMonth)}, ${wholeMoney(-(worst.gap ?? 0))} under last year.`
      )
    }
  }
  const note = currentMonthNote(rows, period, startMonth)
  if (note) parts.push(note)
  return parts.join(" ")
}

// ── Key numbers ─────────────────────────────────────────────────────────────

export interface KeyNumberRow {
  key: "donors" | "newDonors" | "giftsPerDonor" | "averageGift" | "medianGift" | "monthlyGivers"
  label: string
  value: string
  previous: string
  change: string
}

const signed = (diff: number, text: (n: number) => string): string => (diff > 0 ? `+${text(diff)}` : `−${text(-diff)}`)

/** "—" when last year has nothing; "No change" when equal as shown. */
function changeOf(value: number, previous: number, unit: "count" | "ratio" | "money"): string {
  if (previous === 0) return "—"
  switch (unit) {
    case "count": {
      const diff = Math.round(value) - Math.round(previous)
      return diff === 0 ? "No change" : signed(diff, thousands)
    }
    case "ratio": {
      const tenths = Math.round(value * 10) - Math.round(previous * 10)
      return tenths === 0 ? "No change" : signed(tenths, (n) => (n / 10).toFixed(1))
    }
    case "money": {
      const diff = Math.round(value) - Math.round(previous)
      return diff === 0 ? "No change" : signed(diff, (n) => wholeMoney(n))
    }
  }
}

function countRow(key: KeyNumberRow["key"], label: string, p: Pair): KeyNumberRow {
  return {
    key,
    label,
    value: thousands(Math.round(p.value)),
    previous: thousands(Math.round(p.previous)),
    change: changeOf(p.value, p.previous, "count"),
  }
}

export function keyNumberRows(input: {
  pacing: GivingPacing
  newDonors: Pair | null
  monthlyGivers: Pair | null
}): KeyNumberRow[] {
  const { metrics } = input.pacing
  const rows: KeyNumberRow[] = [countRow("donors", "Donors who gave", metrics.donors)]
  if (input.newDonors) rows.push(countRow("newDonors", "New donors", input.newDonors))
  const gpd = metrics.giftsPerDonor
  rows.push({
    key: "giftsPerDonor",
    label: "Gifts per donor",
    value: gpd.value.toFixed(1),
    previous: gpd.previous.toFixed(1),
    change: changeOf(gpd.value, gpd.previous, "ratio"),
  })
  const avg = metrics.averageGift
  rows.push({
    key: "averageGift",
    label: "Average gift",
    value: wholeMoney(avg.value),
    previous: wholeMoney(avg.previous),
    change: changeOf(avg.value, avg.previous, "money"),
  })
  const med = metrics.medianGift
  rows.push({
    key: "medianGift",
    label: "Median gift",
    value: wholeMoney(med.value),
    previous: wholeMoney(med.previous),
    change: changeOf(med.value, med.previous, "money"),
  })
  if (input.monthlyGivers) rows.push(countRow("monthlyGivers", "People giving monthly", input.monthlyGivers))
  return rows
}

/** "People giving monthly gave in each of September, October and November." */
export function monthlyGiversCaption(months: [IsoDate, IsoDate, IsoDate]): string {
  const [a, b, c] = months.map((m) => monthName(m))
  return `People giving monthly gave in each of ${a}, ${b} and ${c}.`
}

export function keyNumbersSubheading(period: TrendsPeriod): string {
  return period.current ? "Against the same date last year" : `Against ${period.labels.lastYear}`
}

// ── By fund ─────────────────────────────────────────────────────────────────

export interface FundRow extends BreakdownRow {
  kind: "fund" | "rest" | "none"
}

/** The six largest funds, then everything else, then "No fund yet". */
export function fundRows(rows: FundTotal[]): FundRow[] {
  const withGifts = rows.filter((r) => r.gifts > 0)
  const named = withGifts.filter((r) => r.fundId !== null)
  const unfunded = withGifts.filter((r) => r.fundId === null)
  // Stable sort: equal totals keep the order they arrived in.
  named.sort((a, b) => b.total - a.total)

  const out: Omit<FundRow, "share">[] = named.slice(0, MAX_FUNDS).map((r) => ({
    kind: "fund",
    key: r.fundId ?? "",
    label: r.name ?? "A fund that no longer exists",
    total: r.total,
    gifts: r.gifts,
  }))
  const rest = named.slice(MAX_FUNDS)
  if (rest.length > 0) {
    out.push({
      kind: "rest",
      key: "rest",
      label: "Everything else",
      total: rest.reduce((s, r) => s + r.total, 0),
      gifts: rest.reduce((s, r) => s + r.gifts, 0),
    })
  }
  if (unfunded.length > 0) {
    out.push({
      kind: "none",
      key: "none",
      label: "No fund yet",
      total: unfunded.reduce((s, r) => s + r.total, 0),
      gifts: unfunded.reduce((s, r) => s + r.gifts, 0),
    })
  }
  const largest = out.reduce((m, r) => Math.max(m, r.total), 0)
  return out.map((r) => ({ ...r, share: shareOf(r.total, largest) }))
}
