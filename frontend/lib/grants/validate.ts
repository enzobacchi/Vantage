/**
 * Checks for the three Grants forms, and the schemas the server actions re-run on what the browser sent.
 * The form parsers take what was typed (strings) and answer with a value or with one message per field.
 */

import { z } from "zod"

import { MAX_REPEATS, planRepeats } from "./schedule"
import type { GrantKind, IsoDate, RepeatCadence } from "./types"

export const MAX_AMOUNT = 1_000_000_000
export const MAX_ONE_OFFS = 20

export const MESSAGES = {
  funderName: "Give the funder a name.",
  funderLong: "Keep the funder's name under 120 characters.",
  amount: "Enter the amount as a number above zero, like 25000.",
  amountClaimed: "Enter the amount as a number, like 10600.",
  amountLarge: "That amount is too large.",
  date: "Enter a real date.",
  endBeforeStart: "The end date is before the start date.",
  repeatNeedsEnd: "A repeating deadline needs an end date.",
  day: "Choose a day from 1 to 31.",
  deadlineName: "Give this deadline a name.",
  afterToday: "That date is after today.",
  grantGone: "That grant is no longer here. Reload the page.",
  ownersOnly: "Only owners and admins can delete a grant.",
  undoGone: "Undo is no longer available.",
  saveFailed: "Couldn't save that. Try again.",
  tooManyRepeats: "That makes too many deadlines. Keep a repeating rule under ten years.",
  tooManyOneOffs: "Add at most 20 one-off deadlines.",
  purposeLong: "Keep this under 120 characters.",
  noteLong: "Keep the note under 500 characters.",
  titleLong: "Keep the name under 200 characters.",
  labelLong: "Keep the name under 80 characters.",
} as const

const AMOUNT_TEXT = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/

/** "120000", "120,000", "$120,000.50", " $5 " → a number of dollars; anything else is null. */
export function parseAmount(text: string): number | null {
  const t = text.trim().replace(/^\$\s*/, "")
  if (!AMOUNT_TEXT.test(t)) return null
  const n = Number(t.replace(/,/g, ""))
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

/** A real calendar day written "YYYY-MM-DD" (2027-02-30 is not). */
export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const [y, m, d] = s.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

function isUuid(s: string): boolean {
  return z.string().uuid().safeParse(s).success
}

function isTwoDecimals(n: number): boolean {
  return Math.abs(n * 100 - Math.round(n * 100)) < 1e-6
}

// ---------------------------------------------------------------------------
// Schemas (what the server actions re-check)
// ---------------------------------------------------------------------------

const isoDate = z.string().refine(isIsoDate, MESSAGES.date)
const dollars = z
  .number()
  .finite(MESSAGES.amount)
  .gt(0, MESSAGES.amount)
  .max(MAX_AMOUNT, MESSAGES.amountLarge)
  .refine(isTwoDecimals, MESSAGES.amount)

const repeatSchema = z.object({
  cadence: z.enum(["monthly", "quarterly"]),
  day: z.number().int(MESSAGES.day).min(1, MESSAGES.day).max(31, MESSAGES.day),
  label: z.string().trim().min(1, MESSAGES.deadlineName).max(80, MESSAGES.labelLong),
})

const oneOffSchema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1, MESSAGES.deadlineName).max(200, MESSAGES.titleLong),
  dueOn: isoDate,
  paymentFollowsAmount: dollars.nullable(),
})

export const grantInputSchema = z
  .object({
    funderName: z.string().trim().min(1, MESSAGES.funderName).max(120, MESSAGES.funderLong),
    donorId: z.string().uuid().nullable(),
    purpose: z.string().trim().min(1).max(120, MESSAGES.purposeLong).nullable(),
    kind: z.enum(["reimbursement", "award"]),
    awardedAmount: dollars,
    startsOn: isoDate,
    endsOn: isoDate.nullable(),
    repeat: repeatSchema.nullable(),
    note: z.string().trim().min(1).max(500, MESSAGES.noteLong).nullable(),
    oneOffs: z.array(oneOffSchema).max(MAX_ONE_OFFS, MESSAGES.tooManyOneOffs),
  })
  .superRefine((v, ctx) => {
    const datesOk = isIsoDate(v.startsOn) && (v.endsOn === null || isIsoDate(v.endsOn))
    if (datesOk && v.endsOn !== null && v.endsOn < v.startsOn) {
      ctx.addIssue({ code: "custom", path: ["endsOn"], message: MESSAGES.endBeforeStart })
    }
    if (v.repeat && v.endsOn === null) {
      ctx.addIssue({ code: "custom", path: ["endsOn"], message: MESSAGES.repeatNeedsEnd })
    }
    if (v.repeat && v.endsOn !== null && datesOk && v.endsOn >= v.startsOn) {
      if (planRepeats(v.repeat, v.startsOn, v.endsOn, v.startsOn).length > MAX_REPEATS) {
        ctx.addIssue({ code: "custom", path: ["repeat"], message: MESSAGES.tooManyRepeats })
      }
    }
  })

