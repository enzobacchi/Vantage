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

/** More columns after today's (a list's own): their headers, and each person's cells in the same order. */
export interface ExtraColumns {
  headers: readonly string[]
  cells(donorId: string): readonly string[]
}

/** Without `extra` (or with none of its headers) the file is today's, byte for byte. */
export function buildDonorCsv(
  rows: readonly ExportRow[],
  customDefs: ReadonlyArray<{ key: string; label: string }>,
  extra?: ExtraColumns
): string {
  const more = extra?.headers ?? []
  const headers = [...HEADERS.map(escape), ...customDefs.map((c) => text(c.label)), ...more.map(text)]
  // Every line gets every column, also when a person's cells come back short.
  const extraCells = (donorId: string): string[] => {
    if (!extra || more.length === 0) return []
    const cells = extra.cells(donorId)
    return more.map((_, i) => text(cells[i] ?? ""))
  }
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
    ...extraCells(d.id),
  ])
  return [headers.join(","), ...lines.map((r) => r.join(","))].join("\n")
}

export function csvFileName(today: string): string {
  return `vantage-donors-${today}.csv`
}

/** How much of a list's name a file name keeps. */
const FILE_NAME_MAX = 60

/** A list's file: its name in lower case with dashes, then the day. "list" when the name has nothing a file name can hold. */
export function listFileName(title: string, today: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, FILE_NAME_MAX)
    .replace(/-+$/, "")
  return `vantage-${slug || "list"}-${today}.csv`
}
