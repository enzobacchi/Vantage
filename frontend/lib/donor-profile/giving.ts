/**
 * Experience v2 donor profile: the giving section. Pure; "today" is passed in and
 * every date is a local "YYYY-MM-DD" day.
 */

import { addMonths } from "@/lib/home/week"
import { toCents } from "@/lib/home/derive"

import { capitalise,fullDate, money, monthNameOf, plural, yearOf } from "./format"
import type { GiftInput, GivingView, OpenAskInput, PledgeInput, YearBar } from "./types"

const BAR_YEARS = 5

/** "250", "1.5k", "25k", "1.2m". */
export function compactAmount(n: number): string {
  if (n < 1000) return String(Math.round(n))
  if (n < 999_500) {
    if (n < 10_000) return `${(Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, "")}k`
    return `${Math.round(n / 1000)}k`
  }
  if (n < 10_000_000) return `${(Math.round(n / 100_000) / 10).toFixed(1).replace(/\.0$/, "")}m`
  return `${Math.round(n / 1_000_000)}m`
}

function dated(gifts: readonly GiftInput[]): (GiftInput & { date: string })[] {
  return gifts.filter((g): g is GiftInput & { date: string } => g.date !== null)
}

/** "Three gifts, all in 2026", "Across six years, eight gifts". */
export function spanLine(gifts: readonly GiftInput[]): string | null {
  if (gifts.length === 0) return null
  const years = new Set(dated(gifts).map((g) => yearOf(g.date)))
  if (gifts.length === 1) return years.size === 1 ? `One gift, in ${[...years][0]}` : "One gift"
  const count = capitalise(plural(gifts.length, "gift"))
  if (years.size === 0) return count
  if (years.size === 1) return `${count}, all in ${[...years][0]}`
  return `Across ${plural(years.size, "year")}, ${plural(gifts.length, "gift")}`
}

/** "Every month", "In December", "In June and December"; null when no pattern is there. */
export function usuallyGives(gifts: readonly GiftInput[], today: string): string | null {
  const withDate = dated(gifts)
  if (withDate.length < 3) return null
  const givingYears = new Set(withDate.map((g) => yearOf(g.date)))
  if (givingYears.size < 2) return null

  const giftMonths = new Set(withDate.map((g) => g.date.slice(0, 7)))
  const firstOfThisMonth = `${today.slice(0, 7)}-01`
  let covered = 0
  for (let k = 1; k <= 12; k++) {
    if (giftMonths.has(addMonths(firstOfThisMonth, -k).slice(0, 7))) covered += 1
  }
  if (covered >= 10) return "Every month"

  const yearsByMonth = new Map<number, Set<number>>()
  for (const g of withDate) {
    const month = Number(g.date.slice(5, 7))
    const set = yearsByMonth.get(month) ?? new Set<number>()
    set.add(yearOf(g.date))
    yearsByMonth.set(month, set)
  }
  const months = [...yearsByMonth.entries()]
    .filter(([, years]) => years.size >= 2 && years.size >= givingYears.size / 2)
    .map(([month]) => month)
    .sort((a, b) => a - b)
  if (months.length === 1) return `In ${monthNameOf(months[0])}`
  if (months.length === 2) return `In ${monthNameOf(months[0])} and ${monthNameOf(months[1])}`
  return null
}

function buildBars(gifts: readonly GiftInput[], today: string): YearBar[] {
  const currentYear = yearOf(today)
  const centsByYear = new Map<number, number>()
  for (const g of dated(gifts)) {
    const year = yearOf(g.date)
    if (year > currentYear) continue
    centsByYear.set(year, (centsByYear.get(year) ?? 0) + toCents(g.amount))
  }
  const inWindow = [...centsByYear.keys()].filter((y) => y >= currentYear - BAR_YEARS)
  if (inWindow.length === 0) return []

  const first = Math.max(Math.min(...centsByYear.keys()), currentYear - BAR_YEARS)
  const totals: { year: number; cents: number }[] = []
  for (let year = first; year <= currentYear; year++) totals.push({ year, cents: centsByYear.get(year) ?? 0 })
  const tallest = Math.max(...totals.map((t) => t.cents))

  return totals.map(({ year, cents }) => {
    const total = cents / 100
    let heightPct = 0
    if (cents > 0 && tallest > 0) heightPct = Math.max(2, Math.round((cents / tallest) * 100))
    return { year, total, label: `$${compactAmount(total)}`, heightPct, current: year === currentYear }
  })
}

function barsSummary(bars: readonly YearBar[]): string | null {
  if (bars.length === 0) return null
  const parts = bars.map((b) => `${money(b.total)} ${b.current ? "so far in" : "in"} ${b.year}`)
  let list: string
  if (parts.length === 1) list = parts[0]
  else if (parts.length === 2) list = `${parts[0]} and ${parts[1]}`
  else list = `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`
  return `Giving by year: ${list}.`
}

function lastGiftLine(gifts: readonly GiftInput[]): string | null {
  let best: (GiftInput & { date: string }) | null = null
  for (const g of dated(gifts)) {
    if (!best || g.date > best.date || (g.date === best.date && g.amount > best.amount)) best = g
  }
  return best ? `${money(best.amount)} on ${fullDate(best.date)}` : null
}

function openAskViews(asks: readonly OpenAskInput[]): GivingView["openAsks"] {
  return [...asks]
    .sort((a, b) => {
      if (a.expectedDate !== b.expectedDate) {
        if (a.expectedDate === null) return 1
        if (b.expectedDate === null) return -1
        return a.expectedDate < b.expectedDate ? -1 : 1
      }
      return b.amount - a.amount
    })
    .map((a) => {
      const title = a.title.trim() || "Open ask"
      return { id: a.id, label: a.amount > 0 ? `${title}, ${money(a.amount)}` : title }
    })
}

const PLEDGE_SUFFIX: Record<string, string> = {
  monthly: " a month",
  quarterly: " a quarter",
  annual: " a year",
  one_time: ", one time",
}

function pledgeViews(pledges: readonly PledgeInput[]): GivingView["pledges"] {
  return pledges
    .filter((p) => p.status === "active")
    .map((p) => ({ id: p.id, label: `${money(p.amount)}${PLEDGE_SUFFIX[p.frequency] ?? ""}` }))
}

export function buildGiving(input: {
  gifts: readonly GiftInput[]
  openAsks: readonly OpenAskInput[]
  pledges: readonly PledgeInput[]
  today: string
}): GivingView {
  const { gifts, today } = input
  const years = dated(gifts).map((g) => yearOf(g.date))
  const bars = buildBars(gifts, today)
  return {
    total: gifts.reduce((sum, g) => sum + toCents(g.amount), 0) / 100,
    giftCount: gifts.length,
    firstGiftYear: years.length > 0 ? Math.min(...years) : null,
    spanLine: spanLine(gifts),
    bars,
    barsSummary: barsSummary(bars),
    lastGift: lastGiftLine(gifts),
    usuallyGives: usuallyGives(gifts, today),
    openAsks: openAskViews(input.openAsks),
    pledges: pledgeViews(input.pledges),
  }
}
