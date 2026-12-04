/** Who qualifies for a trip and which ten are chosen. Pure; `today` is always "YYYY-MM-DD". */

import { MAX_STOPS } from "./types"
import type { AtLeast, LeftOffReason, TripCandidate } from "./types"

export interface YearTotals {
  thisYearCents: number
  lastYearCents: number
}

function yearOf(today: string): number {
  return Number(today.slice(0, 4))
}

/** "YYYY-01-01" of the calendar year before `today`'s. */
export function lastYearStart(today: string): string {
  return `${String(yearOf(today) - 1).padStart(4, "0")}-01-01`
}

/** Per donor, dollars summed in integer cents for the calendar year of `today` and the one before. */
export function yearTotalsCents(
  gifts: ReadonlyArray<{ donorId: string | null; date: string; amount: number }>,
  today: string
): Map<string, YearTotals> {
  const thisYear = yearOf(today)
  const totals = new Map<string, YearTotals>()
  for (const g of gifts) {
    if (g.donorId === null || !Number.isFinite(g.amount)) continue
    const year = Number(g.date.slice(0, 4))
    if (year !== thisYear && year !== thisYear - 1) continue
    const row = totals.get(g.donorId) ?? { thisYearCents: 0, lastYearCents: 0 }
    const cents = Math.round(g.amount * 100)
    if (year === thisYear) row.thisYearCents += cents
    else row.lastYearCents += cents
    totals.set(g.donorId, row)
  }
  return totals
}

/** "anyone": always. "recent": a gift in either year. A number: either year alone reaches it (never added). */
export function qualifies(atLeast: AtLeast, totals: YearTotals): boolean {
  if (atLeast === "anyone") return true
  if (atLeast === "recent") return totals.thisYearCents > 0 || totals.lastYearCents > 0
  const need = atLeast * 100
  return totals.thisYearCents >= need || totals.lastYearCents >= need
}

function compare(a: TripCandidate, b: TripCandidate, meterOn: boolean): number {
  if (meterOn && a.ready !== b.ready) return a.ready ? -1 : 1
  const big = Math.max(b.thisYearCents, b.lastYearCents) - Math.max(a.thisYearCents, a.lastYearCents)
  if (big !== 0) return big
  if (a.lastGiftDate !== b.lastGiftDate) {
    if (a.lastGiftDate === null) return 1
    if (b.lastGiftDate === null) return -1
    return a.lastGiftDate > b.lastGiftDate ? -1 : 1
  }
  if (a.miles !== b.miles) return a.miles - b.miles
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export function pickStops(
  candidates: readonly TripCandidate[],
  atLeast: AtLeast,
  opts: { meterOn: boolean; max?: number }
): { chosen: TripCandidate[]; matched: number; leftOff: Array<{ id: string; reason: LeftOffReason }> } {
  const max = opts.max ?? MAX_STOPS
  const qualifying: TripCandidate[] = []
  const leftOff: Array<{ id: string; reason: LeftOffReason }> = []
  for (const c of candidates) {
    if (qualifies(atLeast, c)) qualifying.push(c)
    else leftOff.push({ id: c.id, reason: atLeast === "recent" ? "no_recent_gift" : "under" })
  }
  qualifying.sort((a, b) => compare(a, b, opts.meterOn))
  const chosen = qualifying.slice(0, max)
  for (const c of qualifying.slice(max)) leftOff.push({ id: c.id, reason: "full" })
  return { chosen, matched: qualifying.length, leftOff }
}
