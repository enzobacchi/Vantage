/**
 * Address fixes go to QuickBooks: every rule about address shapes, in one pure module.
 * Design: docs/superpowers/specs/2026-12-18-quickbooks-address-writeback-design.md.
 *
 * Vantage keeps a donor's address as a street string plus city, state and zip. For a donor that
 * came from QuickBooks the street string is the whole flattened address (`stringifyBillAddr`:
 * "12 Oak St, Fargo, ND, 58102, USA"), with city, state and zip repeated in their own fields.
 * Going back to QuickBooks, the street becomes `Line1` with any trailing city / state / zip /
 * country pieces removed, so an old zip left in the Address box never lands inside `Line1`.
 */

import {
  getCityStateZipFromBillAddr,
  stringifyBillAddr,
  type QBBillAddr,
} from "@/lib/quickbooks-helpers"

export type AddressPart = "billing" | "mailing"
export const ADDRESS_PARTS: readonly AddressPart[] = ["billing", "mailing"]

export type VantageAddress = {
  street: string | null
  city: string | null
  state: string | null
  zip: string | null
}

export type CityStateZip = { city: string | null; state: string | null; zip: string | null }

export type DonorAddressRow = {
  billing_address: string | null
  city: string | null
  state: string | null
  zip: string | null
  mailing_address: string | null
  mailing_city: string | null
  mailing_state: string | null
  mailing_zip: string | null
}

/** The eight donor columns that make up the two addresses. */
export const ADDRESS_FIELDS = [
  "billing_address",
  "city",
  "state",
  "zip",
  "mailing_address",
  "mailing_city",
  "mailing_state",
  "mailing_zip",
] as const satisfies readonly (keyof DonorAddressRow)[]

/** Address columns plus the map pin: what the sync leaves alone for a donor whose fix is waiting. */
export const PROTECTED_SYNC_KEYS: readonly string[] = [...ADDRESS_FIELDS, "location_lat", "location_lng"]

export function partOf(row: DonorAddressRow, part: AddressPart): VantageAddress {
  return part === "billing"
    ? { street: row.billing_address, city: row.city, state: row.state, zip: row.zip }
    : { street: row.mailing_address, city: row.mailing_city, state: row.mailing_state, zip: row.mailing_zip }
}

function cityStateZipOf(row: DonorAddressRow, part: AddressPart): CityStateZip {
  const a = partOf(row, part)
  return { city: a.city, state: a.state, zip: a.zip }
}

// ── Comparing ────────────────────────────────────────────────────────────────

