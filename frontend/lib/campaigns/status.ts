/**
 * Which phase a campaign is in, what its card shows, and which campaign leads.
 * Pure: every function takes `today` as an argument. See
 * `design-system/vantage/pages/campaigns.md`.
 */

import { capitalise, countWord, yearOf } from "@/lib/donor-profile/format"
import { addDays, daysBetween } from "@/lib/home/week"

import type { Campaign, IsoDate, Phase } from "./types"

type Dates = Pick<Campaign, "startsOn" | "endsOn">

/** Shortest window that gets a pace line and a chart. */
export const MIN_PACE_DAYS = 14

export function phaseOf(c: Dates, today: IsoDate): Phase {
  if (c.startsOn && c.startsOn > today) return "upcoming"
  if (c.endsOn && c.endsOn < today) return "finished"
  return "running"
}

/** Has a goal or a start or an end. Only these appear as cards. */
export function isSetUp(c: Pick<Campaign, "goal" | "startsOn" | "endsOn">): boolean {
  return c.goal !== null || c.startsOn !== null || c.endsOn !== null
}

/** Days from today to the end: 0 on the last day, negative once it is over, null without an end. */
export function daysLeft(c: Pick<Campaign, "endsOn">, today: IsoDate): number | null {
  return c.endsOn ? daysBetween(today, c.endsOn) : null
}

/** Days from start to end, both included; null unless both dates are set and in order. */
export function windowDays(c: Dates): number | null {
  if (!c.startsOn || !c.endsOn) return null
  const n = daysBetween(c.startsOn, c.endsOn) + 1
  return n >= 1 ? n : null
}

/** The same calendar day a year later; 29 February becomes 28 February (as Postgres does, so "a year or less" agrees with `campaign_prior_year_people`). */
export function addOneYear(date: IsoDate): IsoDate {
  const [y, m, d] = date.split("-").map(Number)
  const lastDay = new Date(Date.UTC(y + 1, m, 0, 12)).getUTCDate()
  const pad = (n: number, w = 2) => String(n).padStart(w, "0")
  return `${pad(y + 1, 4)}-${pad(m)}-${pad(Math.min(d, lastDay))}`
}

/** The same calendar day a year earlier; 29 February becomes 28 February (as Postgres does). */
function minusOneYear(date: IsoDate): IsoDate {
  const [y, m, d] = date.split("-").map(Number)
  const lastDay = new Date(Date.UTC(y - 1, m, 0, 12)).getUTCDate()
  const pad = (n: number, w = 2) => String(n).padStart(w, "0")
  return `${pad(y - 1, 4)}-${pad(m)}-${pad(Math.min(d, lastDay))}`
}

/**
 * Last year's dates for a campaign. Must stay in step with
 * `campaign_prior_year_people`: the start moves back a year, and the end is
 * "the day after, a year back, minus a day" so a leap day is not lost.
 */
export function priorYearWindow(startsOn: IsoDate, endsOn: IsoDate): { from: IsoDate; to: IsoDate } {
  return { from: minusOneYear(startsOn), to: addDays(minusOneYear(addDays(endsOn, 1)), -1) }
}

export type CardParts = {
  bar: boolean
  pace: boolean
  chart: boolean
  priorYear: boolean
  /** The screen must load the daily rows. */
  needsDays: boolean
}

export function cardParts(c: Pick<Campaign, "goal" | "startsOn" | "endsOn">, today: IsoDate): CardParts {
  const hasGoal = c.goal !== null
  const both = c.startsOn !== null && c.endsOn !== null
  const days = windowDays(c)
  const phase = phaseOf(c, today)
  const pace = hasGoal && both && days !== null && days >= MIN_PACE_DAYS
  return {
    bar: hasGoal,
    pace,
    chart: pace && phase !== "upcoming",
    priorYear: phase === "running" && both && c.endsOn! < addOneYear(c.startsOn!),
    needsDays: hasGoal && both && days !== null,
  }
}

