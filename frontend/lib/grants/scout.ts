/**
 * Every sentence Scout says on the Grants page. No model: each is filled in from database numbers.
 */

import { capitalise, countWord, longDate, lowerFirst, money } from "@/lib/donor-profile/format"
import { daysBetween, weekdayName } from "@/lib/home/week"

import { DUE_WINDOW_DAYS } from "./due"
import type { DueItem, DueSoonItem, IsoDate } from "./types"

/** "Lakeshore County's", "Rotary Clubs'". */
export function possessive(name: string): string {
  return /s$/i.test(name) ? `${name}'` : `${name}'s`
}

/** "Lakeshore County's reimbursement packet for November" (capitalise it at the start of a sentence). */
export function itemName(item: DueSoonItem): string {
  return `${possessive(item.funderName)} ${lowerFirst(item.title)}`
}

/** "today" · "tomorrow" · "on Saturday" (within six days) · "on December 15". */
export function dayPhrase(dueOn: IsoDate, today: IsoDate): string {
  const n = daysBetween(today, dueOn)
  if (n === 0) return "today"
  if (n === 1) return "tomorrow"
  if (n >= 2 && n <= 6) return `on ${weekdayName(dueOn)}`
  return `on ${longDate(dueOn, today)}`
}

/** "today" · "by tomorrow" · "in the next 12 days": from today to the last deadline covered. */
function windowPhrase(items: DueSoonItem[], today: IsoDate): string {
  const last = items[items.length - 1]
  const n = daysBetween(today, last.dueOn)
  if (n <= 0) return "today"
  if (n === 1) return items.every((i) => i.dueOn === last.dueOn) ? "tomorrow" : "by tomorrow"
  return `in the next ${countWord(n)} days`
}

/** Names with their day; the day is left out when all fall on today or all on tomorrow (the window already says it). */
function listOf(items: DueSoonItem[], today: IsoDate): string {
  const sameNearDay = items.every((i) => i.dueOn === items[0].dueOn) && daysBetween(today, items[0].dueOn) <= 1
  const parts = items.map((i) => (sameNearDay ? itemName(i) : `${itemName(i)} ${dayPhrase(i.dueOn, today)}`))
  if (parts.length === 1) return parts[0]
  return `${parts.slice(0, -1).join(", ")}, and ${parts[parts.length - 1]}`
}

function lateSentence(late: DueSoonItem[], today: IsoDate): string {
  if (late.length === 1) {
    const n = daysBetween(late[0].dueOn, today)
    return `${capitalise(itemName(late[0]))} is ${n} ${n === 1 ? "day" : "days"} late.`
  }
  return `${capitalise(countWord(late.length))} things are late, the oldest ${itemName(late[0])}.`
}

function alsoDue(rest: DueSoonItem[], today: IsoDate): string {
  if (rest.length <= 3) return `Also due: ${listOf(rest, today)}.`
  const first = rest[0]
  return `Also due: ${countWord(rest.length)} more ${windowPhrase(rest, today)}, starting with ${itemName(first)} ${dayPhrase(first.dueOn, today)}.`
}

/**
 * The one sentence under the header: the first of these that applies.
 * `dueSoon` is already selected and sorted (see `selectDueSoon`).
 */
export function summaryLine(
  input: { dueSoon: DueSoonItem[]; nextLater: DueSoonItem | null; stillToCome: number; activeCount: number; unsentCount: number },
  today: IsoDate
): string | null {
  if (input.activeCount === 0) return null
  const late = input.dueSoon.filter((i) => i.dueOn < today)
  const rest = input.dueSoon.filter((i) => i.dueOn >= today)

  if (late.length > 0) {
    const first = lateSentence(late, today)
    return rest.length > 0 ? `${first} ${alsoDue(rest, today)}` : first
  }

  if (rest.length === 1 && daysBetween(today, rest[0].dueOn) <= 1) {
    return `${capitalise(itemName(rest[0]))} is due ${dayPhrase(rest[0].dueOn, today)}.`
  }
  if (rest.length === 1) return `One thing is due ${windowPhrase(rest, today)}: ${listOf(rest, today)}.`
  if (rest.length <= 3 && rest.length > 0) {
    return `${capitalise(countWord(rest.length))} things are due ${windowPhrase(rest, today)}: ${listOf(rest, today)}.`
  }
  if (rest.length > 3) {
    const first = rest[0]
    return `${capitalise(countWord(rest.length))} things are due ${windowPhrase(rest, today)}, starting with ${itemName(first)} ${dayPhrase(first.dueOn, today)}.`
  }

  const none = `Nothing is due in the next ${DUE_WINDOW_DAYS} days.`
  if (input.nextLater) return `${none} The next is ${itemName(input.nextLater)} on ${longDate(input.nextLater.dueOn, today)}.`
  if (input.unsentCount > 0) return none
  if (Math.round(input.stillToCome * 100) > 0) return `Everything is sent. ${money(input.stillToCome)} is still to come across your grants.`
  return "Everything is sent and received."
}

/** "The last $10,000 is paid once this is in." / "$10,000 is paid once this is in." */
export function paymentFollowsLine(item: DueItem, stillToCome: number): string | null {
  if (item.paymentFollowsAmount === null) return null
  const amount = money(item.paymentFollowsAmount)
  if (Math.round(item.paymentFollowsAmount * 100) === Math.round(stillToCome * 100)) return `The last ${amount} is paid once this is in.`
  return `${amount} is paid once this is in.`
}
