/**
 * Which deadlines are due soon, and the words on a due card. Pure; days are local "YYYY-MM-DD".
 * "Due" wording itself is the app's one rule in `lib/tasks/due.ts`.
 */

import { longDate } from "@/lib/donor-profile/format"
import { addDays, daysBetween } from "@/lib/home/week"
import { dueLabel } from "@/lib/tasks/due"

import type { DueItem, DueSoonItem, IsoDate } from "./types"

/** Due soon covers everything late and everything due within this many days. */
export const DUE_WINDOW_DAYS = 30
/** Cards shown before "Show all". */
export const DUE_SOON_CAP = 6

/** "5 days left" · "1 day left" · "Due today" · "1 day late" · "3 days late". */
export function daysPill(dueOn: IsoDate, today: IsoDate): { text: string; late: boolean } {
  const n = daysBetween(today, dueOn)
  if (n === 0) return { text: "Due today", late: false }
  if (n > 0) return { text: `${n} ${n === 1 ? "day" : "days"} left`, late: false }
  return { text: `${-n} ${n === -1 ? "day" : "days"} late`, late: true }
}

/** "Due December 5" · "Due today" · "Was due November 4". */
export function dueWords(dueOn: IsoDate, today: IsoDate): string {
  return dueLabel(dueOn, today)
}

function byDueThenName(a: DueSoonItem, b: DueSoonItem): number {
  return a.dueOn.localeCompare(b.dueOn) || a.funderName.localeCompare(b.funderName) || a.title.localeCompare(b.title)
}

/** Unsent deadlines that are late or due within 30 days, soonest first. */
export function selectDueSoon(items: DueSoonItem[], today: IsoDate): DueSoonItem[] {
  const last = addDays(today, DUE_WINDOW_DAYS)
  return items.filter((i) => i.sentAt === null && i.dueOn <= last).sort(byDueThenName)
}

/** The earliest unsent deadline after the window, or null. */
export function nextAfterWindow(items: DueSoonItem[], today: IsoDate): DueSoonItem | null {
  const last = addDays(today, DUE_WINDOW_DAYS)
  const later = items.filter((i) => i.sentAt === null && i.dueOn > last).sort(byDueThenName)
  return later[0] ?? null
}

/** "Reimbursement packet for October went out on November 4." The sent one before it, of the same kind. */
export function previousSentLine(item: DueItem, grantItems: DueItem[], today: IsoDate): string | null {
  const before = grantItems
    .filter((i) => i.grantId === item.grantId && i.fromRepeat === item.fromRepeat && i.sentAt !== null && i.dueOn < item.dueOn)
    .sort((a, b) => b.dueOn.localeCompare(a.dueOn))[0]
  if (!before || !before.sentOn) return null
  return `${before.title} went out on ${longDate(before.sentOn, today)}.`
}
