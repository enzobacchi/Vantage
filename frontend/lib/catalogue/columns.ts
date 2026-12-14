/** Reading, checking and changing a list's chosen columns. Pure: storage and the server are the caller's job. */

import { DEFAULT_COLUMNS, MAX_COLUMNS, partOf, PARTS, PERSON_MIN_WIDTH, TICK_WIDTH, type PartId } from "./parts"

const PHONE_PERSON_WIDTH = 160

function isPartId(value: unknown): value is PartId {
  return typeof value === "string" && partOf(value) !== null
}

/**
 * Forgiving read of a list's stored columns. Entries it cannot use are left out. `dropped` counts
 * the columns that are no longer available (what the screen tells the person about): an entry that
 * is not a known column. A repeat loses no column, and Meter with meters off is left out silently.
 */
export function readColumns(stored: unknown, features: { meter: boolean }): { columns: PartId[]; dropped: number } {
  if (!Array.isArray(stored)) {
    return { columns: DEFAULT_COLUMNS.filter((id) => id !== "meter" || features.meter), dropped: 0 }
  }
  const columns: PartId[] = []
  let dropped = 0
  for (const entry of stored) {
    if (!isPartId(entry)) {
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
export function checkColumns(raw: unknown): PartId[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_COLUMNS) return null
  const ids: PartId[] = []
  for (const entry of raw) {
    if (!isPartId(entry) || ids.includes(entry)) return null
    ids.push(entry)
  }
  return ids
}

/** Turning on keeps catalogue order; at the cap or already on, the same array comes back. */
export function toggleColumn(columns: readonly PartId[], id: PartId, on: boolean): PartId[] {
  if (!on) return columns.filter((c) => c !== id)
  if (columns.includes(id) || columns.length >= MAX_COLUMNS) return columns as PartId[]
  const next = new Set<PartId>([...columns, id])
  return PARTS.map((p) => p.id).filter((c) => next.has(c))
}

export function sameColumns(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

/** The columns whose data is fetched for the rows on screen. */
export function pageParts(columns: readonly PartId[]): PartId[] {
  return columns.filter((id) => partOf(id)?.source === "page")
}

export function tableMinWidth(columns: readonly PartId[], phone: boolean): number {
  const person = phone ? PHONE_PERSON_WIDTH : PERSON_MIN_WIDTH
  return TICK_WIDTH + person + columns.reduce((sum, id) => sum + (partOf(id)?.width ?? 0), 0)
}
