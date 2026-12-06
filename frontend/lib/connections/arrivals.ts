import { addDays, startOfLocalDayUtc } from "@/lib/home/week"

import type { Arrivals, Lane, Picture, QuickBooksState } from "./types"

/** The UTC instant the 7-day window opens: local midnight six days before `today` (today makes seven). */
export function windowStart(today: string, timeZone: string): Date {
  return startOfLocalDayUtc(addDays(today, -6), timeZone)
}

/** Gifts entered by hand or by voice in the window. */
export function typedIn(a: Arrivals): number {
  return a.bySource.manual.count + a.bySource.voice.count
}

/** Gifts in the window from sources this page does not name. */
export function otherCount(a: Arrivals): number {
  const known =
    a.bySource.quickbooks.count + a.bySource.manual.count + a.bySource.voice.count + a.bySource.csv_import.count
  return Math.max(0, a.windowTotal - known)
}

function later(a: string | null, b: string | null): string | null {
  if (a === null) return b
  if (b === null) return a
  return Date.parse(a) >= Date.parse(b) ? a : b
}

export function buildPicture(input: {
  qb: QuickBooksState
  lastSyncedAt: string | null
  arrivals: Arrivals | null
}): Picture {
  const { qb, lastSyncedAt, arrivals } = input
  const lanes: Lane[] = [
    { kind: "quickbooks", state: qb, lastSyncedAt, count: arrivals ? arrivals.bySource.quickbooks.count : null },
  ]
  if (!arrivals) return { lanes, empty: false }

  const { manual, voice, csv_import } = arrivals.bySource
  if (manual.lastAddedAt !== null || voice.lastAddedAt !== null) {
    lanes.push({
      kind: "hand",
      count: manual.count + voice.count,
      lastAddedAt: later(manual.lastAddedAt, voice.lastAddedAt),
    })
  }
  if (csv_import.lastAddedAt !== null) {
    lanes.push({ kind: "spreadsheet", count: csv_import.count, lastAddedAt: csv_import.lastAddedAt })
  }
  const other = otherCount(arrivals)
  if (other > 0) lanes.push({ kind: "other", count: other })

  return { lanes, empty: arrivals.allTimeTotal === 0 }
}
