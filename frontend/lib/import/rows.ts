/**
 * Spreadsheet cells -> the rows that will be sent, and everything wrong with the rest.
 * Pure. The review step and the send both read this one result, so what the screen
 * promises is what is sent.
 */

import type { IsoDate } from "@/lib/giving/types"

import type { ColumnMap } from "./columns"
import { personKey, planDonorBatch } from "./plan"
import { parseAmount, parseDate } from "./values"
import { amountProblemText, dateProblemText, NO_NAME, NO_PERSON } from "./words"

/** The spreadsheet's number for the first row under the header. */
export const FIRST_DATA_ROW = 2

export type ProblemKind =
  | "no_name"
  | "amount"
  | "date"
  | "no_person"
  | "no_match"
  | "ambiguous"
  | "limit"
  | "already"
  | "failed"

export interface RowProblem {
  /** The row's number in the spreadsheet (the header is row 1). */
  row: number
  kind: ProblemKind
  /** "row": nothing from the row comes in. "gift": the person does, their gift does not. */
  effect: "row" | "gift"
  message: string
}

export interface RowGift {
  amount: number
  date: IsoDate
  /** How many gifts earlier in the file have the same person (as the row names them), day and amount. */
  earlier?: number
  /** As written in the file; the server reads it. */
  payment_method: string | null
  memo: string | null
}

/** One row of a donors file. Empty cells are left out. */
export interface DonorRow {
  row: number
  display_name: string
  external_id?: string
  first_name?: string
  last_name?: string
  email?: string
  phone?: string
  billing_address?: string
  city?: string
  state?: string
  zip?: string
  /** As written in the file; the server reads it. */
  donor_type?: string
  custom_fields?: Record<string, string>
  gift?: RowGift
}

/** One row of a gift-history file. Empty cells are left out. */
export interface GiftRow {
  row: number
  amount: number
  date: IsoDate
  /** How many gifts earlier in the file have the same person (as the row names them), day and amount. */
  earlier?: number
  external_id?: string
  email?: string
  display_name?: string
  payment_method?: string
  memo?: string
  category?: string
  campaign?: string
  fund?: string
}

export interface ReadResult<R> {
  rows: R[]
  problems: RowProblem[]
  /** `rows`: rows that are not blank. `people`: donors mode only, each person once however many rows they are on. */
  counts: { rows: number; people?: number; gifts: number }
}

const DONOR_TEXT_FIELDS = [
  "external_id",
  "first_name",
  "last_name",
  "email",
  "phone",
  "billing_address",
  "city",
  "state",
  "zip",
  "donor_type",
] as const

const GIFT_TEXT_FIELDS = ["external_id", "email", "display_name", "payment_method", "memo", "category", "campaign", "fund"] as const

