import { addDays, localDate, monthDay, safeTimeZone } from "@/lib/home/week"

const MINUTE_MS = 60_000
const HOUR_MS = 3_600_000

export function count(n: number): string {
  return n.toLocaleString("en-US")
}

export function gifts(n: number): string {
  return `${count(n)} ${n === 1 ? "gift" : "gifts"}`
}

/** "December 2", with ", 2025" when the local year is not the year of `now`. */
export function day(iso: string, now: Date, timeZone: string): string {
  const tz = safeTimeZone(timeZone)
  const date = localDate(iso, tz)
  const year = date.slice(0, 4)
  const thisYear = localDate(now, tz).slice(0, 4)
  return year === thisYear ? monthDay(date) : `${monthDay(date)}, ${year}`
}

/**
 * "just now", "8 minutes ago", "3 hours ago" (under 24 hours), "yesterday", then the day.
 * From 24 hours on, "yesterday" is said only when the instant falls on the previous local
 * calendar day, so something two calendar days back never reads as yesterday.
 */
export function ago(iso: string | null, now: Date, timeZone: string): string | null {
  if (iso === null) return null
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return null
  const tz = safeTimeZone(timeZone)
  const elapsed = now.getTime() - then
  if (elapsed < MINUTE_MS) return "just now"
  if (elapsed < HOUR_MS) {
    const m = Math.floor(elapsed / MINUTE_MS)
    return m === 1 ? "1 minute ago" : `${m} minutes ago`
  }
  if (elapsed < 24 * HOUR_MS) {
    const h = Math.floor(elapsed / HOUR_MS)
    return h === 1 ? "1 hour ago" : `${h} hours ago`
  }
  if (localDate(iso, tz) === addDays(localDate(now, tz), -1)) return "yesterday"
  return day(iso, now, tz)
}
