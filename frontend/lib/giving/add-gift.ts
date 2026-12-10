/** Rules for "Add a gift by hand" on Giving. Pure: no database, no browser. */

import type { IsoDate, SettableMethod } from "./types"

/** Giving, with the add-a-gift sheet asked for. Giving opens the sheet once and removes `add` from the address. */
export const ADD_GIFT_HREF = "/dashboard?view=donations&add=1"
/** The word in the address that asks for the sheet. */
export const ADD_GIFT_PARAM = "add"

export const MAX_GIFT_AMOUNT = 100_000_000
export const NOTE_MAX = 500
const EARLIEST = "1900-01-01"

/** What the sheet holds while it is being filled in. */
export interface AddGiftDraft {
  donorId: string | null
  /** As typed. */
  amount: string
  /** "YYYY-MM-DD", or whatever the date box holds. */
  date: string
  method: SettableMethod
  fundId: string | null
  campaignId: string | null
  categoryId: string | null
  note: string
}

/** What is saved. */
export interface AddGiftInput {
  donorId: string
  amount: number
  date: IsoDate
  method: SettableMethod
  fundId: string | null
  campaignId: string | null
  categoryId: string | null
  note: string | null
}

export type AddGiftField = "person" | "amount" | "date" | "note"
export type AddGiftErrors = Partial<Record<AddGiftField, string>>

/** "$1,250.50" -> 1250.5. Null for anything that is not an amount above zero with at most two decimals. */
export function parseAmount(text: string): number | null {
  const cleaned = text.trim().replace(/^\$\s*/, "")
  if (!/^(\d{1,3}(,\d{3})+|\d+)?(\.\d{0,2})?$/.test(cleaned) || !/\d/.test(cleaned)) return null
  const amount = Number(cleaned.replace(/,/g, ""))
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_GIFT_AMOUNT) return null
  return amount
}

/** A real calendar day, from 1900 to one year after `today` (a post-dated check is fine; a typo of the year is not). */
export function isGiftDate(text: string, today: IsoDate): text is IsoDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return false
  const latest = `${String(Number(today.slice(0, 4)) + 1).padStart(4, "0")}${today.slice(4)}`
  return text >= EARLIEST && text <= latest
}

/** A new sheet: the viewer's own today (never the server's or UTC's), by check. */
export function emptyDraft(today: IsoDate): AddGiftDraft {
  return { donorId: null, amount: "", date: today, method: "check", fundId: null, campaignId: null, categoryId: null, note: "" }
}

export type DraftCheck =
  | { ok: true; gift: AddGiftInput }
  | { ok: false; errors: AddGiftErrors; first: AddGiftField }

const FIELD_ORDER: readonly AddGiftField[] = ["person", "amount", "date", "note"]

/** Every problem at once, and the first field (in screen order) to put the cursor in. */
export function checkDraft(draft: AddGiftDraft, today: IsoDate): DraftCheck {
  const errors: AddGiftErrors = {}
  const amount = parseAmount(draft.amount)
  const note = draft.note.trim()
  if (!draft.donorId) errors.person = "Choose who gave it."
  if (amount === null) errors.amount = "Enter an amount above zero, like 50 or 1,250.00."
  if (!isGiftDate(draft.date, today)) errors.date = "Choose the day it was given."
  if (note.length > NOTE_MAX) errors.note = `Keep the note under ${NOTE_MAX} characters.`

  const first = FIELD_ORDER.find((field) => errors[field] !== undefined)
  if (first !== undefined || !draft.donorId || amount === null) {
    return { ok: false, errors, first: first ?? "person" }
  }
  return {
    ok: true,
    gift: {
      donorId: draft.donorId,
      amount,
      date: draft.date,
      method: draft.method,
      fundId: draft.fundId,
      campaignId: draft.campaignId,
      categoryId: draft.categoryId,
      note: note === "" ? null : note,
    },
  }
}

/** After "Save and add another": the next gift in a stack usually shares the day, the method and the labels. */
export function nextDraft(draft: AddGiftDraft): AddGiftDraft {
  return { ...draft, donorId: null, amount: "", note: "" }
}

/** The toast after a save. */
export function addedMessage(amount: number, name: string): string {
  const whole = Number.isInteger(amount)
  const money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount)
  return `Added ${money} from ${name}`
}
