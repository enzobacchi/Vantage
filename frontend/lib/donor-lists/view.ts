/** What the list bar and the table show for a chosen list. Pure: no React, no I/O. */

import { readColumns, sameColumns } from "@/lib/catalogue/columns"
import { columnOf, type ColumnId } from "@/lib/catalogue/parts"
import type { ChipKey, IndexRow, ListChoice, SortKey } from "@/lib/donors-list/types"
import { sameCriteria } from "@/lib/reports-v2/criteria"
import type { FieldDef } from "@/lib/reports-v2/fields"
import type { Criteria, ReportListItem } from "@/lib/reports-v2/types"

import { madeLine } from "./words"

/** A saved list as the server read it. */
export type ListMeta = { item: ReportListItem; criteria: Criteria; columns: ColumnId[]; droppedColumns: number }

/** True when the choice differs from what is stored (a new list always does). */
export function isChanged(choice: ListChoice, meta: ListMeta | null): boolean {
  if (choice.id === null) return true
  if (meta === null) return false
  if (choice.criteria !== null && !sameCriteria(choice.criteria, meta.criteria)) return true
  return choice.columns !== null && !sameColumns(choice.columns, meta.columns)
}

export function barState(
  choice: ListChoice,
  meta: ListMeta | null
): { line: string; save: "save_as" | "save_changes" | "save_copy" | null; canUndo: boolean } {
  if (choice.id === null) return { line: "Not saved yet", save: "save_as", canUndo: false }
  if (meta === null) return { line: "", save: null, canUndo: false }
  if (isChanged(choice, meta)) {
    return { line: "Changed, not saved", save: meta.item.canManage ? "save_changes" : "save_copy", canUndo: true }
  }
  return { line: madeLine(meta.item), save: null, canUndo: false }
}

export function shownColumns(
  choice: ListChoice | null,
  meta: ListMeta | null,
  features: { meter: boolean },
  fields: readonly FieldDef[]
): ColumnId[] {
  if (choice === null) return readColumns(null, features, fields).columns
  if (choice.columns !== null) return readColumns(choice.columns, features, fields).columns
  return meta ? meta.columns : readColumns(null, features, fields).columns
}

/**
 * The columns the table draws. With no list chosen, the Biggest givers suggestion puts Lifetime giving
 * first, since that is the figure it ranks by; a chosen list's columns are never touched.
 */
export function tableColumns(columns: readonly ColumnId[], chip: ChipKey, listChosen: boolean): ColumnId[] {
  if (listChosen || chip !== "biggest_givers" || columns.includes("lifetime")) return [...columns]
  return ["lifetime", ...columns]
}

/** The people rule now in force: the unsaved one, else the stored one. */
export function currentCriteria(choice: ListChoice, meta: ListMeta | null): Criteria | null {
  return choice.criteria ?? meta?.criteria ?? null
}

/** How many members are people on screen, and how many are not in the loaded index. */
export function listCount(members: ReadonlySet<string>, rows: readonly IndexRow[]): { count: number; unknown: number } {
  const known = new Set(rows.map((r) => r.id))
  let count = 0
  for (const id of members) if (known.has(id)) count += 1
  return { count, unknown: members.size - count }
}

/** What decides who is on the list: the saved list and any unsaved people rule. Columns do not. */
export function peopleKey(choice: ListChoice | null): string | null {
  if (choice === null) return null
  return `${choice.id ?? "new"}|${choice.criteria === null ? "" : JSON.stringify(choice.criteria)}`
}

const SORT_COLUMN: Partial<Record<SortKey, ColumnId>> = {
  last_gift_desc: "last_gift",
  last_gift_asc: "last_gift",
  meter_desc: "meter",
  lifetime_desc: "lifetime",
  lifetime_asc: "lifetime",
  given_desc: "given_this_year",
  given_asc: "given_this_year",
}

/** A sort needs its column on screen: a list without it is listed A to Z. */
export function sortFor(sort: SortKey, columns: readonly ColumnId[]): SortKey {
  const needs = SORT_COLUMN[sort]
  return needs !== undefined && !columns.includes(needs) ? "name_asc" : sort
}

/**
 * The choice with only the columns that still exist. A column remembered in the browser tab can
 * name a field that has since been deleted; it is never drawn, compared or sent to the server.
 * With the fields not known yet (`null`) the choice comes back as it is.
 */
export function liveChoice(choice: ListChoice | null, fields: readonly FieldDef[] | null): ListChoice | null {
  if (choice === null || choice.columns === null || fields === null) return choice
  const columns = choice.columns.filter((id) => columnOf(id, fields) !== null)
  return columns.length === choice.columns.length ? choice : { ...choice, columns }
}

/** How many characters of a field's label its column header shows before the ellipsis. */
export const HEADER_CHARS = 24

/** A field column's header: the label, cut with an ellipsis past 24 characters. */
export function headerLabel(label: string): string {
  const chars = Array.from(label)
  return chars.length > HEADER_CHARS ? `${chars.slice(0, HEADER_CHARS).join("").trimEnd()}…` : label
}
