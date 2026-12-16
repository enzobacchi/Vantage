/** Reading, checking and changing a list's chosen columns. Pure: storage and the server are the caller's job. */

import type { FieldDef } from "@/lib/reports-v2/fields"

import {
  columnOf,
  DEFAULT_COLUMNS,
  fieldColumnId,
  MAX_COLUMNS,
  partOf,
  PARTS,
  PERSON_MIN_WIDTH,
  TICK_WIDTH,
  type ColumnId,
} from "./parts"

const PHONE_PERSON_WIDTH = 160

function isColumnId(value: unknown, fields: readonly FieldDef[]): value is ColumnId {
  return typeof value === "string" && columnOf(value, fields) !== null
}

/**
 * Forgiving read of a list's stored columns. Entries it cannot use are left out. `dropped` counts
 * the columns that are no longer available (what the screen tells the person about): an entry that
 * is not a known column. A repeat loses no column, and Meter with meters off is left out silently.
 */
export function readColumns(
  stored: unknown, features: { meter: boolean },
  fields: readonly FieldDef[]
): { columns: ColumnId[]; dropped: number } {
  if (!Array.isArray(stored)) {
    return { columns: DEFAULT_COLUMNS.filter((id) => id !== "meter" || features.meter), dropped: 0 }
  }
  const columns: ColumnId[] = []
  let dropped = 0
  for (const entry of stored) {
    if (!isColumnId(entry, fields)) {
      dropped += 1
      continue
    }
    if (columns.includes(entry)) continue
    if (entry === "meter" && !features.meter) continue
    columns.push(entry)
  }
  return { columns: columns.slice(0, MAX_COLUMNS), dropped }
}

/** Strict check for the server: known ids, no repeats, within the cap. */
export function checkColumns(raw: unknown, fields: readonly FieldDef[]): ColumnId[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_COLUMNS) return null
  const ids: ColumnId[] = []
  for (const entry of raw) {
    if (!isColumnId(entry, fields) || ids.includes(entry)) return null
    ids.push(entry)
  }
  return ids
}

/**
 * The shape of a stored list of columns, without the organisation's fields (a browser tab's
 * remembered choice has none to hand): known parts or `field:` ids, no repeats, within the cap.
 * Whether a field still exists is `readColumns`' and the server's job.
 */
export function checkColumnShapes(raw: unknown): ColumnId[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_COLUMNS) return null
  const ids: ColumnId[] = []
  for (const entry of raw) {
    const ok = typeof entry === "string" && (partOf(entry) !== null || (entry.startsWith("field:") && entry.length > 6))
    if (!ok || ids.includes(entry as ColumnId)) return null
    ids.push(entry as ColumnId)
  }
  return ids
}

/** Turning on keeps every part first, in catalogue order, then fields in the fields' order; at the cap or already on, the same array comes back. */
export function toggleColumn(columns: readonly ColumnId[], id: ColumnId, on: boolean, fields: readonly FieldDef[]): ColumnId[] {
  if (!on) return columns.filter((c) => c !== id)
  if (columns.includes(id) || columns.length >= MAX_COLUMNS) return columns as ColumnId[]
  const next = new Set<ColumnId>([...columns, id])
  const order: ColumnId[] = [...PARTS.map((p) => p.id), ...fields.map(fieldColumnId)]
  return order.filter((c) => next.has(c))
}

export function sameColumns(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

/** The columns whose data is fetched for the rows on screen. */
export function pageParts(columns: readonly ColumnId[], fields: readonly FieldDef[]): ColumnId[] {
  return columns.filter((id) => columnOf(id, fields)?.source === "page")
}

export function tableMinWidth(columns: readonly ColumnId[], phone: boolean, fields: readonly FieldDef[]): number {
  const person = phone ? PHONE_PERSON_WIDTH : PERSON_MIN_WIDTH
  return TICK_WIDTH + person + columns.reduce((sum, id) => sum + (columnOf(id, fields)?.width ?? 0), 0)
}