function byName(a: Campaign, b: Campaign): number {
  return a.name.localeCompare(b.name, "en", { sensitivity: "base" })
}

function byRaisedThenName(a: Campaign, b: Campaign): number {
  return b.raised - a.raised || byName(a, b)
}

/** Soonest end first, no end last (then most raised, then name). */
function runningOrder(a: Campaign, b: Campaign): number {
  if (a.endsOn && b.endsOn) return a.endsOn.localeCompare(b.endsOn) || byRaisedThenName(a, b)
  if (a.endsOn) return -1
  if (b.endsOn) return 1
  return byRaisedThenName(a, b)
}

function upcomingOrder(a: Campaign, b: Campaign): number {
  return (a.startsOn ?? "").localeCompare(b.startsOn ?? "") || byName(a, b)
}

function finishedOrder(a: Campaign, b: Campaign): number {
  return (b.endsOn ?? "").localeCompare(a.endsOn ?? "") || byName(a, b)
}

/** The campaign opened in full, or null when none is set up. */
export function pickLead(campaigns: Campaign[], today: IsoDate, requestedId?: string | null): string | null {
  const setUp = campaigns.filter(isSetUp)
  if (requestedId) {
    const asked = setUp.find((c) => c.id === requestedId)
    if (asked) return asked.id
  }
  const running = setUp.filter((c) => phaseOf(c, today) === "running")

  const planned = running
    .filter((c) => c.goal !== null && c.startsOn && c.endsOn)
    .sort((a, b) => a.endsOn!.localeCompare(b.endsOn!) || byRaisedThenName(a, b))
  if (planned.length > 0) return planned[0].id

  const others = [...running].sort(runningOrder)
  if (others.length > 0) return others[0].id

  const upcoming = setUp.filter((c) => phaseOf(c, today) === "upcoming").sort(upcomingOrder)
  if (upcoming.length > 0) return upcoming[0].id

  const finished = setUp.filter((c) => phaseOf(c, today) === "finished").sort(finishedOrder)
  return finished.length > 0 ? finished[0].id : null
}

/** Set-up campaigns other than the lead: running, then not started, then finished. */
export function otherCampaigns(campaigns: Campaign[], leadId: string | null, today: IsoDate): Campaign[] {
  const rest = campaigns.filter((c) => isSetUp(c) && c.id !== leadId)
  const of = (phase: Phase) => rest.filter((c) => phaseOf(c, today) === phase)
  return [
    ...of("running").sort(runningOrder),
    ...of("upcoming").sort(upcomingOrder),
    ...of("finished").sort(finishedOrder),
  ]
}

/** Labels with no goal and no dates: most raised first, then name. */
export function noGoalYet(campaigns: Campaign[]): Campaign[] {
  return campaigns.filter((c) => !isSetUp(c)).sort(byRaisedThenName)
}

export function headerLine(campaigns: Campaign[], today: IsoDate): string | null {
  if (campaigns.length === 0) return null
  const setUp = campaigns.filter(isSetUp)
  if (setUp.length === 0) {
    const n = campaigns.length
    return n === 1 ? "1 campaign, no goal yet" : `${n.toLocaleString("en-US")} campaigns, none with a goal yet`
  }
  let running = 0
  let upcoming = 0
  let finishedThisYear = 0
  for (const c of setUp) {
    const phase = phaseOf(c, today)
    if (phase === "running") running += 1
    else if (phase === "upcoming") upcoming += 1
    else if (c.endsOn && yearOf(c.endsOn) === yearOf(today)) finishedThisYear += 1
  }
  const parts: string[] = []
  if (running > 0) parts.push(`${countWord(running)} running`)
  if (upcoming > 0) parts.push(`${countWord(upcoming)} starting soon`)
  if (finishedThisYear > 0) parts.push(`${countWord(finishedThisYear)} finished this year`)
  return parts.length === 0 ? "None running" : capitalise(parts.join(", "))
}
