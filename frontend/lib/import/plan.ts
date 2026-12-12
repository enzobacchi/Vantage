/**
 * What the server does with a batch of rows: who is new, who is already here and what changes
 * for them, which gifts are added, and which were brought in before. Pure: the people, labels
 * and gifts already stored are passed in, and nothing here reads or writes.
 *
 * Rules that must stay true:
 * - A person in the file is one person in Vantage, however many rows they have.
 * - An ID in the file is the strongest match. A name is never enough to join two different IDs.
 * - An update writes only cells the file fills in, and only when they differ: it never blanks.
 * - Bringing the same file in twice adds nothing the second time.
 * - Nothing the browser sent is trusted: every amount and date is checked again.
 */

import type { IsoDate } from "@/lib/giving/types"

import type { DonorRow, GiftRow, RowProblem } from "./rows"
import { checkAmount, checkDate, parseDonorType, parseMethod, type ImportDonorType, type ImportMethod } from "./values"
import {
  ALREADY_HERE,
  amountProblemText,
  dateProblemText,
  NO_NAME,
  NO_PERSON,
  noMatchText,
  OVER_LIMIT,
  sameEmailText,
  sameNameText,
} from "./words"

const TEXT_FIELDS = ["first_name", "last_name", "email", "phone", "billing_address", "city", "state", "zip"] as const
type TextField = (typeof TEXT_FIELDS)[number]

/** A donor as stored, as far as the import needs to see them. */
export interface ExistingDonor {
  id: string
  display_name: string | null
  external_id: string | null
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  billing_address: string | null
  city: string | null
  state: string | null
  zip: string | null
  donor_type: string | null
  custom_fields: Record<string, unknown> | null
}

/** Everything written for a new person. */
export interface DonorFields extends Record<TextField, string | null> {
  display_name: string
  external_id: string | null
  donor_type: ImportDonorType
  custom_fields: Record<string, string> | null
}

export type DonorChanges = Partial<
  Record<TextField | "display_name" | "external_id", string> & {
    donor_type: ImportDonorType
    custom_fields: Record<string, unknown>
  }
>

export interface DonorCreate {
  /** Names this person inside the batch, so their gifts can find them once they have an id. */
  key: string
  rows: number[]
  fields: DonorFields
  /** The address to place on the map, when the file gives a street. */
  address?: string
}

export interface DonorUpdate {
  donorId: string
  rows: number[]
  changes: DonorChanges
  /** The whole address after the change, when the change touches it and there is a street. */
  address?: string
}

export interface DonorBatchGift {
  row: number
  person: { donorId: string } | { createKey: string }
  amount: number
  date: IsoDate
  method: ImportMethod
  memo: string | null
  /** How the row names the person, and how many identical gifts came earlier in the file (see `settleGifts`). */
  who: string
  earlier: number
}

