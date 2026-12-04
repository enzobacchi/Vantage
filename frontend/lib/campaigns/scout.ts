/**
 * Scout's one line for a campaign, filled in from database numbers (no AI model).
 * The "Scout's words" table of `design-system/vantage/pages/campaigns.md`, first row that applies.
 */

import { longDate, money } from "@/lib/donor-profile/format"
import { daysBetween } from "@/lib/home/week"

import { aboutMoney, type Pace } from "./pace"
import { daysLeft, MIN_PACE_DAYS, phaseOf } from "./status"
import type { Campaign, IsoDate } from "./types"

function cents(n: number): number {
  return Math.round(n * 100)
}

/** Whole dollars for an amount the database holds exactly. */
function exact(n: number): string {
  return money(Math.round(n))
}

function giftsText(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "gift" : "gifts"}`
}

/** "with 208 days left" in the middle of a sentence; the last day is said on its own. */
function daysLeftClause(left: number): string {
  return left === 1 ? "1 day left" : `${left.toLocaleString("en-US")} days left`
}

/**
 * `pace` is null when the daily rows are not available; the plain forms then
 * use `c.raised`.
 */
export function scoutLine(c: Campaign, pace: Pace | null, today: IsoDate): string {
  const phase = phaseOf(c, today)

  if (phase === "upcoming") return `Starts on ${longDate(c.startsOn!, today)}.`

  if (phase === "finished") {
    const when = `Finished on ${longDate(c.endsOn!, today)}.`
    if (c.goal === null) return `${when} ${exact(c.raised)} raised from ${giftsText(c.gifts)}.`
    const diff = cents(c.raised) - cents(c.goal)
    if (diff > 0) return `${when} ${exact(c.raised)} raised, ${exact(diff / 100)} over the goal.`
    if (diff === 0) return `${when} ${exact(c.raised)} raised, the goal exactly.`
    return `${when} ${exact(c.raised)} raised, ${exact(-diff / 100)} short of the goal.`
  }

  // Running from here.
  const left = daysLeft(c, today)
  const hasPace =
    pace !== null && c.goal !== null && c.startsOn !== null && c.endsOn !== null && pace.windowDays >= MIN_PACE_DAYS

  if (pace !== null && c.goal !== null && c.startsOn !== null && c.endsOn !== null && pace.metOn) {
    const spare = daysBetween(pace.metOn, c.endsOn)
    const met = `The goal was met on ${longDate(pace.metOn, today)}`
    if (spare <= 0) return `${met}, the last day.`
    return `${met}, with ${spare === 1 ? "1 day" : `${spare.toLocaleString("en-US")} days`} to spare.`
  }

  if (hasPace && pace && c.goal !== null) {
    if (pace.giftsToDate === 0) {
      return `Nothing has arrived yet. A steady pace would be about ${aboutMoney(pace.steady)} by today.`
    }
    const amount = exact(Math.abs(pace.difference))
    let line =
      pace.standing === "on"
        ? "You are right on a steady pace."
        : pace.standing === "ahead"
          ? `You are ${amount} ahead of a steady pace.`
          : `You are ${amount} behind a steady pace.`
    const f = pace.forecast
    if (f?.kind === "date") {
      line += ` If giving holds at this rate, the goal is met around ${longDate(f.date, today)}.`
    } else if (f?.kind === "amount") {
      line += ` If giving holds at this rate, you would reach about ${aboutMoney(f.amount)} by ${longDate(c.endsOn!, today)}.`
    }
    return line
  }

  const lastDay = left === 0
  const tail = lastDay ? " Today is the last day." : ""

  if (c.gifts === 0 && cents(c.raised) === 0) {
    if (left === null) return "Nothing has arrived yet."
    return lastDay ? "Nothing has arrived yet. Today is the last day." : `Nothing has arrived yet. ${daysLeftClause(left)}.`
  }

  if (c.goal !== null) {
    const diff = cents(c.raised) - cents(c.goal)
    if (diff >= 0) {
      return diff === 0
        ? `The goal is met. ${exact(c.raised)} raised.`
        : `The goal is met. ${exact(c.raised)} raised, ${exact(diff / 100)} over.`
    }
    const base = `${exact(c.raised)} raised and ${exact(-diff / 100)} to go`
    if (left === null || lastDay) return `${base}.${tail}`
    return `${base}, with ${daysLeftClause(left)}.`
  }

  const base = `${exact(c.raised)} raised from ${giftsText(c.gifts)}`
  if (left === null) return `${base} so far.`
  return lastDay ? `${base}.${tail}` : `${base}, with ${daysLeftClause(left)}.`
}
