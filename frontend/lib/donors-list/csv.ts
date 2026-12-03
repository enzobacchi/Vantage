/** The donors CSV, byte for byte what v1's bulk export writes (components/views/donor-crm-view.tsx). Pure. */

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
  if (val.includes(",") || val.includes('"') || val.includes("\n")) {
    return `"${val.replace(/"/g, '""')}"`
  }
  return val
}

export function buildDonorCsv(
  rows: readonly ExportRow[],
  customDefs: ReadonlyArray<{ key: string; label: string }>
): string {
  const headers = [...HEADERS, ...customDefs.map((c) => c.label)]
  const lines = rows.map((d) => [
    d.id,
    d.externalId ?? "",
    d.name,
    d.email ?? "",
    d.state ?? "",
    d.billingAddress ?? "",
    String(d.totalLifetimeValue ?? ""),
    d.lastDonationDate ?? "",
    String(d.lastDonationAmount ?? ""),
    d.notes ?? "",
    ...customDefs.map((c) => cell(d.customFields[c.key])),
  ])
  return [headers.map(escape).join(","), ...lines.map((r) => r.map(escape).join(","))].join("\n")
}

export function csvFileName(today: string): string {
  return `vantage-donors-${today}.csv`
}
