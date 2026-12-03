/** The donors CSV: same columns and order as v1's bulk export (components/views/donor-crm-view.tsx), except that text cells a spreadsheet would run as a formula are prefixed with a single quote. Pure. */

import type { ExportRow } from "./types"

const HEADERS = [
  "ID",
  "External ID",
  "Name",
  "Email",
  "State",
  "Billing Address",
  "Total Giving",
  "Last Donation Date",
  "Last Donation Amount",
  "Notes",
] as const

function cell(value: unknown): string {
  if (value === null || value === undefined) return ""
  if (typeof value === "string") return value
  if (typeof value === "object") return JSON.stringify(value)
  return String(value)
}

function escape(val: string): string {
  if (val.includes(",") || val.includes('"') || val.includes("\n") || val.includes("\r")) {
    return `"${val.replace(/"/g, '""')}"`
  }
  return val
}

/** Text a spreadsheet would run as a formula gets a leading single quote. Only the first character is checked. */
function guard(val: string): string {
  return /^[=+\-@\t\r]/.test(val) ? `'${val}` : val
}

function text(val: string): string {
  return escape(guard(val))
}

export function buildDonorCsv(
  rows: readonly ExportRow[],
  customDefs: ReadonlyArray<{ key: string; label: string }>
): string {
  const headers = [...HEADERS.map(escape), ...customDefs.map((c) => text(c.label))]
  const lines = rows.map((d) => [
    text(d.id),
    text(d.externalId ?? ""),
    text(d.name),
    text(d.email ?? ""),
    text(d.state ?? ""),
    text(d.billingAddress ?? ""),
    escape(String(d.totalLifetimeValue ?? "")),
    escape(d.lastDonationDate ?? ""),
    escape(String(d.lastDonationAmount ?? "")),
    text(d.notes ?? ""),
    ...customDefs.map((c) => text(cell(d.customFields[c.key]))),
  ])
  return [headers.join(","), ...lines.map((r) => r.join(","))].join("\n")
}

export function csvFileName(today: string): string {
  return `vantage-donors-${today}.csv`
}
