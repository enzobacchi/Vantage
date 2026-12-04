/** Words and figures for the v2 Giving screen. Pure; dates are "YYYY-MM-DD" days, never shifted by a time zone. */

import { fullDate as fullDateOf, money, shortDate } from "@/lib/donor-profile/format"
import { localDate } from "@/lib/home/week"

import type { GiftRow, IsoDate } from "./types"

const MINUS = "−"

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"]

const thousands = (n: number): string => n.toLocaleString("en-US")

/** "$1,000", cents only when present; "—" for none; a true minus for a refund. */
export function giftMoney(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return "—"
  return amount < 0 ? `${MINUS}${money(-amount)}` : money(amount)
}

/** Whole dollars: "$412,860", "−$9,000". */
export function wholeMoney(n: number): string {
  const r = Math.round(n)
  return r < 0 ? `${MINUS}${money(-r)}` : money(r)
}

/** "Dec 1" in today's calendar year, "Dec 1, 2025" otherwise, "—" for none. */
export function giftDate(date: IsoDate | null, today: IsoDate): string {
  return date === null ? "—" : shortDate(date, today)
}

/** "November 28, 2026". */
export function fullDate(date: IsoDate): string {
  return fullDateOf(date)
}

/** The calendar day of a timestamp in a time zone. */
export function localDay(instant: string, timeZone: string): IsoDate {
  return localDate(instant, timeZone)
}

export function thankedCell(thankedAt: string | null, today: IsoDate, timeZone: string): string {
  if (thankedAt === null) return "Not yet"
  return `Thanked ${shortDate(localDay(thankedAt, timeZone), today)}`
}

export function thankedLine(thankedAt: string | null, thankedBy: string | null, timeZone: string): string {
  if (thankedAt === null) return "Not thanked yet"
  const by = (thankedBy ?? "").trim()
  const when = `Thanked on ${fullDate(localDay(thankedAt, timeZone))}`
  return by === "" ? when : `${when} by ${by}`
}

const QB_REFERENCE = /^qb_(sales_receipt|invoice)_id:/i

/** The memo and the notes as one text; a memo that is only a QuickBooks reference is not shown. */
export function visibleNote(memo: string | null, notes: string | null): string | null {
  const m = (memo ?? "").trim()
  const n = (notes ?? "").trim()
  const parts: string[] = []
  if (m !== "" && !QB_REFERENCE.test(m)) parts.push(m)
  if (n !== "" && n !== parts[0]) parts.push(n)
  return parts.length > 0 ? parts.join("\n\n") : null
}

/** "$1,000 from Sam Okafor" / "$1,000, no name on record". */
export function panelHeading(row: Pick<GiftRow, "amount" | "donorName">): string {
  const name = (row.donorName ?? "").trim()
  if (row.amount === null) return name === "" ? "A gift, no name on record" : `A gift from ${name}`
  const amount = giftMoney(row.amount)
  return name === "" ? `${amount}, no name on record` : `${amount} from ${name}`
}

/** "Showing 1–50 of 9,273". `page` counts from 0. Empty when there is nothing. */
export function showingLine(a: { page: number; pageSize: number; total: number }): string {
  if (a.total <= 0) return ""
  const first = a.page * a.pageSize + 1
  const last = Math.min(a.total, (a.page + 1) * a.pageSize)
  return `Showing ${thousands(first)}–${thousands(last)} of ${thousands(a.total)}`
}

/** "1 gift", "9,273 gifts". */
export function giftsCount(n: number): string {
  return `${thousands(n)} ${n === 1 ? "gift" : "gifts"}`
}

/** "one" to "twelve"; digits otherwise. */
export function numberWord(n: number): string {
  return Number.isInteger(n) && n >= 1 && n <= 12 ? WORDS[n] : thousands(n)
}

/** Short money for charts: "$950", "$455k", "$1.2m". */
export function compactMoney(n: number): string {
  const a = Math.abs(n)
  let text: string
  const dollars = Math.round(a)
  const thousandsRounded = Math.round(a / 1000)
  if (dollars < 1000) {
    text = `$${dollars}`
  } else if (thousandsRounded < 1000) {
    text = `$${thousandsRounded}k`
  } else {
    const millions = Math.round(a / 100_000) / 10
    text = `$${Number.isInteger(millions) ? millions : millions.toFixed(1)}m`
  }
  return n < 0 && dollars > 0 ? `${MINUS}${text}` : text
}

/** "+$4k", "−$9k", "level". */
export function gapLabel(gap: number): string {
  if (Math.round(gap) === 0) return "level"
  return gap > 0 ? `+${compactMoney(gap)}` : compactMoney(gap)
}

/** For Scout: "about $9,000" from $1,000 up (nearest thousand), exact below. */
export function aboutMoney(n: number): string {
  const r = Math.round(n)
  if (Math.abs(r) >= 1000) return `about ${wholeMoney(Math.round(n / 1000) * 1000)}`
  return wholeMoney(r)
}