function notAfter(today: IsoDate) {
  return isoDate.refine((d) => d <= today, MESSAGES.afterToday)
}

const paymentShape = {
  amount: dollars,
  dueItemId: z.string().uuid().nullable(),
  note: z.string().trim().min(1).max(500, MESSAGES.noteLong).nullable(),
}
const claimed = z
  .number()
  .finite(MESSAGES.amountClaimed)
  .min(0, MESSAGES.amountClaimed)
  .max(MAX_AMOUNT, MESSAGES.amountLarge)
  .refine(isTwoDecimals, MESSAGES.amountClaimed)

/** The shape only: the received day must be a real date. Use `paymentInputSchemaFor(today)` to refuse a future day. */
export const paymentInputSchema = z.object({ ...paymentShape, receivedOn: isoDate })
export const paymentInputSchemaFor = (today: IsoDate) => z.object({ ...paymentShape, receivedOn: notAfter(today) })

/** The shape only. Use `sentInputSchemaFor(today)` to refuse a future day. */
export const sentInputSchema = z.object({ sentOn: isoDate, amountClaimed: claimed.nullable() })
export const sentInputSchemaFor = (today: IsoDate) => z.object({ sentOn: notAfter(today), amountClaimed: claimed.nullable() })

export type GrantInput = z.infer<typeof grantInputSchema>
export type PaymentInput = z.infer<typeof paymentInputSchema>
export type SentInput = z.infer<typeof sentInputSchema>

// ---------------------------------------------------------------------------
// Form parsers
// ---------------------------------------------------------------------------

export interface OneOffForm {
  id?: string
  title: string
  dueOn: string
  paymentFollowsAmount: string
}

/** Everything as typed on the screen. */
export interface GrantForm {
  funderName: string
  donorId: string
  purpose: string
  kind: string
  awardedAmount: string
  startsOn: string
  endsOn: string
  repeatCadence: string
  repeatDay: string
  repeatLabel: string
  note: string
  oneOffs: OneOffForm[]
}

export type GrantFieldName =
  | Exclude<keyof GrantForm, "oneOffs">
  | "oneOffs"
  | `oneOffs.${number}.${"title" | "dueOn" | "paymentFollowsAmount"}`
export type PaymentFieldName = "amount" | "receivedOn" | "dueItemId" | "note"
export type SentFieldName = "sentOn" | "amountClaimed"

export type FormResult<T, K extends string> = { ok: true; value: T } | { ok: false; errors: Partial<Record<K, string>> }

/** "" → null, otherwise the trimmed text. */
function optionalText(text: string): string | null {
  const t = text.trim()
  return t === "" ? null : t
}

/** A dollar amount above zero, or a message. */
function amountAboveZero(text: string): { value: number } | { error: string } {
  const n = parseAmount(text)
  if (n === null || n <= 0) return { error: MESSAGES.amount }
  if (n > MAX_AMOUNT) return { error: MESSAGES.amountLarge }
  return { value: n }
}

