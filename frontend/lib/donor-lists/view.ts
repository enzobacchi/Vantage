/** What the list bar and the table show for a chosen list. Pure: no React, no I/O. */

import { readColumns, sameColumns } from "@/lib/catalogue/columns"
import type { PartId } from "@/lib/catalogue/parts"
import type { ChipKey, IndexRow, ListChoice, SortKey } from "@/lib/donors-list/types"
import { sameCriteria } from "@/lib/reports-v2/criteria"
import type { Criteria, ReportListItem } from "@/lib/reports-v2/types"

import { madeLine } from "./words"

/** A saved list as the server read it. */
export type ListMeta = { item: ReportListItem; criteria: Criteria; columns: PartId[]; droppedColumns: number }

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

export function shownColumns(choice: ListChoice | null, meta: ListMeta | null, features: { meter: boolean }): PartId[] {
  if (choice === null) return readColumns(null, features).columns
  if (choice.columns !== null) return readColumns(choice.columns, features).columns
  return meta ? meta.columns : readColumns(null, features).columns
}

/**
 * The columns the table draws. With no list chosen, the Biggest givers suggestion puts Lifetime giving
 * first, since that is the figure it ranks by; a chosen list's columns are never touched.
 */
export function tableColumns(columns: readonly PartId[], chip: ChipKey, listChosen: boolean): PartId[] {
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

const SORT_COLUMN: Partial<Record<SortKey, PartId>> = {
  last_gift_desc: "last_gift",
  last_gift_asc: "last_gift",
  meter_desc: "meter",
  lifetime_desc: "lifetime",
  lifetime_asc: "lifetime",
  given_desc: "given_this_year",
  given_asc: "given_this_year",
}

/** A sort needs its column on screen: a list without it is listed A to Z. */
export function sortFor(sort: SortKey, columns: readonly PartId[]): SortKey {
  const needs = SORT_COLUMN[sort]
  return needs !== undefined && !columns.includes(needs) ? "name_asc" : sort
}