/** The row's filled cells by field. Null for a blank row. */
function fieldsOf(cells: readonly string[], map: ColumnMap): Record<string, string> | null {
  if (!cells.some((cell) => (cell ?? "").trim() !== "")) return null
  const fields: Record<string, string> = {}
  for (const [column, field] of Object.entries(map)) {
    // A leading quote before =, +, - or @ is the guard our own exports add against formulas: take it off again.
    const value = (cells[Number(column)] ?? "").trim().replace(/^'(?=[=+\-@])/, "")
    if (value !== "") fields[field] = value
  }
  return fields
}

/**
 * Counts identical gifts as the file is read, so each one knows how many came before it. A file
 * goes to the server in batches, and this is what lets a later batch tell a real second gift from
 * one already brought in (`settleGifts`).
 */
function earlierCounter() {
  const seen = new Map<string, number>()
  return (who: string, date: IsoDate, amount: number): number => {
    const key = `${who}|${date}|${Math.round(amount * 100)}`
    const earlier = seen.get(key) ?? 0
    seen.set(key, earlier + 1)
    return earlier
  }
}

/** Donors mode: a person per row, with a gift when the row has an amount. A bad gift never costs the person. */
export function readDonorRows(cells: readonly (readonly string[])[], map: ColumnMap, today: IsoDate): ReadResult<DonorRow> {
  const rows: DonorRow[] = []
  const problems: RowProblem[] = []
  const earlier = earlierCounter()
  let filled = 0
  let gifts = 0

  cells.forEach((line, i) => {
    const fields = fieldsOf(line, map)
    if (!fields) return
    filled++
    const row = i + FIRST_DATA_ROW

    const name = fields.display_name ?? [fields.first_name, fields.last_name].filter(Boolean).join(" ")
    if (!name) {
      problems.push({ row, kind: "no_name", effect: "row", message: NO_NAME })
      return
    }

    const donor: DonorRow = { row, display_name: name }
    for (const field of DONOR_TEXT_FIELDS) {
      if (fields[field]) donor[field] = fields[field]
    }
    const custom = Object.entries(fields).filter(([field]) => field.startsWith("cf:"))
    if (custom.length > 0) donor.custom_fields = Object.fromEntries(custom.map(([field, value]) => [field.slice(3), value]))

    if (fields.amount) {
      const amount = parseAmount(fields.amount)
      const date = parseDate(fields.date, today)
      if (!amount.ok) {
        problems.push({ row, kind: "amount", effect: "gift", message: amountProblemText(fields.amount, amount.problem, "gift") })
      }
      if (!date.ok) {
        problems.push({ row, kind: "date", effect: "gift", message: dateProblemText(fields.date ?? "", date.problem, "gift") })
      }
      if (amount.ok && date.ok) {
        donor.gift = {
          amount: amount.amount,
          date: date.date,
          earlier: earlier(personKey(donor.external_id, donor.email, name), date.date, amount.amount),
          payment_method: fields.payment_method ?? null,
          memo: fields.memo ?? null,
        }
        gifts++
      }
    }
    rows.push(donor)
  })

  // People, not rows: someone with a row per gift is one person. Counted by the same rule that
  // saves them (planned here against an empty organisation with no donor limit).
  const people = planDonorBatch(rows, [], Number.POSITIVE_INFINITY, today).creates.length
  return { rows, problems, counts: { rows: filled, people, gifts } }
}

/** Gift history: a gift per row. A row with any problem is left out whole, with every problem named. */
export function readGiftRows(cells: readonly (readonly string[])[], map: ColumnMap, today: IsoDate): ReadResult<GiftRow> {
  const rows: GiftRow[] = []
  const problems: RowProblem[] = []
  const earlier = earlierCounter()
  let filled = 0

  cells.forEach((line, i) => {
    const fields = fieldsOf(line, map)
    if (!fields) return
    filled++
    const row = i + FIRST_DATA_ROW
    const before = problems.length

    const amount = parseAmount(fields.amount)
    if (!amount.ok) {
      problems.push({ row, kind: "amount", effect: "row", message: amountProblemText(fields.amount ?? "", amount.problem, "row") })
    }
    const date = parseDate(fields.date, today)
    if (!date.ok) {
      problems.push({ row, kind: "date", effect: "row", message: dateProblemText(fields.date ?? "", date.problem, "row") })
    }
    if (!fields.external_id && !fields.email && !fields.display_name) {
      problems.push({ row, kind: "no_person", effect: "row", message: NO_PERSON })
    }
    if (problems.length > before || !amount.ok || !date.ok) return

    const gift: GiftRow = {
      row,
      amount: amount.amount,
      date: date.date,
      earlier: earlier(personKey(fields.external_id, fields.email, fields.display_name), date.date, amount.amount),
    }
    for (const field of GIFT_TEXT_FIELDS) {
      if (fields[field]) gift[field] = fields[field]
    }
    rows.push(gift)
  })

  return { rows, problems, counts: { rows: filled, gifts: rows.length } }
}
