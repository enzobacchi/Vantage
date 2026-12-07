/**
 * Dates in a note. Code reads the words the person used ("in two weeks",
 * "Friday", "Dec 19") because it is exact; the model's own date is only the
 * fallback. Today is always passed in as a local YYYY-MM-DD.
 */

import { addDays, addMonths, daysBetween, weekdayName } from "@/lib/home/week"

import { MAX_HAPPENED_DAYS_AGO } from "./types"

const MAX_FOLLOW_UP_DAYS_AHEAD = 730

export function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split("-").map(Number)
  if (m < 1 || m > 12 || d < 1) return false
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate()
}

function pad(n: number): string {
  return String(n).padStart(2, "0")
}

function buildDate(y: number, m: number, d: number): string | null {
  const s = `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}`
  return isValidDate(s) ? s : null
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  a: 1, an: 1, "a couple of": 2, "a couple": 2, "a few": 3,
}
const COUNT = "(\\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|an|a couple of|a couple|a few|a)"
const UNIT = "(day|days|week|weeks|month|months)"

function countOf(s: string): number {
  return /^\d+$/.test(s) ? Number(s) : (NUMBER_WORDS[s] ?? 0)
}

function shift(today: string, n: number, unit: string): string {
  if (unit.startsWith("day")) return addDays(today, n)
  if (unit.startsWith("week")) return addDays(today, n * 7)
  return addMonths(today, n)
}

const MONTH_INDEX: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6,
  july: 7, jul: 7, august: 8, aug: 8, september: 9, sept: 9, sep: 9, october: 10, oct: 10,
  november: 11, nov: 11, december: 12, dec: 12,
}
const MONTH_RE = "(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)"

const WEEKDAY_INDEX: Record<string, number> = {
  sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tues: 2, tue: 2, wednesday: 3, wed: 3,
  thursday: 4, thurs: 4, thur: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6,
}
const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

function normalise(phrase: string): string {
  let s = phrase
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.,;!?]+$/g, "")
  for (let i = 0; i < 3; i++) {
    const next = s.replace(/^(?:on|by|around|about|until|before|at)\s+/, "")
    if (next === s) break
    s = next
  }
  return s
}

function lastDayOfMonth(date: string): string {
  const first = `${date.slice(0, 7)}-01`
  return addDays(addMonths(first, 1), -1)
}

function monthDay(today: string, month: number, day: number, direction: "future" | "past"): string | null {
  const year = Number(today.slice(0, 4))
  if (direction === "future") {
    for (let y = year; y <= year + 8; y++) {
      const d = buildDate(y, month, day)
      if (d && d >= today) return d
    }
  } else {
    for (let y = year; y >= year - 8; y--) {
      const d = buildDate(y, month, day)
      if (d && d <= today) return d
    }
  }
  return null
}

function withYear(today: string, month: number, day: number, year: string | undefined, direction: "future" | "past"): string | null {
  if (!year) return monthDay(today, month, day, direction)
  const y = year.length === 2 ? 2000 + Number(year) : Number(year)
  return buildDate(y, month, day)
}

/**
 * The date a phrase means, or null. `direction` decides which way a weekday or
 * a month-and-day without a year points. "Next Friday" is the same as
 * "Friday": the first one after today.
 */
