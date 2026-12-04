/**
 * Steady pace, "goal met on" and the forecast. Pure; see the "Scout's words"
 * section of `design-system/vantage/pages/campaigns.md`.
 */

import { money } from "@/lib/donor-profile/format"
import { addDays, daysBetween } from "@/lib/home/week"

import { MIN_PACE_DAYS, phaseOf } from "./status"
import type { DayTotal, IsoDate, Phase } from "./types"

/** Days gone and gifts arrived before a forecast is allowed. */
const FORECAST_MIN_DAYS_GONE = 7
const FORECAST_MIN_GIFTS = 3

export type Forecast = { kind: "date"; date: IsoDate } | { kind: "amount"; amount: number }

export type Pace = {
  /** D: days from start to end, both included. */
  windowDays: number
  /** e: days from start to today, today included, kept between 0 and D. */
  elapsed: number
  phase: Phase
  /** What arrived by today (or by the end, once finished). */
  raisedToDate: number
  giftsToDate: number
  /** Goal × e ÷ D. */
  steady: number
  /** raisedToDate − steady, to the cent. */
  difference: number
  standing: "ahead" | "behind" | "on"
  /** First day of the final unbroken stretch at or above the goal. */
  metOn: IsoDate | null
  forecast: Forecast | null
}

function cents(n: number): number {
  return Math.round(n * 100)
}

function round2(n: number): number {
  return cents(n) / 100
}

/** Cumulative total per day that has a gift, up to and including `upTo`. */
export function runningTotals(days: DayTotal[], upTo: IsoDate): { day: IsoDate; total: number }[] {
  const byDay = new Map<IsoDate, number>()
  for (const d of days) {
    if (d.day > upTo) continue
    byDay.set(d.day, (byDay.get(d.day) ?? 0) + cents(d.amount))
  }
  let total = 0
  return [...byDay.keys()]
    .sort()
    .map((day) => {
      total += byDay.get(day)!
      return { day, total: total / 100 }
    })
}

export function computePace(input: {
  goal: number
  startsOn: IsoDate
  endsOn: IsoDate
  days: DayTotal[]
  today: IsoDate
}): Pace {
  const { goal, startsOn, endsOn, days, today } = input
  const D = Math.max(1, daysBetween(startsOn, endsOn) + 1)
  const e = Math.min(D, Math.max(0, daysBetween(startsOn, today) + 1))
  const phase = phaseOf({ startsOn, endsOn }, today)
  const cutoff = today < endsOn ? today : endsOn

  const totals = runningTotals(days, cutoff)
  const raisedToDate = totals.length > 0 ? totals[totals.length - 1].total : 0
  let giftsToDate = 0
  for (const d of days) if (d.day <= cutoff) giftsToDate += d.gifts

  const steady = round2((goal * e) / D)
  const difference = round2(raisedToDate - (goal * e) / D)
  // 1% of the goal, in cents, is the goal's own number.
  const standing = Math.round(Math.abs(difference) * 100) < goal ? "on" : difference > 0 ? "ahead" : "behind"

  let metOn: IsoDate | null = null
  if (cents(raisedToDate) >= cents(goal)) {
    let stretch: IsoDate | null = null
    for (const t of totals) {
      if (cents(t.total) >= cents(goal)) stretch = stretch ?? t.day
      else stretch = null
    }
    metOn = stretch
  }

  let forecast: Forecast | null = null
  // No forecast on the last day: "by December 31" said on December 31 is not a forecast.
  if (phase === "running" && D >= MIN_PACE_DAYS && e >= FORECAST_MIN_DAYS_GONE && e < D && giftsToDate >= FORECAST_MIN_GIFTS && metOn === null) {
    const rate = raisedToDate / e
    if (Number.isFinite(rate) && rate > 0) {
      const needed = Math.ceil(goal / rate)
      if (Number.isFinite(needed) && needed <= D) {
        forecast = { kind: "date", date: addDays(startsOn, Math.max(needed, 1) - 1) }
      } else {
        forecast = { kind: "amount", amount: round2(rate * D) }
      }
    }
  }

  return { windowDays: D, elapsed: e, phase, raisedToDate, giftsToDate, steady, difference, standing, metOn, forecast }
}

/** "$4,900": a worked-out figure rounded to $10 under $1,000, $100 under $100,000, else $1,000. No "about". */
export function aboutMoney(n: number): string {
  const abs = Math.abs(n)
  const step = abs < 1000 ? 10 : abs < 100000 ? 100 : 1000
  return money(Math.round(n / step) * step)
}
