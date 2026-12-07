/**
 * Scout's one sentence on the Tasks screen. No AI model: filled in from the counts.
 */

import { daysBetween, monthDay, weekdayName } from "@/lib/home/week"

import type { TaskCounts } from "./types"

const WORDS = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
] as const

/** One … Twelve as words, then digits. */
function count(n: number): string {
  return n >= 1 && n <= 12 ? WORDS[n] : String(n)
}

function nextUp(day: string, today: string): string {
  const days = daysBetween(today, day)
  if (days === 1) return "tomorrow"
  if (days >= 2 && days <= 6) return weekdayName(day)
  return monthDay(day)
}

/** Scout's one sentence, from the rows on screen. */
export function tasksSummary(counts: TaskCounts, today: string): string {
  const parts: string[] = []
  if (counts.overdue > 0) parts.push(`${count(counts.overdue)} ${counts.overdue === 1 ? "is" : "are"} overdue.`)
  if (counts.today > 0) parts.push(`${count(counts.today)} ${counts.today === 1 ? "is" : "are"} due today.`)
  if (parts.length > 0) return parts.join(" ")
  if (counts.upcoming > 0 && counts.nextDueDay) {
    return `Nothing is due today. Next up is ${nextUp(counts.nextDueDay, today)}.`
  }
  return "Nothing is waiting."
}
