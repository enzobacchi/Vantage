/**
 * How a spreadsheet cell becomes an amount, a day, a payment method or a kind of donor.
 * Pure: no database, no browser. The wizard reads cells with the parse* functions; the
 * server checks what the browser sent with the check* functions, so neither trusts the other.
 */

import { isGiftDate, MAX_GIFT_AMOUNT } from "@/lib/giving/add-gift"
import type { IsoDate } from "@/lib/giving/types"

export type AmountProblem = "empty" | "not_a_number" | "negative" | "zero" | "decimals" | "too_large"
export type AmountResult = { ok: true; amount: number } | { ok: false; problem: AmountProblem }

export type DateProblem = "empty" | "not_a_date" | "out_of_range"
export type DateResult = { ok: true; date: IsoDate } | { ok: false; problem: DateProblem }

/** Digits in groups of three with commas, or plain digits, then optional decimals. */
const NUMBER = /^(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/

/**
 * "$1,234.56" -> 1234.56. Reads a dollar sign, thousands commas and a currency word;
 * names what is wrong otherwise. Never guesses: "1,23" and "1.234,56" are refused.
 */
export function parseAmount(text: string | null | undefined): AmountResult {
  let cell = (text ?? "").trim()
  if (cell === "") return { ok: false, problem: "empty" }

  let negative = false
  const bracketed = /^\((.*)\)$/.exec(cell)
  if (bracketed) {
    negative = true
    cell = bracketed[1].trim()
  }
  // A minus before or after everything ("-$50", "50-"), one currency sign or word, then a minus after the sign ("$-50").
  const minus = (pattern: RegExp) => {
    if (!pattern.test(cell)) return
    negative = true
    cell = cell.replace(pattern, "").trim()
  }
  minus(/^[-−]/)
  minus(/[-−]$/)
  cell = cell.replace(/^(US\$|USD|\$)\s*/i, "").replace(/\s*USD$/i, "")
  minus(/^[-−]/)

  if (!NUMBER.test(cell) || !/\d/.test(cell)) return { ok: false, problem: "not_a_number" }
  if (negative) return { ok: false, problem: "negative" }

  const decimals = /\.(\d+)$/.exec(cell)?.[1] ?? ""
  if (decimals.length > 2 && /[1-9]/.test(decimals.slice(2))) return { ok: false, problem: "decimals" }

  const amount = Number(cell.replace(/,/g, ""))
  if (!Number.isFinite(amount)) return { ok: false, problem: "not_a_number" }
  if (amount === 0) return { ok: false, problem: "zero" }
  if (amount > MAX_GIFT_AMOUNT) return { ok: false, problem: "too_large" }
  return { ok: true, amount }
}

/** The server's check of an amount the browser sent as a number. */
export function checkAmount(value: unknown): AmountResult {
  if (typeof value !== "number" || !Number.isFinite(value)) return { ok: false, problem: "not_a_number" }
  if (value < 0) return { ok: false, problem: "negative" }
  if (value === 0) return { ok: false, problem: "zero" }
  if (value > MAX_GIFT_AMOUNT) return { ok: false, problem: "too_large" }
  if (Math.abs(Math.round(value * 100) - value * 100) > 1e-6) return { ok: false, problem: "decimals" }
  return { ok: true, amount: value }
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
}

/** A time of day after the date: " 12:00:00 AM", "T23:59:59Z", " 00:00". */
const TIME = /(?:[T\s]\s*\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[AaPp]\.?[Mm]\.?)?\s*(?:Z|[+-]\d{2}:?\d{2})?)$/

function iso(year: number, month: number, day: number): IsoDate {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

function isRealDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** "24" -> 2024; "98" -> 1998: this century unless that is past next year. */
function fullYear(text: string, today: IsoDate): number {
  if (text.length !== 2) return Number(text)
  const year = 2000 + Number(text)
  return year <= Number(today.slice(0, 4)) + 1 ? year : year - 100
}

function monthOf(word: string): number | null {
  return MONTHS[word.toLowerCase().replace(/\.$/, "")] ?? null
}

/** Year, month, day as written, or null when the text is in no format we read. Month-first only: "25/12/2024" is refused. */
function readDay(text: string, today: IsoDate): [number, number, number] | null {
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])]

  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(text)
  if (m) return [fullYear(m[3], today), Number(m[1]), Number(m[2])]

  // "Jan 5, 2024", "January 5 2024", "Sept. 5, 2024"
  m = /^([A-Za-z]+\.?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(text)
  if (m) {
    const month = monthOf(m[1])
    return month === null ? null : [Number(m[3]), month, Number(m[2])]
  }

  // "5 Jan 2024", "5-Sep-24"
  m = /^(\d{1,2})[\s-]([A-Za-z]+\.?)[\s-](\d{4}|\d{2})$/.exec(text)
  if (m) {
    const month = monthOf(m[2])
    return month === null ? null : [fullYear(m[3], today), month, Number(m[1])]
  }
  return null
}

