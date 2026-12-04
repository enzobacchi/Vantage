/**
 * Words and figures for the Campaigns screen. Pure; dates are local "YYYY-MM-DD" days.
 */

import { fullDate, longDate, money, monthNear, shortDate, yearOf } from "@/lib/donor-profile/format"
import { monthDay } from "@/lib/home/week"

import { daysLeft, phaseOf } from "./status"
import type { Campaign, IsoDate, LargestGift, PriorYearList, PriorYearPerson } from "./types"

/** More than this many days away, an end is said as a month. */
const FAR_END_DAYS = 60

function cents(n: number): number {
  return Math.round(n * 100)
}

function count(n: number, singular: string, pluralForm: string = `${singular}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? singular : pluralForm}`
}

/** Whole percent: rounded down below the goal so it never reads 100 early; the true whole percent at or above. */
export function percentOf(raised: number, goal: number): number {
  const g = cents(goal)
  const r = cents(raised)
  if (g <= 0 || r <= 0) return 0
  if (r >= g) return Math.round((r * 100) / g)
  return Math.floor((r * 100) / g)
}

/** 0 to 100, for the width of the bar. */
export function barPercent(raised: number, goal: number): number {
  const g = cents(goal)
  const r = cents(raised)
  if (g <= 0 || r <= 0) return 0
  return Math.min(100, (r * 100) / g)
}

/** "November 1 to December 31", "Since November 1", "Until December 31". */
export function datesLine(c: Pick<Campaign, "startsOn" | "endsOn">, today: IsoDate): string | null {
  if (c.startsOn && c.endsOn) return `${longDate(c.startsOn, today)} to ${longDate(c.endsOn, today)}`
  if (c.startsOn) return `Since ${longDate(c.startsOn, today)}`
  if (c.endsOn) return `Until ${longDate(c.endsOn, today)}`
  return null
}

function daysLeftText(n: number): string {
  if (n <= 0) return "Last day"
  return n === 1 ? "1 day left" : `${n.toLocaleString("en-US")} days left`
}

/** The outlined pill on the lead card; none for a running campaign with no end. */
export function leadPill(c: Pick<Campaign, "startsOn" | "endsOn">, today: IsoDate): string | null {
  const phase = phaseOf(c, today)
  if (phase === "upcoming") return c.startsOn ? `Starts ${longDate(c.startsOn, today)}` : null
  if (phase === "finished") return c.endsOn ? `Finished ${longDate(c.endsOn, today)}` : null
  const left = daysLeft(c, today)
  return left === null ? null : daysLeftText(left)
}

/**
 * The status on an "other campaigns" panel. For a finished campaign that reached its goal, `goalMet` is true
 * and the screen adds ", goal met" in green with a check; it is not part of `text`.
 */
export function otherStatus(
  c: Pick<Campaign, "goal" | "raised" | "startsOn" | "endsOn">,
  today: IsoDate
): { text: string; goalMet: boolean } {
  const phase = phaseOf(c, today)
  if (phase === "upcoming") return { text: c.startsOn ? `Starts ${longDate(c.startsOn, today)}` : "Not started", goalMet: false }
  if (phase === "finished") {
    return {
      text: c.endsOn ? `Finished in ${monthNear(c.endsOn, today)}` : "Finished",
      goalMet: c.goal !== null && cents(c.raised) >= cents(c.goal),
    }
  }
  const left = daysLeft(c, today)
  if (left === null) return { text: "No end date", goalMet: false }
  if (left > FAR_END_DAYS) return { text: `Ends ${monthNear(c.endsOn!, today)}`, goalMet: false }
  return { text: daysLeftText(left), goalMet: false }
}

/** "$182,000 raised" and, with a goal, "of $250,000 · $68,000 to go". */
export function amountsLine(c: Pick<Campaign, "goal" | "raised">): { raised: string; rest: string | null } {
  const raised = `${money(c.raised)} raised`
  if (c.goal === null) return { raised, rest: null }
  const diff = cents(c.raised) - cents(c.goal)
  const of = `of ${money(c.goal)}`
  if (diff === 0) return { raised, rest: `${of} · goal met` }
  if (diff > 0) return { raised, rest: `${of} · ${money(diff / 100)} over` }
  return { raised, rest: `${of} · ${money(-diff / 100)} to go` }
}

/** "$12,300 from 41 gifts · last gift Nov 28". */
export function noGoalLine(c: Pick<Campaign, "raised" | "gifts" | "lastGiftOn">, today: IsoDate): string {
  if (c.gifts <= 0) return "No gifts yet"
  const base = `${money(c.raised)} from ${count(c.gifts, "gift")}`
  return c.lastGiftOn ? `${base} · last gift ${shortDate(c.lastGiftOn, today)}` : base
}

/** "Gave $2,500 on December 20, 2025" or "Gave $3,100 in 3 gifts". */
export function priorYearRowLine(p: PriorYearPerson): string {
  if (p.gifts === 1) return `Gave ${money(p.total)} on ${fullDate(p.largestDate)}`
  return `Gave ${money(p.total)} in ${p.gifts.toLocaleString("en-US")} gifts`
}

/** "86 people · $131,750 between them, November 1 to December 31, 2025". */
export function priorYearSummary(list: PriorYearList): string {
  const sameYear = yearOf(list.from) === yearOf(list.to)
  const from = sameYear ? monthDay(list.from) : fullDate(list.from)
  return `${count(list.people, "person", "people")} · ${money(list.total)} between them, ${from} to ${fullDate(list.to)}`
}

export function largestGiftText(l: LargestGift): { amount: string; who: string | null; donorId: string | null } {
  const amount = money(l.amount)
  if (l.anonymous) return { amount, who: "given anonymously", donorId: null }
  if (!l.donorName) return { amount, who: null, donorId: null }
  return { amount, who: l.donorName, donorId: l.donorId }
}

/** The bar's label for a screen reader: "Year-end 2026: $68,400 of $100,000, 68 percent". */
export function progressLabel(c: Pick<Campaign, "name" | "goal" | "raised">): string {
  if (c.goal === null) return `${c.name}: ${money(c.raised)} raised`
  return `${c.name}: ${money(c.raised)} of ${money(c.goal)}, ${percentOf(c.raised, c.goal)} percent`
}
