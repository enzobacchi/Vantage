/** A list's columns in the Donors file: which ones are added, their headers and their cells. Pure. */

import { money } from "@/lib/donor-profile/format"

import type { PageValues } from "./cells"
import { PARTS, type ColumnId, type PartId } from "./parts"

/** The chosen columns the Donors file does not already have, in catalogue order. A field column is never one: the file already carries the organisation's custom fields. */
export function exportParts(columns: readonly ColumnId[]): PartId[] {
  return PARTS.filter((p) => p.csvHeader !== null && columns.includes(p.id)).map((p) => p.id)
}

export function exportHeaders(columns: readonly ColumnId[]): string[] {
  return PARTS.filter((p) => p.csvHeader !== null && columns.includes(p.id)).map((p) => p.csvHeader ?? "")
}

/** Those of them whose values are fetched; the others the browser already holds. */
export function fetchedExportParts(columns: readonly ColumnId[]): PartId[] {
  return PARTS.filter((p) => p.csvHeader !== null && p.source === "page" && columns.includes(p.id)).map((p) => p.id)
}

function held<T>(record: Record<string, T> | undefined, donorId: string): T | undefined {
  return record && Object.hasOwn(record, donorId) ? record[donorId] : undefined
}

/** A fetched column as a file holds it: a plain number for money, the day as stored. */
function fetched(part: PartId, donorId: string, values: PageValues): string {
  switch (part) {
    case "given_this_year": {
      const amount = held(values.given_this_year, donorId)
      return amount === undefined ? "" : String(amount)
    }
    case "first_gift": {
      const gift = held(values.first_gift, donorId)
      if (!gift) return ""
      // A plain hyphen: the file carries no byte-order mark, so a spreadsheet program may
      // read it as Windows-1252 and garble a middle dot.
      return gift.amount === null ? gift.date : `${gift.date} - ${money(gift.amount)}`
    }
    case "tags":
      return (held(values.tags, donorId) ?? []).join("; ")
    case "phone":
      return held(values.phone, donorId) ?? ""
    default:
      return ""
  }
}

/**
 * One person's cells for the extra columns, in `exportHeaders`' order. `local` writes the columns
 * the browser already holds (Where they stand, Meter, Owner).
 */
export function exportCells(
  columns: readonly ColumnId[],
  donorId: string,
  values: PageValues,
  local: Partial<Record<PartId, (donorId: string) => string>>
): string[] {
  return exportParts(columns).map((part) => {
    const write = local[part]
    // The screen's own middle dot ("20 of 20 · Ready") is a hyphen in a file, as in First Gift.
    return write ? write(donorId).replaceAll(" · ", " - ") : fetched(part, donorId, values)
  })
}
