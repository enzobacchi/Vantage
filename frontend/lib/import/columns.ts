/** Which spreadsheet column is which field: the two field lists and the guess made from the header row. Pure. */

export type ImportMode = "donors" | "donations"

export interface ImportField {
  value: string
  label: string
  required?: boolean
}

/** Donors mode: one person per row, optionally with one gift. A row needs a name, or a first or last name. */
export const DONOR_FIELDS: readonly ImportField[] = [
  { value: "display_name", label: "Name", required: true },
  { value: "external_id", label: "External ID" },
  { value: "first_name", label: "First Name" },
  { value: "last_name", label: "Last Name" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "billing_address", label: "Address" },
  { value: "city", label: "City" },
  { value: "state", label: "State" },
  { value: "zip", label: "Zip" },
  { value: "donor_type", label: "Donor Type" },
  { value: "amount", label: "Donation Amount" },
  { value: "date", label: "Donation Date" },
  { value: "payment_method", label: "Payment Method" },
  { value: "memo", label: "Memo / Notes" },
]

/** Gift history: one gift per row, given to someone already in Vantage. No one is created in this mode. */
export const DONATION_FIELDS: readonly ImportField[] = [
  { value: "amount", label: "Amount", required: true },
  { value: "date", label: "Date", required: true },
  { value: "external_id", label: "Donor External ID" },
  { value: "email", label: "Donor Email" },
  { value: "display_name", label: "Donor Name" },
  { value: "payment_method", label: "Payment Method" },
  { value: "memo", label: "Memo / Notes" },
  { value: "category", label: "Category" },
  { value: "campaign", label: "Campaign" },
  { value: "fund", label: "Fund" },
]

export const SKIP_VALUE = "__skip__"

/** Column index -> field value ("email", or "cf:<key>" for one of the organisation's own fields). */
export type ColumnMap = Record<number, string>

/** Header as written in other systems (flattened by `normalise`) -> our field. */
const HEADER_FIELDS: Record<string, string> = {
  "external id": "external_id",
  "account number": "external_id",
  "account id": "external_id",
  "account #": "external_id",
  "account no": "external_id",
  "bloomerang id": "external_id",
  "constituent id": "external_id",
  "constituent number": "external_id",
  "donor id": "external_id",
  "donor number": "external_id",
  "customer id": "external_id",

  name: "display_name",
  "display name": "display_name",
  "full name": "display_name",
  "donor name": "display_name",
  donor: "display_name",
  "account name": "display_name",
  "constituent name": "display_name",
  "first name": "first_name",
  firstname: "first_name",
  first: "first_name",
  "last name": "last_name",
  lastname: "last_name",
  last: "last_name",
  surname: "last_name",

  email: "email",
  "email address": "email",
  "e-mail": "email",
  "primary email": "email",
  "primary email address": "email",
  "donor email": "email",
  phone: "phone",
  "phone number": "phone",
  telephone: "phone",
  "primary phone": "phone",
  "primary phone number": "phone",
  "home phone": "phone",
  "mobile phone": "phone",
  mobile: "phone",
  cell: "phone",

  address: "billing_address",
  "street address": "billing_address",
  "billing address": "billing_address",
  "address line 1": "billing_address",
  "address 1": "billing_address",
  address1: "billing_address",
  street: "billing_address",
  "primary street": "billing_address",
  "primary address": "billing_address",
  "primary street address": "billing_address",
  "mailing address": "billing_address",
  city: "city",
  "primary city": "city",
  state: "state",
  st: "state",
  "state/province": "state",
  "primary state": "state",
  zip: "zip",
  "zip code": "zip",
  zipcode: "zip",
  "postal code": "zip",
  postal: "zip",
  "zip/postal code": "zip",
  "primary zip": "zip",
  "primary zip code": "zip",
  "primary postal code": "zip",

  type: "donor_type",
  "donor type": "donor_type",
  "account type": "donor_type",
  "constituent type": "donor_type",

  amount: "amount",
  "donation amount": "amount",
  "gift amount": "amount",
  "transaction amount": "amount",
  "revenue amount": "amount",
  total: "amount",
  date: "date",
  "donation date": "date",
  "gift date": "date",
  "transaction date": "date",
  "date received": "date",
  "payment method": "payment_method",
  "payment type": "payment_method",
  method: "payment_method",
  memo: "memo",
  notes: "memo",
  note: "memo",
  comment: "memo",
  comments: "memo",
  description: "memo",

  category: "category",
  campaign: "campaign",
  fund: "fund",
}

/** Lower case, no byte-order mark, underscores as spaces, single spaces. */
function normalise(header: string): string {
  return header.replace(/^﻿/, "").replace(/_/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
}

export function fieldsFor(mode: ImportMode): readonly ImportField[] {
  return mode === "donors" ? DONOR_FIELDS : DONATION_FIELDS
}

/**
 * The first guess at which column is which, from the header row. A field goes to the first
 * column that matches it; the organisation's own fields match by their label, in donors mode only.
 */
export function autoMapColumns(
  headers: readonly string[],
  mode: ImportMode,
  customFields: ReadonlyArray<{ key: string; label: string }>
): ColumnMap {
  const allowed = new Set(fieldsFor(mode).map((f) => f.value))
  const custom = new Map<string, string>(
    mode === "donors" ? customFields.map((d) => [normalise(d.label), `cf:${d.key}`]) : []
  )
  const map: ColumnMap = {}
  const used = new Set<string>()
  headers.forEach((header, i) => {
    const key = normalise(header)
    const known = Object.prototype.hasOwnProperty.call(HEADER_FIELDS, key) ? HEADER_FIELDS[key] : undefined
    const field = known && allowed.has(known) ? known : custom.get(key)
    if (!field || used.has(field)) return
    map[i] = field
    used.add(field)
  })
  return map
}

/** Whether enough columns are matched to go on. */
export function hasRequiredColumns(mode: ImportMode, map: ColumnMap): boolean {
  const mapped = new Set(Object.values(map))
  if (mode === "donors") return mapped.has("display_name") || mapped.has("first_name") || mapped.has("last_name")
  return (
    mapped.has("amount") &&
    mapped.has("date") &&
    (mapped.has("external_id") || mapped.has("email") || mapped.has("display_name"))
  )
}

export function requiredHint(mode: ImportMode): string {
  return mode === "donors"
    ? "Match a column to Name, or to First Name or Last Name, to continue."
    : "Match columns to Amount, Date, and at least one way to find the person (External ID, Email or Name) to continue."
}