/** Lower case, punctuation as spaces, single spaces. */
function norm(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

const COUNTRY_WORDS = new Set(["usa", "us", "u s a", "u s", "united states", "united states of america", "canada"])
const ZIP_SHAPE = /^\d{5}( \d{4})?$/
const STATE_ZIP_SHAPE = /^([a-z]{2}) \d{5}( \d{4})?$/
const US_STATES = new Set(
  (
    "al ak az ar ca co ct de dc fl ga hi id il in ia ks ky la me md ma mi mn ms mo mt ne nv nh nj nm ny nc nd oh ok or pa ri sc sd tn tx ut vt va wa wv wi wy " +
    "as gu mp pr vi aa ae ap"
  ).split(" ")
)

/**
 * The street with trailing city / state / zip / country pieces removed. A piece is a
 * comma-separated part; it is a tail piece when it matches (ignoring case, spacing and
 * punctuation) one of the known values, a "state zip" or "city state zip" made from them, a
 * country name, or a US state code followed by a zip. With `loose` (comparing only, never
 * what is sent) any zip-shaped piece counts too. The first piece is never removed.
 */
export function streetOnly(
  street: string | null | undefined,
  known: CityStateZip[],
  country?: string | null,
  loose = false
): string {
  const pieces = (street ?? "")
    .split(",")
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  if (pieces.length === 0) return ""

  const tails = new Set<string>()
  for (const k of known) {
    const city = norm(k.city)
    const state = norm(k.state)
    const zip = norm(k.zip)
    for (const v of [city, state, zip, `${state} ${zip}`, `${city} ${state}`, `${city} ${state} ${zip}`]) {
      const t = v.replace(/\s+/g, " ").trim()
      if (t) tails.add(t)
    }
  }
  const countryNorm = norm(country)
  if (countryNorm) tails.add(countryNorm)

  const isTail = (piece: string): boolean => {
    const n = norm(piece)
    if (tails.has(n) || COUNTRY_WORDS.has(n)) return true
    const stateZip = STATE_ZIP_SHAPE.exec(n)
    if (stateZip && US_STATES.has(stateZip[1]!)) return true
    return loose && ZIP_SHAPE.test(n)
  }

  let end = pieces.length
  while (end > 1 && isTail(pieces[end - 1]!)) end--
  return pieces.slice(0, end).join(", ")
}

/**
 * Same address in substance: street (without its own tail), city, state and zip, ignoring case,
 * spacing and punctuation. For finding differences between Vantage and QuickBooks (the catch-up
 * list, checks after a sync), never for deciding whether to send: a fix of capitals or
 * punctuation is a real fix.
 */
export function addressesEqual(a: VantageAddress, b: VantageAddress): boolean {
  const key = (x: VantageAddress) =>
    [norm(streetOnly(x.street, [{ city: x.city, state: x.state, zip: x.zip }], null, true)), norm(x.city), norm(x.state), norm(x.zip)].join("|")
  return key(a) === key(b)
}

/** Trimmed, single-spaced; empty is null. */
function tidy(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim()
}

/** Exactly the same text, apart from spacing: what a person typed is what counts. */
function sameText(a: VantageAddress, b: VantageAddress): boolean {
  return (
    tidy(a.street) === tidy(b.street) && tidy(a.city) === tidy(b.city) && tidy(a.state) === tidy(b.state) && tidy(a.zip) === tidy(b.zip)
  )
}

/** Which of the two addresses a save changed. Capitals and punctuation count; spacing does not. */
export function changedParts(before: DonorAddressRow, after: DonorAddressRow): AddressPart[] {
  return ADDRESS_PARTS.filter((part) => !sameText(partOf(before, part), partOf(after, part)))
}

/** Whether QuickBooks already holds exactly the address that would be sent (spacing aside). */
export function qbAlreadyHas(current: QBBillAddr | null | undefined, wanted: QBBillAddr): boolean {
  const keys = ["Line1", "Line2", "Line3", "Line4", "Line5", "City", "CountrySubDivisionCode", "PostalCode"] as const
  return keys.every((k) => tidy(current?.[k]) === tidy(wanted[k]))
}

// ── QuickBooks shapes ────────────────────────────────────────────────────────

/** A QuickBooks address as the sync stores it in Vantage. */
export function qbToVantage(addr: QBBillAddr | null | undefined): VantageAddress {
  const street = stringifyBillAddr(addr)
  const { city, state, zip } = getCityStateZipFromBillAddr(addr)
  return { street: street || null, city, state, zip }
}

/**
 * The QuickBooks address to send for a Vantage address. `tails` are other city / state / zip
 * values a stale tail in the street may still carry (the values before the edit, and the
 * customer's current ones). Lines 2 to 5 are sent empty so old lines do not survive; country is
 * kept from the customer (Vantage has no country field).
 */
export function vantageToQb(next: VantageAddress, tails: CityStateZip[], current: QBBillAddr | null | undefined): QBBillAddr {
  const known = [{ city: next.city, state: next.state, zip: next.zip }, ...tails]
  const out: QBBillAddr = {
    Line1: streetOnly(next.street, known, current?.Country),
    Line2: "",
    Line3: "",
    Line4: "",
    Line5: "",
    City: next.city?.trim() ?? "",
    CountrySubDivisionCode: next.state?.trim() ?? "",
    PostalCode: next.zip?.trim() ?? "",
  }
  if (current?.Country) out.Country = current.Country
  return out
}

/** City, state and zip of a QuickBooks address, as the sync reads them. */
export function qbCityStateZip(addr: QBBillAddr | null | undefined): CityStateZip {
  return getCityStateZipFromBillAddr(addr)
}

// ── The waiting mark ─────────────────────────────────────────────────────────

export type Mark = {
  parts: AddressPart[]
  /** City, state and zip before the first edit of each waiting part. */
  before: Partial<Record<AddressPart, CityStateZip>>
  changedAt: string
  changedBy: string | null
  realmId: string
}

/**
 * The mark after an edit that changed `parts`. A part already waiting keeps the before-values
 * of its first edit (the address QuickBooks still has); a mark for another company is replaced.
 */
export function mergeMark(
  existing: Mark | null,
  parts: AddressPart[],
  before: DonorAddressRow,
  now: string,
  userId: string,
  realmId: string
): Mark {
  const keep = existing && existing.realmId === realmId ? existing : null
  const union = ADDRESS_PARTS.filter((p) => parts.includes(p) || (keep?.parts.includes(p) ?? false))
  const merged: Partial<Record<AddressPart, CityStateZip>> = {}
  for (const p of union) {
    const kept = keep?.before[p]
    merged[p] = kept ?? cityStateZipOf(before, p)
  }
  return { parts: union, before: merged, changedAt: now, changedBy: userId, realmId }
}

/** The donor columns that hold a fresh (pending, untried) mark. */
export function markColumns(mark: Mark): Record<string, unknown> {
  return {
    qb_address_status: "pending",
    qb_address_error: null,
    qb_address_attempts: 0,
    qb_address_changed_at: mark.changedAt,
    qb_address_changed_by: mark.changedBy,
    qb_address_parts: mark.parts,
    qb_address_realm_id: mark.realmId,
    qb_address_before: mark.before,
  }
}

/**
 * The columns that clear a mark. `qb_address_changed_at` is kept as the time of the last fix,
 * so a sync that was already running when the fix went out still leaves that address alone.
 */
export const CLEARED_MARK: Readonly<Record<string, unknown>> = {
  qb_address_status: null,
  qb_address_error: null,
  qb_address_attempts: 0,
  qb_address_changed_by: null,
  qb_address_parts: null,
  qb_address_realm_id: null,
  qb_address_before: null,
}

/** The columns read with a donor to know its mark. */
export const MARK_SELECT =
  "qb_address_status,qb_address_error,qb_address_attempts,qb_address_changed_at,qb_address_changed_by,qb_address_parts,qb_address_realm_id,qb_address_before"

function isCityStateZip(v: unknown): v is CityStateZip {
  return !!v && typeof v === "object"
}

/** The mark held on a donor row, or null when nothing is waiting (or the row is malformed). */
export function markFromRow(r: Record<string, unknown> | null | undefined): Mark | null {
  if (!r || (r.qb_address_status !== "pending" && r.qb_address_status !== "failed")) return null
  const parts = Array.isArray(r.qb_address_parts)
    ? ADDRESS_PARTS.filter((p) => (r.qb_address_parts as unknown[]).includes(p))
    : []
  const realmId = typeof r.qb_address_realm_id === "string" ? r.qb_address_realm_id : ""
  const changedAt = typeof r.qb_address_changed_at === "string" ? r.qb_address_changed_at : ""
  const rawBefore = r.qb_address_before && typeof r.qb_address_before === "object" ? (r.qb_address_before as Record<string, unknown>) : {}
  const before: Partial<Record<AddressPart, CityStateZip>> = {}
  for (const p of ADDRESS_PARTS) {
    const v = rawBefore[p]
    if (isCityStateZip(v)) {
      const o = v as Record<string, unknown>
      const str = (x: unknown) => (typeof x === "string" ? x : null)
      before[p] = { city: str(o.city), state: str(o.state), zip: str(o.zip) }
    }
  }
  return {
    parts,
    before,
    changedAt,
    changedBy: typeof r.qb_address_changed_by === "string" ? r.qb_address_changed_by : null,
    realmId,
  }
}

// ── The sync ─────────────────────────────────────────────────────────────────

/**
 * Splits the sync's donor rows into those it may write in full and those whose address fix is
 * still waiting. Protected rows lose every address and pin key, on every row, because a key
 * missing from some rows of one bulk upsert is sent as null. They go in their own upsert.
 */
export function splitProtected<T extends Record<string, unknown>>(
  rows: T[],
  protectedIds: ReadonlySet<string>
): { normal: T[]; protectedRows: Record<string, unknown>[] } {
  if (protectedIds.size === 0) return { normal: rows, protectedRows: [] }
  const normal: T[] = []
  const protectedRows: Record<string, unknown>[] = []
  for (const r of rows) {
    if (protectedIds.has(String(r.qb_customer_id))) {
      const copy: Record<string, unknown> = { ...r }
      for (const k of PROTECTED_SYNC_KEYS) delete copy[k]
      protectedRows.push(copy)
    } else {
      normal.push(r)
    }
  }
  return { normal, protectedRows }
}
