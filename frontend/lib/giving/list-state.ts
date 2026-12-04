/** What the Giving screen remembers for the browser tab. Pure: reading and writing storage is the caller's job. */

import { DEFAULT_QUERY, parseQuery } from "./query"
import type { GivingListState, GivingTab, TrendsYear } from "./types"

export const GIVING_STATE_KEY = "vantage:v2:giving"

export const DEFAULT_GIVING_STATE: GivingListState = {
  tab: "gifts",
  query: DEFAULT_QUERY,
  page: 0,
  year: "this",
}

const TABS: readonly GivingTab[] = ["gifts", "trends"]
const MIN_YEAR = 1900
const MAX_YEAR = 2200

function fresh(): GivingListState {
  return { ...DEFAULT_GIVING_STATE, query: parseQuery(null) }
}

function parseYear(value: unknown): TrendsYear {
  if (typeof value === "number" && Number.isInteger(value) && value >= MIN_YEAR && value <= MAX_YEAR) return value
  return "this"
}

export function parseGivingState(raw: string | null): GivingListState {
  if (raw === null) return fresh()
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return fresh()
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return fresh()
  const o = data as Record<string, unknown>
  return {
    tab: TABS.find((t) => t === o.tab) ?? DEFAULT_GIVING_STATE.tab,
    query: parseQuery(o.query),
    page: typeof o.page === "number" && Number.isInteger(o.page) && o.page >= 0 ? o.page : 0,
    year: parseYear(o.year),
  }
}

export function serialiseGivingState(s: GivingListState): string {
  return JSON.stringify(s)
}
