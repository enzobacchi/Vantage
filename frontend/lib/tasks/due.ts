/**
 * The one rule for "due" that Home, the donor profile and Tasks share.
 * Days are local "YYYY-MM-DD" strings in the viewer's time zone.
 */

import { daysBetween, localDate } from "@/lib/home/week"
import { longDate } from "@/lib/donor-profile/format"

import type { DueState } from "./types"

/** The local calendar day of a stored instant in the viewer's time zone; null when it cannot be read. */
export function dueDay(instant: string | null | undefined, timeZone: string): string | null {
  if (typeof instant !== "string" || instant.trim() === "") return null
  if (Number.isNaN(Date.parse(instant))) return null
  return localDate(instant, timeZone)
}

export function dueState(day: string, today: string): DueState {
  if (day < today) return "overdue"
  if (day === today) return "today"
  return "upcoming"
}

/** Due today or earlier: what Home counts as "follow-up due". */
export function isDue(day: string, today: string): boolean {
  return day <= today
}

/** "Due today" · "Due tomorrow" · "Due December 12" · "Due yesterday" · "Was due November 4". */
export function dueLabel(day: string, today: string): string {
  const days = daysBetween(today, day)
  if (days === 0) return "Due today"
  if (days === 1) return "Due tomorrow"
  if (days > 1) return `Due ${longDate(day, today)}`
  if (days === -1) return "Due yesterday"
  return `Was due ${longDate(day, today)}`
}
