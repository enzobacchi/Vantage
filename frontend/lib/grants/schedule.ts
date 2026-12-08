/**
 * What a repeating deadline makes, and the words about it. Pure; days are local "YYYY-MM-DD".
 */

import { countWord, fullDate, monthNear, yearOf } from "@/lib/donor-profile/format"
import { addMonths, monthName } from "@/lib/home/week"

import type { DueItem, Grant, IsoDate, PlannedRepeat, RepeatCadence, RepeatRule } from "./types"

/** A rule that would make more deadlines than this is refused (ten years of months). */
export const MAX_REPEATS = 120

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

function lastDayOf(firstOfMonth: IsoDate): number {
  const [y, m] = firstOfMonth.split("-").map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

/** The due day: `day` of the month holding `firstOfMonth`, or its last day when it is shorter. */
function dueIn(firstOfMonth: IsoDate, day: number): IsoDate {
  return `${firstOfMonth.slice(0, 8)}${pad(Math.min(day, lastDayOf(firstOfMonth)))}`
}

function quarterName(periodStart: IsoDate, today: IsoDate): string {
  const last = addMonths(periodStart, 2)
  const firstYear = yearOf(periodStart)
  const lastYear = yearOf(last)
  if (firstYear !== lastYear) return `${monthName(periodStart)} ${firstYear} to ${monthName(last)} ${lastYear}`
  const first = monthName(periodStart)
  const end = monthName(last)
  return firstYear === yearOf(today) ? `${first} to ${end}` : `${first} to ${end} ${firstYear}`
}

/**
 * One deadline per period, from the period holding `startsOn` to the one holding `endsOn`.
 * Monthly: "Reimbursement packet for November", due the 5th of December.
 * Quarterly: "Quarterly report for January to March", due the 15th of April.
 */
export function planRepeats(rule: RepeatRule, startsOn: IsoDate, endsOn: IsoDate, today: IsoDate): PlannedRepeat[] {
  if (endsOn < startsOn) return []
  const step = rule.cadence === "monthly" ? 1 : 3
  const out: PlannedRepeat[] = []
  let periodStart = `${startsOn.slice(0, 7)}-01`
  while (periodStart <= endsOn) {
    const name = rule.cadence === "monthly" ? monthNear(periodStart, today) : quarterName(periodStart, today)
    out.push({
      title: `${rule.label} for ${name}`,
      periodStart,
      dueOn: dueIn(addMonths(periodStart, step), rule.day),
    })
    periodStart = addMonths(periodStart, step)
    // The guard keeps a bad range from looping for ever; validation refuses anything over MAX_REPEATS.
    if (out.length > MAX_REPEATS) break
  }
  return out
}

/** Leaves out any period that already has a sent repeating deadline. */
export function repeatsToSave(planned: PlannedRepeat[], existing: DueItem[]): PlannedRepeat[] {
  const sent = new Set(existing.filter((i) => i.fromRepeat && i.sentAt && i.periodStart).map((i) => i.periodStart))
  return planned.filter((p) => !sent.has(p.periodStart))
}

type RuleFields = Pick<Grant, "repeat" | "startsOn" | "endsOn">

/** True for a new grant, when the rule itself differs, or when a repeating grant's dates move. */
export function ruleChanged(before: RuleFields | null, after: RuleFields): boolean {
  if (!before) return true
  const a = before.repeat
  const b = after.repeat
  if ((a === null) !== (b === null)) return true
  if (a && b && (a.cadence !== b.cadence || a.day !== b.day || a.label !== b.label)) return true
  if (a || b) return before.startsOn !== after.startsOn || before.endsOn !== after.endsOn
  return false
}

/** "That makes 12. The first is due February 5, 2027 and covers January; the last is due January 5, 2028." */
export function schedulePreview(planned: PlannedRepeat[], cadence: RepeatCadence, _today: IsoDate): string | null {
  if (planned.length === 0) return null
  const covers = (p: PlannedRepeat) =>
    cadence === "monthly" ? monthName(p.periodStart) : `${monthName(p.periodStart)} to ${monthName(addMonths(p.periodStart, 2))}`
  const first = planned[0]
  const last = planned[planned.length - 1]
  if (planned.length === 1) return `That makes one, due ${fullDate(first.dueOn)}, covering ${covers(first)}.`
  return `That makes ${countWord(planned.length)}. The first is due ${fullDate(first.dueOn)} and covers ${covers(first)}; the last is due ${fullDate(last.dueOn)}.`
}

/** "This replaces the 9 not sent yet. The 3 already sent stay as they are." */
export function replaceNote(existing: DueItem[]): string | null {
  const repeating = existing.filter((i) => i.fromRepeat)
  const sent = repeating.filter((i) => i.sentAt).length
  const unsent = repeating.length - sent
  if (unsent === 0) return null
  const first = `This replaces the ${unsent} not sent yet.`
  return sent > 0 ? `${first} The ${sent} already sent stay as they are.` : first
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st. */
export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  const suffix = ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"
  return `${n}${suffix}`
}

/** "Reimbursement packet by the 5th of each month, until January 2028". */
export function thenLine(rule: RepeatRule, lastDueOn: IsoDate | null, today: IsoDate): string {
  const base =
    rule.cadence === "monthly"
      ? `${rule.label} by the ${ordinal(rule.day)} of each month`
      : `${rule.label} by the ${ordinal(rule.day)}, every three months`
  return lastDueOn ? `${base}, until ${monthNear(lastDueOn, today)}` : base
}
