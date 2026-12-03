/** What the donors list remembers for the browser tab. Pure: reading and writing storage is the caller's job. */

import type { ChipKey, ListState, SortKey } from "./types"

export const LIST_STATE_KEY = "vantage:v2:donors-list"

export const DEFAULT_LIST_STATE: ListState = {
  q: "",
  chip: "everyone",
  tagId: null,
  owner: null,
  sort: "last_gift_desc",
  page: 0,
}

const CHIPS: readonly ChipKey[] = ["everyone", "lapsed_this_year", "first_this_month", "ready_or_close", "slipping"]
const SORTS: readonly SortKey[] = ["last_gift_desc", "last_gift_asc", "name_asc", "name_desc", "meter_desc"]
const MAX_Q = 100
const MAX_ID = 64

function shortId(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_ID ? value : null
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
  }
}

export function serialiseListState(s: ListState): string {
  return JSON.stringify(s)
}