export function parseGrantForm(form: GrantForm, _today: IsoDate): FormResult<GrantInput, GrantFieldName> {
  const errors: Partial<Record<GrantFieldName, string>> = {}

  const funderName = form.funderName.trim()
  if (funderName === "") errors.funderName = MESSAGES.funderName
  else if (funderName.length > 120) errors.funderName = MESSAGES.funderLong

  let donorId: string | null = null
  if (form.donorId.trim() !== "") {
    if (isUuid(form.donorId.trim())) donorId = form.donorId.trim()
    else errors.donorId = MESSAGES.saveFailed
  }

  const purpose = optionalText(form.purpose)
  if (purpose !== null && purpose.length > 120) errors.purpose = MESSAGES.purposeLong

  const kind: GrantKind | null = form.kind === "reimbursement" || form.kind === "award" ? form.kind : null
  if (kind === null) errors.kind = MESSAGES.saveFailed

  let awardedAmount = 0
  const awarded = amountAboveZero(form.awardedAmount)
  if ("error" in awarded) errors.awardedAmount = awarded.error
  else awardedAmount = awarded.value

  const startsOk = isIsoDate(form.startsOn.trim())
  if (!startsOk) errors.startsOn = MESSAGES.date
  const startsOn = form.startsOn.trim()

  let endsOn: string | null = null
  const endsText = form.endsOn.trim()
  if (endsText !== "") {
    if (!isIsoDate(endsText)) errors.endsOn = MESSAGES.date
    else if (startsOk && endsText < startsOn) errors.endsOn = MESSAGES.endBeforeStart
    else endsOn = endsText
  }

  let repeat: GrantInput["repeat"] = null
  if (form.repeatCadence !== "") {
    const cadence: RepeatCadence | null =
      form.repeatCadence === "monthly" || form.repeatCadence === "quarterly" ? form.repeatCadence : null
    if (cadence === null) errors.repeatCadence = MESSAGES.saveFailed
    if (endsText === "" && !errors.endsOn) errors.endsOn = MESSAGES.repeatNeedsEnd
    const dayText = form.repeatDay.trim()
    const day = /^\d{1,2}$/.test(dayText) ? Number(dayText) : NaN
    if (!(day >= 1 && day <= 31)) errors.repeatDay = MESSAGES.day
    const label = form.repeatLabel.trim()
    if (label === "") errors.repeatLabel = MESSAGES.deadlineName
    else if (label.length > 80) errors.repeatLabel = MESSAGES.labelLong
    if (cadence && day >= 1 && day <= 31 && label !== "" && label.length <= 80) {
      repeat = { cadence, day, label }
      if (startsOk && endsOn !== null && planRepeats(repeat, startsOn, endsOn, startsOn).length > MAX_REPEATS) {
        errors.repeatCadence = MESSAGES.tooManyRepeats
      }
    }
  }

  const note = optionalText(form.note)
  if (note !== null && note.length > 500) errors.note = MESSAGES.noteLong

  const oneOffs: GrantInput["oneOffs"] = []
  if (form.oneOffs.length > MAX_ONE_OFFS) errors.oneOffs = MESSAGES.tooManyOneOffs
  form.oneOffs.slice(0, MAX_ONE_OFFS).forEach((row, i) => {
    const key = (field: "title" | "dueOn" | "paymentFollowsAmount") => `oneOffs.${i}.${field}` as const
    const title = row.title.trim()
    if (title === "") errors[key("title")] = MESSAGES.deadlineName
    else if (title.length > 200) errors[key("title")] = MESSAGES.titleLong
    const dueOn = row.dueOn.trim()
    if (!isIsoDate(dueOn)) errors[key("dueOn")] = MESSAGES.date
    let payment: number | null = null
    if (row.paymentFollowsAmount.trim() !== "") {
      const p = amountAboveZero(row.paymentFollowsAmount)
      if ("error" in p) errors[key("paymentFollowsAmount")] = p.error
      else payment = p.value
    }
    const id = row.id?.trim()
    if (id && !isUuid(id)) errors.oneOffs = MESSAGES.saveFailed
    oneOffs.push({ ...(id ? { id } : {}), title, dueOn, paymentFollowsAmount: payment })
  })

  if (Object.keys(errors).length > 0 || kind === null) return { ok: false, errors }

  const value = { funderName, donorId, purpose, kind, awardedAmount, startsOn, endsOn, repeat, note, oneOffs }
  // A last check with the same schema the server runs.
  const checked = grantInputSchema.safeParse(value)
  if (!checked.success) return { ok: false, errors: { funderName: MESSAGES.saveFailed } }
  return { ok: true, value: checked.data }
}

export function parsePaymentForm(
  form: { amount: string; receivedOn: string; dueItemId: string; note: string },
  today: IsoDate
): FormResult<PaymentInput, PaymentFieldName> {
  const errors: Partial<Record<PaymentFieldName, string>> = {}

  let amount = 0
  const a = amountAboveZero(form.amount)
  if ("error" in a) errors.amount = a.error
  else amount = a.value

  const receivedOn = form.receivedOn.trim()
  if (!isIsoDate(receivedOn)) errors.receivedOn = MESSAGES.date
  else if (receivedOn > today) errors.receivedOn = MESSAGES.afterToday

  let dueItemId: string | null = null
  if (form.dueItemId.trim() !== "") {
    if (isUuid(form.dueItemId.trim())) dueItemId = form.dueItemId.trim()
    else errors.dueItemId = MESSAGES.saveFailed
  }

  const note = optionalText(form.note)
  if (note !== null && note.length > 500) errors.note = MESSAGES.noteLong

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, value: { amount, receivedOn, dueItemId, note } }
}

export function parseSentForm(form: { sentOn: string; amountClaimed: string }, today: IsoDate): FormResult<SentInput, SentFieldName> {
  const errors: Partial<Record<SentFieldName, string>> = {}

  const sentOn = form.sentOn.trim()
  if (!isIsoDate(sentOn)) errors.sentOn = MESSAGES.date
  else if (sentOn > today) errors.sentOn = MESSAGES.afterToday

  let amountClaimed: number | null = null
  if (form.amountClaimed.trim() !== "") {
    const n = parseAmount(form.amountClaimed)
    if (n === null) errors.amountClaimed = MESSAGES.amountClaimed
    else if (n > MAX_AMOUNT) errors.amountClaimed = MESSAGES.amountLarge
    else amountClaimed = n
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors }
  return { ok: true, value: { sentOn, amountClaimed } }
}
