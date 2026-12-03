/**
 * Calendar helpers for the Home screen. Dates are local "YYYY-MM-DD" strings;
 * arithmetic goes through UTC-noon Date objects so DST never shifts a day.
 */

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const

const DAY_MS = 86_400_000

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.trim() === "") return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz })
    return true
  } catch {
    return false
  }
}

export function safeTimeZone(tz: unknown): string {
  return isValidTimeZone(tz) ? tz : "UTC"
}

function parseDate(date: string): Date {
  return new Date(`${date}T12:00:00Z`)
}

function pad(n: number, width = 2): string {
  return String(n).padStart(width, "0")
}

function formatDate(d: Date): string {
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

function wallClock(instant: Date, timeZone: string): WallClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(instant)
  const get = (type: string): number => {
    const part = parts.find((p) => p.type === type)
    return part ? Number(part.value) : 0
  }
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour") % 24,
    minute: get("minute"),
    second: get("second"),
  }
}

export function localDate(instant: Date | string, timeZone: string): string {
  const d = typeof instant === "string" ? new Date(instant) : instant
  const w = wallClock(d, timeZone)
  return `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`
}

export function localHour(instant: Date, timeZone: string): number {
  return wallClock(instant, timeZone).hour
}

export function addDays(date: string, n: number): string {
  const d = parseDate(date)
  d.setUTCDate(d.getUTCDate() + n)
  return formatDate(d)
}

export function addMonths(date: string, n: number): string {
  const d = parseDate(date)
  const total = d.getUTCFullYear() * 12 + d.getUTCMonth() + n
  const year = Math.floor(total / 12)
  const month = total - year * 12
  const lastDay = new Date(Date.UTC(year, month + 1, 0, 12)).getUTCDate()
  const day = Math.min(d.getUTCDate(), lastDay)
  return `${pad(year, 4)}-${pad(month + 1)}-${pad(day)}`
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / DAY_MS)
}

/** The Monday on or before `today`. */
export function weekStart(today: string): string {
  const dow = parseDate(today).getUTCDay()
  return addDays(today, -((dow + 6) % 7))
}

/** The UTC instant of 00:00 local time on `date` in `timeZone`. */
export function startOfLocalDayUtc(date: string, timeZone: string): Date {
  const [y, m, d] = date.split("-").map(Number)
  const target = Date.UTC(y, m - 1, d)
  let t = target
  for (let i = 0; i < 4; i++) {
    const w = wallClock(new Date(t), timeZone)
    const wall = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second)
    const diff = wall - target
    if (diff === 0) break
    t -= diff
  }
  return new Date(t)
}

export function weekdayName(date: string): string {
  return WEEKDAYS[parseDate(date).getUTCDay()]
}

export function monthName(date: string): string {
  return MONTHS[parseDate(date).getUTCMonth()]
}

export function monthYear(date: string): string {
  return `${monthName(date)} ${parseDate(date).getUTCFullYear()}`
}

export function monthDay(date: string): string {
  return `${monthName(date)} ${parseDate(date).getUTCDate()}`
}

export function relativeDay(date: string, today: string): string {
  const diff = daysBetween(date, today)
  if (diff === 0) return "today"
  if (diff === 1) return "yesterday"
  if (diff >= 2 && diff <= 6) return weekdayName(date)
  return monthDay(date)
}

export interface TouchpointRow {
  createdBy: string | null
  /** ISO instant */
  createdAt: string
  kindLabel: string
  donorName: string | null
}

export interface WeekPanel {
  userId: string
  name: string
  count: number
  latest: { kindLabel: string; donorName: string | null; when: string }
}

export function groupTouchpointsByPerson(
  rows: TouchpointRow[],
  people: Record<string, string>,
  opts: { today: string; timeZone: string }
): WeekPanel[] {
  const byUser = new Map<string, { count: number; latest: TouchpointRow; latestMs: number }>()
  for (const row of rows) {
    if (!row.createdBy) continue
    const ms = Date.parse(row.createdAt)
    const entry = byUser.get(row.createdBy)
    if (!entry) {
      byUser.set(row.createdBy, { count: 1, latest: row, latestMs: ms })
      continue
    }
    entry.count += 1
    if (ms > entry.latestMs) {
      entry.latest = row
      entry.latestMs = ms
    }
  }

  const panels: WeekPanel[] = []
  for (const [userId, entry] of byUser) {
    panels.push({
      userId,
      name: people[userId] ?? "A teammate",
      count: entry.count,
      latest: {
        kindLabel: entry.latest.kindLabel,
        donorName: entry.latest.donorName,
        when: relativeDay(localDate(entry.latest.createdAt, opts.timeZone), opts.today),
      },
    })
  }
  panels.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "en"))
  return panels
}

export function latestLine(p: WeekPanel["latest"]): string {
  const kind = p.kindLabel.charAt(0).toUpperCase() + p.kindLabel.slice(1)
  return p.donorName ? `${kind} with ${p.donorName}, ${p.when}` : `${kind}, ${p.when}`
}