export interface DonorBatchPlan {
  creates: DonorCreate[]
  updates: DonorUpdate[]
  /** Ids of everyone in the batch who was already in Vantage, changed or not. */
  matched: string[]
  gifts: DonorBatchGift[]
  problems: RowProblem[]
  /** New people left out because the plan's donor limit was reached. */
  peopleOverLimit: number
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function idKey(externalId: string): string {
  return externalId.toLowerCase()
}

/**
 * How a row names its person, for counting identical gifts within one file. Not who they are
 * in Vantage (that needs the database): two rows that name one person differently get two keys.
 */
export function personKey(externalId: unknown, email: unknown, name: unknown): string {
  return [externalId, email, name].map((part) => clean(part).toLowerCase()).join("|")
}

/** `earlier` as sent by the browser: a whole number from zero up, or none. */
function earlierOf(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000 ? value : 0
}

function nameEmailKey(name: string, email: string): string {
  return `${name.toLowerCase()}::${email.toLowerCase()}`
}

function streetAddress(parts: Record<"billing_address" | "city" | "state" | "zip", string | null>): string | undefined {
  if (!parts.billing_address) return undefined
  return [parts.billing_address, parts.city, parts.state, parts.zip].filter(Boolean).join(", ")
}

/** A person the batch is about: someone stored, or someone it will create. */
type Person =
  | { kind: "existing"; donor: ExistingDonor; rows: number[]; filled: Partial<Record<string, string>>; type: ImportDonorType | null; custom: Record<string, string> }
  | { kind: "new"; key: string; rows: number[]; fields: DonorFields; overLimit: boolean; typed: boolean }

/**
 * Donors mode. One person per identity in the file (ID, else name and email); the first row
 * with a value for a field supplies it. People already in Vantage are changed only where the
 * file says something different; new people stop at `slotsRemaining`.
 */
export function planDonorBatch(
  rows: readonly DonorRow[],
  existing: readonly ExistingDonor[],
  slotsRemaining: number,
  today: IsoDate
): DonorBatchPlan {
  const byId = new Map<string, Person>()
  const byNameEmail = new Map<string, Person>()
  for (const donor of existing) {
    const person: Person = { kind: "existing", donor, rows: [], filled: {}, type: null, custom: {} }
    const externalId = clean(donor.external_id)
    if (externalId) byId.set(idKey(externalId), person)
    const name = clean(donor.display_name)
    if (name) byNameEmail.set(nameEmailKey(name, clean(donor.email)), person)
  }

  const people: Person[] = []
  const gifts: DonorBatchGift[] = []
  const problems: RowProblem[] = []
  const giftsByPerson = new Map<Person, DonorBatchGift[]>()
  let created = 0
  let peopleOverLimit = 0

  for (const row of rows) {
    const name = clean(row?.display_name)
    const rowNumber = Number.isInteger(row?.row) ? row.row : 0
    if (!name) {
      problems.push({ row: rowNumber, kind: "no_name", effect: "row", message: NO_NAME })
      continue
    }
    const externalId = clean(row.external_id)
    const email = clean(row.email)

    // Who is this? By ID first. By name and email only if that person does not carry a different ID.
    let person = externalId ? byId.get(idKey(externalId)) : undefined
    if (!person) {
      const namesake = byNameEmail.get(nameEmailKey(name, email))
      const theirId = namesake ? clean(namesake.kind === "existing" ? namesake.donor.external_id : namesake.fields.external_id) : ""
      const pendingId = namesake?.kind === "existing" ? clean(namesake.filled.external_id) : ""
      if (namesake && (!externalId || (!theirId && !pendingId))) person = namesake
    }

    if (!person) {
      const overLimit = created >= slotsRemaining
      if (overLimit) peopleOverLimit++
      else created++
      person = {
        kind: "new",
        key: `new:${people.length}`,
        rows: [],
        overLimit,
        typed: false,
        fields: {
          display_name: name,
          external_id: null,
          first_name: null,
          last_name: null,
          email: null,
          phone: null,
          billing_address: null,
          city: null,
          state: null,
          zip: null,
          donor_type: "individual",
          custom_fields: null,
        },
      }
      byNameEmail.set(nameEmailKey(name, email), person)
    }
    if (person.rows.length === 0) people.push(person)
    person.rows.push(rowNumber)
    if (externalId && !byId.has(idKey(externalId))) byId.set(idKey(externalId), person)

    // The first row to fill a field supplies it.
    const type = parseDonorType(row.donor_type)
    const custom = row.custom_fields && typeof row.custom_fields === "object" ? row.custom_fields : {}
    if (person.kind === "new") {
      const f = person.fields
      if (externalId && !f.external_id) f.external_id = externalId
      for (const field of TEXT_FIELDS) {
        const value = clean(row[field])
        if (value && !f[field]) f[field] = value
      }
      if (type && !person.typed) {
        f.donor_type = type
        person.typed = true
      }
      for (const [key, value] of Object.entries(custom)) {
        const text = clean(value)
        if (text && !f.custom_fields?.[key]) f.custom_fields = { ...(f.custom_fields ?? {}), [key]: text }
      }
    } else {
      const filled = person.filled
      if (!filled.display_name) filled.display_name = name
      if (externalId && !filled.external_id) filled.external_id = externalId
      for (const field of TEXT_FIELDS) {
        const value = clean(row[field])
        if (value && !filled[field]) filled[field] = value
      }
      if (type && !person.type) person.type = type
      for (const [key, value] of Object.entries(custom)) {
        const text = clean(value)
        if (text && !person.custom[key]) person.custom[key] = text
      }
    }

    if (person.kind === "new" && person.overLimit) {
      problems.push({ row: rowNumber, kind: "limit", effect: "row", message: OVER_LIMIT })
      continue
    }

    if (row.gift) {
      const amount = checkAmount(row.gift.amount)
      const date = checkDate(row.gift.date, today)
      if (!amount.ok) {
        problems.push({ row: rowNumber, kind: "amount", effect: "gift", message: amountProblemText(String(row.gift.amount), amount.problem, "gift") })
      }
      if (!date.ok) {
        problems.push({ row: rowNumber, kind: "date", effect: "gift", message: dateProblemText(String(row.gift.date ?? ""), date.problem, "gift") })
      }
      if (amount.ok && date.ok) {
        const gift: DonorBatchGift = {
          row: rowNumber,
          person: person.kind === "existing" ? { donorId: person.donor.id } : { createKey: person.key },
          amount: amount.amount,
          date: date.date,
          method: parseMethod(row.gift.payment_method),
          memo: clean(row.gift.memo) || null,
          who: personKey(externalId, email, name),
          earlier: earlierOf(row.gift.earlier),
        }
        gifts.push(gift)
        giftsByPerson.set(person, [...(giftsByPerson.get(person) ?? []), gift])
      }
    }
  }

  const creates: DonorCreate[] = []
  const updates: DonorUpdate[] = []
  const matched: string[] = []
  for (const person of people) {
    if (person.kind === "new") {
      if (person.overLimit) continue
      const address = streetAddress(person.fields)
      creates.push({ key: person.key, rows: person.rows, fields: person.fields, ...(address ? { address } : {}) })
      continue
    }

    const { donor, filled } = person
    matched.push(donor.id)
    const changes: DonorChanges = {}
    if (filled.display_name && filled.display_name !== clean(donor.display_name)) changes.display_name = filled.display_name
    // An ID is only ever added, never swapped: a person found by their ID keeps it.
    if (filled.external_id && !clean(donor.external_id)) changes.external_id = filled.external_id
    for (const field of TEXT_FIELDS) {
      const value = filled[field]
      if (value && value !== clean(donor[field])) changes[field] = value
    }
    if (person.type && person.type !== donor.donor_type) changes.donor_type = person.type
    const stored = donor.custom_fields ?? {}
    if (Object.entries(person.custom).some(([key, value]) => stored[key] !== value)) {
      changes.custom_fields = { ...stored, ...person.custom }
    }
    if (Object.keys(changes).length === 0) continue

    const moved = ["billing_address", "city", "state", "zip"].some((field) => field in changes)
    const address = moved
      ? streetAddress({
          billing_address: changes.billing_address ?? donor.billing_address,
          city: changes.city ?? donor.city,
          state: changes.state ?? donor.state,
          zip: changes.zip ?? donor.zip,
        })
      : undefined
    updates.push({ donorId: donor.id, rows: person.rows, changes, ...(address ? { address } : {}) })
  }

  return { creates, updates, matched, gifts, problems, peopleOverLimit }
}

/** A donor as far as gift history needs to see them. */
export type DonorForMatching = Pick<ExistingDonor, "id" | "display_name" | "email" | "external_id">

export interface PlannedGift {
  row: number
  donorId: string
  amount: number
  date: IsoDate
  method: ImportMethod
  memo: string | null
  /** How the row names the person, and how many identical gifts came earlier in the file (see `settleGifts`). */
  who: string
  earlier: number
  /** Label names as written in the file; the caller turns them into ids. */
  category: string | null
  campaign: string | null
  fund: string | null
}

const AMBIGUOUS = Symbol("more than one person")

function index(donors: readonly DonorForMatching[], keyOf: (d: DonorForMatching) => string) {
  const map = new Map<string, DonorForMatching | typeof AMBIGUOUS>()
  for (const donor of donors) {
    const key = keyOf(donor)
    if (key) map.set(key, map.has(key) ? AMBIGUOUS : donor)
  }
  return map
}

/**
 * Gift history. Each gift goes to someone already in Vantage, found by ID, then by an email only
 * one person has, then by name and email, then by a name only one person has. No one is created,
 * and a gift is left out rather than guessed at.
 */
export function planGiftBatch(
  rows: readonly GiftRow[],
  donors: readonly DonorForMatching[],
  today: IsoDate
): { gifts: PlannedGift[]; problems: RowProblem[] } {
  const byId = index(donors, (d) => idKey(clean(d.external_id)))
  const byEmail = index(donors, (d) => clean(d.email).toLowerCase())
  const byNameEmail = index(donors, (d) => (clean(d.display_name) ? nameEmailKey(clean(d.display_name), clean(d.email)) : ""))
  const byName = index(donors, (d) => clean(d.display_name).toLowerCase())

  const gifts: PlannedGift[] = []
  const problems: RowProblem[] = []

  for (const row of rows) {
    const rowNumber = Number.isInteger(row?.row) ? row.row : 0
    const before = problems.length
    const amount = checkAmount(row?.amount)
    if (!amount.ok) {
      problems.push({ row: rowNumber, kind: "amount", effect: "row", message: amountProblemText(String(row?.amount), amount.problem, "row") })
    }
    const date = checkDate(row?.date, today)
    if (!date.ok) {
      problems.push({ row: rowNumber, kind: "date", effect: "row", message: dateProblemText(String(row?.date ?? ""), date.problem, "row") })
    }
    if (problems.length > before || !amount.ok || !date.ok) continue

    const externalId = clean(row.external_id)
    const email = clean(row.email)
    const name = clean(row.display_name)
    if (!externalId && !email && !name) {
      problems.push({ row: rowNumber, kind: "no_person", effect: "row", message: NO_PERSON })
      continue
    }

    // Someone found by email or name is the person only if they do not carry a different ID.
    const fits = (hit: DonorForMatching | typeof AMBIGUOUS | undefined): hit is DonorForMatching =>
      hit !== undefined && hit !== AMBIGUOUS && (!externalId || !clean(hit.external_id))

    let donor: DonorForMatching | undefined
    let unsure: string | null = null
    const byTheirId = externalId ? byId.get(idKey(externalId)) : undefined
    if (byTheirId !== undefined && byTheirId !== AMBIGUOUS) donor = byTheirId
    if (!donor && email) {
      const hit = byEmail.get(email.toLowerCase())
      if (fits(hit)) donor = hit
      else if (hit === AMBIGUOUS) unsure = sameEmailText(email)
    }
    if (!donor && name) {
      const hit = byNameEmail.get(nameEmailKey(name, email))
      if (fits(hit)) donor = hit
    }
    if (!donor && name) {
      const hit = byName.get(name.toLowerCase())
      if (fits(hit)) donor = hit
      else if (hit === AMBIGUOUS) unsure = sameNameText(name)
    }

    if (!donor) {
      problems.push(
        unsure
          ? { row: rowNumber, kind: "ambiguous", effect: "row", message: unsure }
          : { row: rowNumber, kind: "no_match", effect: "row", message: noMatchText(externalId || email || name) }
      )
      continue
    }

    gifts.push({
      row: rowNumber,
      donorId: donor.id,
      amount: amount.amount,
      date: date.date,
      method: parseMethod(row.payment_method),
      memo: clean(row.memo) || null,
      who: personKey(externalId, email, name),
      earlier: earlierOf(row.earlier),
      category: clean(row.category) || null,
      campaign: clean(row.campaign) || null,
      fund: clean(row.fund) || null,
    })
  }
  return { gifts, problems }
}

/** A gift as stored, as far as the import needs to see it. */
export interface StoredGift {
  donor_id: string
  amount: number | string | null
  date: string | null
  memo: string | null
  source: string | null
}

/** The `source` this import writes, and the one it counts when asking "was this brought in before?". */
export const IMPORT_SOURCE = "csv_import"

function giftKey(donorId: string, date: string, amount: number): string {
  return `${donorId}|${date}|${Math.round(amount * 100)}`
}

/**
 * The last word on a batch's gifts, given what those people already have stored.
 *
 * Brought in before: for one person, day and amount, Vantage holds N gifts from a spreadsheet,
 * the batch has M, and E identical gifts came earlier in the same file (in batches already sent).
 * After this batch Vantage should hold E + M, so N - E of the batch's gifts are already there
 * (never fewer than none or more than M) and the rest are added. So the same file twice adds
 * nothing, a batch sent twice adds nothing, and two real gifts of the same amount on the same day
 * both come in, whether or not a batch boundary falls between them.
 *
 * E comes from the browser, which has the whole file: each gift carries `earlier`, counted among
 * rows that name the person the same way (`who`). Rows that name one person in two ways are
 * counted once per way. Without `earlier` the batch is taken to be the whole file (E = 0).
 *
 * Notes: the database keeps one gift per person per note (the QuickBooks sync relies on it), so a
 * note the person already has is numbered: "Monthly gift", "Monthly gift (2)", "Monthly gift (3)".
 */
export function settleGifts<
  G extends { row: number; donorId: string; amount: number; date: IsoDate; memo: string | null; who?: string; earlier?: number },
>(gifts: readonly G[], stored: readonly StoredGift[]): { add: G[]; already: number[] } {
  const broughtIn = new Map<string, number>()
  const notes = new Map<string, Set<string>>()
  for (const s of stored) {
    if (s.memo !== null) notes.set(s.donor_id, (notes.get(s.donor_id) ?? new Set()).add(s.memo))
    if (s.source !== IMPORT_SOURCE || !s.date || s.amount === null) continue
    const key = giftKey(s.donor_id, s.date.slice(0, 10), Number(s.amount))
    broughtIn.set(key, (broughtIn.get(key) ?? 0) + 1)
  }

  // Per person, day and amount: how many the batch has, and how many came earlier in the file.
  const inBatch = new Map<string, { count: number; earlierByWho: Map<string, number> }>()
  for (const gift of gifts) {
    const key = giftKey(gift.donorId, gift.date, gift.amount)
    const group = inBatch.get(key) ?? { count: 0, earlierByWho: new Map<string, number>() }
    inBatch.set(key, group)
    group.count++
    const who = gift.who ?? ""
    const earlier = earlierOf(gift.earlier)
    group.earlierByWho.set(who, Math.min(group.earlierByWho.get(who) ?? earlier, earlier))
  }
  const alreadyHere = new Map<string, number>()
  for (const [key, group] of inBatch) {
    let earlier = 0
    for (const n of group.earlierByWho.values()) earlier += n
    alreadyHere.set(key, Math.max(0, Math.min(group.count, (broughtIn.get(key) ?? 0) - earlier)))
  }

  const add: G[] = []
  const already: number[] = []
  for (const gift of gifts) {
    const key = giftKey(gift.donorId, gift.date, gift.amount)
    const left = alreadyHere.get(key) ?? 0
    if (left > 0) {
      alreadyHere.set(key, left - 1)
      already.push(gift.row)
      continue
    }
    if (gift.memo === null) {
      add.push(gift)
      continue
    }
    const taken = notes.get(gift.donorId) ?? new Set<string>()
    notes.set(gift.donorId, taken)
    let memo = gift.memo
    for (let n = 2; taken.has(memo); n++) memo = `${gift.memo} (${n})`
    taken.add(memo)
    add.push(memo === gift.memo ? gift : { ...gift, memo })
  }
  return { add, already }
}

/** A gift that was brought in before, as a row to report. */
export function alreadyProblem(row: number): RowProblem {
  return { row, kind: "already", effect: "gift", message: ALREADY_HERE }
}

export type LabelType = "category" | "campaign" | "fund"
export interface LabelOption {
  id: string
  type: LabelType
  name: string
}

const LABEL_TYPES: readonly LabelType[] = ["fund", "campaign", "category"]

function labelKey(type: LabelType, name: string): string {
  return `${type}|${name.trim().toLowerCase()}`
}

/** The id of the organisation's label with this name, whatever the capitals. */
export function labelId(options: readonly LabelOption[], type: LabelType, name: string | null): string | null {
  if (!name) return null
  const key = labelKey(type, name)
  return options.find((o) => labelKey(o.type, o.name) === key)?.id ?? null
}

/**
 * Most new funds, campaigns or categories one import will add. More than this in one
 * column almost always means the wrong column was matched to it.
 */
export const MAX_NEW_LABELS = 100

/** The kind of label there are too many new ones of, if any. */
export function labelsOverLimit(fresh: ReadonlyArray<{ type: LabelType; name: string }>): LabelType | null {
  return LABEL_TYPES.find((type) => fresh.filter((l) => l.type === type).length > MAX_NEW_LABELS) ?? null
}

/** Funds, campaigns and categories named in the gifts that the organisation does not have yet: each once, as first spelled. */
export function newLabels(
  gifts: ReadonlyArray<Partial<Record<LabelType, string | null>>>,
  options: readonly LabelOption[]
): Array<{ type: LabelType; name: string }> {
  const seen = new Set(options.map((o) => labelKey(o.type, o.name)))
  const fresh: Array<{ type: LabelType; name: string }> = []
  for (const gift of gifts) {
    for (const type of LABEL_TYPES) {
      const name = (gift[type] ?? "").trim()
      if (!name || seen.has(labelKey(type, name))) continue
      seen.add(labelKey(type, name))
      fresh.push({ type, name })
    }
  }
  return fresh
}
