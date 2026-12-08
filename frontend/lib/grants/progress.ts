/**
 * Progress against what was awarded, and the grant card's headline words. Pure.
 */

import { capitalise, longDate, lowerFirst, money, monthAndYear, plural } from "@/lib/donor-profile/format"
import { barPercent, percentOf } from "@/lib/campaigns/format"

import type { DueItem, Grant, GrantKind, GrantTotals, IsoDate } from "./types"

function cents(n: number): number {
  return Math.round(n * 100)
}

/** Whole percent (rounded down below the amount), bar width 0–100, and the gap either way. */
export function progressOf(
  awarded: number,
  received: number
): { percent: number; bar: number; stillToCome: number; over: number } {
  const a = cents(awarded)
  const r = cents(received)
  return {
    percent: percentOf(received, awarded),
    bar: barPercent(received, awarded),
    stillToCome: Math.max(0, a - r) / 100,
    over: Math.max(0, r - a) / 100,
  }
}

/** { figure: "$41,200", rest: "reimbursed of $120,000", toCome: "$78,800 still to come" }. */
export function progressWords(
  kind: GrantKind,
  awarded: number,
  received: number
): { figure: string; rest: string; toCome: string } {
  const p = progressOf(awarded, received)
  const verb = kind === "reimbursement" ? "reimbursed" : "received"
  const toCome =
    p.over > 0 ? `${money(p.over)} more than awarded` : p.stillToCome > 0 ? `${money(p.stillToCome)} still to come` : "Fully received"
  return { figure: money(received), rest: `${verb} of ${money(awarded)}`, toCome }
}

/** "Lakeshore County: $41,200 reimbursed of $120,000, 34 percent". */
export function progressLabel(funderName: string, kind: GrantKind, awarded: number, received: number): string {
  const w = progressWords(kind, awarded, received)
  return `${funderName}: ${w.figure} ${w.rest}, ${progressOf(awarded, received).percent} percent`
}

export function kindName(kind: GrantKind): string {
  return kind === "reimbursement" ? "Reimbursement contract" : "Award"
}

export function historyTitle(kind: GrantKind): string {
  return kind === "reimbursement" ? "Sent so far" : "So far"
}

export function defaultLabel(kind: GrantKind): string {
  return kind === "reimbursement" ? "Reimbursement packet" : "Report"
}

/** "Reimbursement contract · January 2027 to December 2027" or "Award · Since March 1". */
export function periodLine(grant: Pick<Grant, "kind" | "startsOn" | "endsOn">, today: IsoDate): string {
  const name = kindName(grant.kind)
  if (grant.endsOn) return `${name} · ${monthAndYear(grant.startsOn)} to ${monthAndYear(grant.endsOn)}`
  return `${name} · Since ${longDate(grant.startsOn, today)}`
}

/** The end date has passed and nothing is left unsent. */
export function isFinished(grant: Pick<Grant, "endsOn">, totals: Pick<GrantTotals, "unsentCount">, today: IsoDate): boolean {
  return grant.endsOn !== null && grant.endsOn < today && totals.unsentCount === 0
}

/** "Two grants · $160,000 awarded · $71,200 received so far"; null with no active grants. */
export function headerLine(active: { awarded: number; received: number }[]): string | null {
  if (active.length === 0) return null
  const awarded = active.reduce((sum, g) => sum + cents(g.awarded), 0) / 100
  const received = active.reduce((sum, g) => sum + cents(g.received), 0) / 100
  return `${capitalise(plural(active.length, "grant"))} · ${money(awarded)} awarded · ${money(received)} received so far`
}

/** "Still to come: $10,000 after the final report." From the earliest unsent one-off that has a payment after it. */
export function stillToComeAfter(items: DueItem[], stillToCome: number, _today: IsoDate): string | null {
  if (cents(stillToCome) <= 0) return null
  const next = items
    .filter((i) => !i.fromRepeat && i.sentAt === null && i.paymentFollowsAmount !== null && i.paymentFollowsAmount > 0)
    .sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title))[0]
  if (!next || next.paymentFollowsAmount === null) return null
  const amount = Math.min(cents(next.paymentFollowsAmount), cents(stillToCome)) / 100
  return `Still to come: ${money(amount)} after the ${lowerFirst(next.title)}.`
}