/**
 * A cell as a calendar day. The one rule for both checking and converting, so a date the
 * review step accepts is never refused later. The day is taken as written: a time or a
 * time zone after it never moves it.
 */
export function parseDate(text: string | null | undefined, today: IsoDate): DateResult {
  const cell = (text ?? "").trim()
  if (cell === "") return { ok: false, problem: "empty" }

  const parts = readDay(cell.replace(TIME, "").trim(), today)
  if (!parts || !isRealDay(parts[0], parts[1], parts[2])) return { ok: false, problem: "not_a_date" }

  const date = iso(parts[0], parts[1], parts[2])
  return isGiftDate(date, today) ? { ok: true, date } : { ok: false, problem: "out_of_range" }
}

/** The server's check of a day the browser sent as "YYYY-MM-DD". */
export function checkDate(value: unknown, today: IsoDate): DateResult {
  if (typeof value !== "string") return { ok: false, problem: "not_a_date" }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m || !isRealDay(Number(m[1]), Number(m[2]), Number(m[3]))) return { ok: false, problem: "not_a_date" }
  return isGiftDate(value, today) ? { ok: true, date: value } : { ok: false, problem: "out_of_range" }
}

/** What an imported gift's method may be: the database's list without "quickbooks", which marks gifts the sync brought. */
export const IMPORT_METHODS = [
  "check",
  "cash",
  "zelle",
  "wire",
  "venmo",
  "daf",
  "credit_card",
  "debit_card",
  "paypal",
  "ach",
  "bank_transfer",
  "online",
  "other",
] as const
export type ImportMethod = (typeof IMPORT_METHODS)[number]

/** Whole-cell matches, after capitals and punctuation are flattened to single spaces. */
const METHOD_WORDS: Record<string, ImportMethod> = {
  "credit card": "credit_card",
  creditcard: "credit_card",
  credit: "credit_card",
  card: "credit_card",
  cc: "credit_card",
  visa: "credit_card",
  mastercard: "credit_card",
  "master card": "credit_card",
  amex: "credit_card",
  "american express": "credit_card",
  discover: "credit_card",
  "debit card": "debit_card",
  debit: "debit_card",
  echeck: "ach",
  "e check": "ach",
  "electronic check": "ach",
  eft: "ach",
  "electronic funds transfer": "ach",
  "direct debit": "ach",
  "bank draft": "ach",
  "auto draft": "ach",
  autodraft: "ach",
  "ach transfer": "ach",
  "bank transfer": "bank_transfer",
  bank: "bank_transfer",
  transfer: "bank_transfer",
  "wire transfer": "wire",
  "pay pal": "paypal",
  currency: "cash",
  web: "online",
  website: "online",
  "online giving": "online",
  "online donation": "online",
  stripe: "online",
  "give lively": "online",
  givelively: "online",
  givebutter: "online",
  "donor advised fund": "daf",
  "donor advised": "daf",
}

/** "Credit Card" -> "credit_card". Anything not recognised is "other"; nothing is refused over its method. */
export function parseMethod(text: string | null | undefined): ImportMethod {
  const words = (text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
  if (words === "") return "other"

  const own = words.replace(/ /g, "_")
  if ((IMPORT_METHODS as readonly string[]).includes(own)) return own as ImportMethod
  if (Object.prototype.hasOwnProperty.call(METHOD_WORDS, words)) return METHOD_WORDS[words]
  // "Check #1042", "Cheque 88", "Personal check"
  if (/^(check|cheque|ck)\b/.test(words) || /\b(check|cheque)$/.test(words)) return "check"
  return "other"
}

export type ImportDonorType = "individual" | "corporate" | "school" | "church"

const DONOR_TYPE_WORDS: Record<string, ImportDonorType> = {
  individual: "individual",
  person: "individual",
  household: "individual",
  corporate: "corporate",
  corporation: "corporate",
  company: "corporate",
  business: "corporate",
  organization: "corporate",
  organisation: "corporate",
  school: "school",
  university: "school",
  college: "school",
  church: "church",
  congregation: "church",
}

/** Null for an empty or unknown kind: a new person then starts as an individual and an update leaves the kind alone. */
export function parseDonorType(text: string | null | undefined): ImportDonorType | null {
  const word = (text ?? "").trim().toLowerCase()
  return Object.prototype.hasOwnProperty.call(DONOR_TYPE_WORDS, word) ? DONOR_TYPE_WORDS[word] : null
}
