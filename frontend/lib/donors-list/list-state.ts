/** What the donors list remembers for the browser tab. Pure: reading and writing storage is the caller's job. */

import { checkColumnShapes } from "@/lib/catalogue/columns"
import { parseCriteria } from "@/lib/reports-v2/criteria"

import { isDonorId } from "./format"
import type { ChipKey, ListChoice, ListState, SortKey } from "./types"

export const LIST_STATE_KEY = "vantage:v2:donors-list"

export const DEFAULT_LIST_STATE: ListState = {
  q: "",
  chip: "everyone",
  tagId: null,
  owner: null,
  sort: "last_gift_desc",
  page: 0,
  list: null,
}

const CHIPS: readonly ChipKey[] = ["everyone", "biggest_givers", "lapsed_this_year", "first_this_month", "ready_or_close", "slipping"]
const SORTS: readonly SortKey[] = [
  "last_gift_desc",
  "last_gift_asc",
  "name_asc",
  "name_desc",
  "meter_desc",
  "lifetime_desc",
  "lifetime_asc",
  "given_desc",
  "given_asc",
]
const MAX_Q = 100
const MAX_ID = 64

function shortId(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_ID ? value : null
}

/** The remembered list, or null for anything that is not a whole, valid choice. */
function readList(value: unknown): ListChoice | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null
  const o = value as Record<string, unknown>
  let id: string | null = null
  if (o.id !== undefined && o.id !== null) {
    if (typeof o.id !== "string" || !isDonorId(o.id)) return null
    id = o.id
  }
  let criteria: ListChoice["criteria"] = null
  if (o.criteria !== undefined && o.criteria !== null) {
    criteria = parseCriteria(o.criteria)
    if (criteria === null) return null
  }
  let columns: ListChoice["columns"] = null
  if (o.columns !== undefined && o.columns !== null) {
    columns = checkColumnShapes(o.columns)
    if (columns === null) return null
  }
  // A list never saved is its people rule; `columns: null` is the usual columns (as "New list" makes it).
  if (id === null && criteria === null) return null
  return { id, criteria, columns }
}

export function parseListState(raw: string | null, allowedChips: readonly ChipKey[]): ListState {
  if (raw === null) return { ...DEFAULT_LIST_STATE }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { ...DEFAULT_LIST_STATE }
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return { ...DEFAULT_LIST_STATE }
  const o = data as Record<string, unknown>

  const chip = CHIPS.find((c) => c === o.chip && allowedChips.includes(c)) ?? DEFAULT_LIST_STATE.chip
  const sort = SORTS.find((s) => s === o.sort) ?? DEFAULT_LIST_STATE.sort
  const page = typeof o.page === "number" && Number.isInteger(o.page) && o.page >= 0 ? o.page : 0
  return {
    q: typeof o.q === "string" ? o.q.slice(0, MAX_Q) : "",
    chip,
    tagId: shortId(o.tagId),
    owner: shortId(o.owner),
    sort,
    page,
    list: readList(o.list),
  }
}

export function serialiseListState(s: ListState): string {
  return JSON.stringify(s)
}