export function parseWhen(phrase: string, today: string, direction: "future" | "past"): string | null {
  const s = normalise(phrase)
  if (!s) return null

  if (s === "today" || s === "tonight" || /^this (?:morning|afternoon|evening)$/.test(s)) return today
  if (s === "tomorrow") return addDays(today, 1)
  if (s === "day after tomorrow" || s === "the day after tomorrow") return addDays(today, 2)
  if (s === "yesterday" || s === "last night") return addDays(today, -1)
  if (s === "day before yesterday" || s === "the day before yesterday") return addDays(today, -2)

  let m = new RegExp(`^in ${COUNT} ${UNIT}$`).exec(s)
  if (m) return countOf(m[1]) > 0 ? shift(today, countOf(m[1]), m[2]) : null
  m = new RegExp(`^${COUNT} ${UNIT} ago$`).exec(s)
  if (m) return countOf(m[1]) > 0 ? shift(today, -countOf(m[1]), m[2]) : null
  m = new RegExp(`^${COUNT} ${UNIT}$`).exec(s)
  if (m) return direction === "future" && countOf(m[1]) > 0 ? shift(today, countOf(m[1]), m[2]) : null

  if (s === "next week") return addDays(today, 7)
  if (s === "next month") return addMonths(today, 1)
  if (s === "last week") return addDays(today, -7)
  if (s === "last month") return addMonths(today, -1)
  if (/^(?:the )?end of (?:the |this )?month$/.test(s)) return lastDayOfMonth(today)
  if (/^(?:the )?end of next month$/.test(s)) return lastDayOfMonth(addMonths(`${today.slice(0, 7)}-01`, 1))

  m = /^(?:(this|next|last|coming) )?([a-z]+)$/.exec(s)
  if (m && m[2] in WEEKDAY_INDEX) {
    const target = WEEKDAY_INDEX[m[2]]
    const dow = WEEKDAY_NAMES.indexOf(weekdayName(today))
    const prefix = m[1]
    if (direction === "future") {
      if (prefix === "last") return null
      return addDays(today, ((target - dow + 6) % 7) + 1)
    }
    if (prefix === "next") return null
    if (prefix === "last") return addDays(today, -(((dow - target + 6) % 7) + 1))
    return addDays(today, -((dow - target + 7) % 7))
  }

  m = new RegExp(`^${MONTH_RE}\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?$`).exec(s)
  if (m) return withYear(today, MONTH_INDEX[m[1]], Number(m[2]), m[3], direction)
  m = new RegExp(`^(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH_RE}\\.?(?:,? (\\d{4}))?$`).exec(s)
  if (m) return withYear(today, MONTH_INDEX[m[2]], Number(m[1]), m[3], direction)
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}|\d{2}))?$/.exec(s)
  if (m) return withYear(today, Number(m[1]), Number(m[2]), m[3], direction)

  // A bare month for later ("in January", "early March", "next May"): the 1st of the next such month.
  // The 1st of the current month has passed, so the current month's name means next year's.
  m = new RegExp(`^(?:in )?(?:early |the start of |the beginning of )?(?:next )?${MONTH_RE}\\.?$`).exec(s)
  if (m) return direction === "future" ? monthDay(today, MONTH_INDEX[m[1]], 1, "future") : null

  return null
}

/** The follow-up date for a card: the words first, then the model's date. A past date is dropped. */
export function resolveFollowUp(
  phrase: string | null,
  modelDate: string | null,
  today: string,
): { date: string | null; droppedPast: boolean } {
  const read = phrase ? parseWhen(phrase, today, "future") : null
  const date = read ?? (isValidDate(modelDate) ? modelDate : null)
  if (!date) return { date: null, droppedPast: false }
  if (date < today) return { date: null, droppedPast: true }
  if (daysBetween(today, date) > MAX_FOLLOW_UP_DAYS_AHEAD) return { date: null, droppedPast: false }
  return { date, droppedPast: false }
}

/** The day the touchpoint happened: the words, then the model's date, else today. Never future, never too old. */
export function resolveHappened(phrase: string | null, modelDate: string | null, today: string): string {
  const read = phrase ? parseWhen(phrase, today, "past") : null
  const date = read ?? (isValidDate(modelDate) ? modelDate : null)
  if (!date || date > today) return today
  if (daysBetween(date, today) > MAX_HAPPENED_DAYS_AGO) return today
  return date
}

/** Follow-ups are stored at noon UTC so the day never shifts. */
export function followUpTimestamp(date: string): string {
  return `${date}T12:00:00.000Z`
}
