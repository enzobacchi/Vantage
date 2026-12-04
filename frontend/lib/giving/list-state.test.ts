import { describe, expect, it } from "vitest"

import {
  DEFAULT_GIVING_STATE,
  GIVING_STATE_KEY,
  parseGivingState,
  serialiseGivingState,
} from "./list-state"
import { DEFAULT_QUERY } from "./query"
import type { GivingListState } from "./types"

describe("giving list state", () => {
  it("has a key and a default", () => {
    expect(GIVING_STATE_KEY).toBe("vantage:v2:giving")
    expect(DEFAULT_GIVING_STATE).toEqual({ tab: "gifts", query: DEFAULT_QUERY, page: 0, year: "this" })
  })

  it("round trips a full state", () => {
    const s: GivingListState = {
      tab: "trends",
      query: { ...DEFAULT_QUERY, q: "sam", thanked: "no", sort: "amount_desc", dates: { kind: "this_year" } },
      page: 3,
      year: 2024,
    }
    expect(parseGivingState(serialiseGivingState(s))).toEqual(s)
  })

  it("falls back to the default for nothing, rubbish or the wrong shape", () => {
    expect(parseGivingState(null)).toEqual(DEFAULT_GIVING_STATE)
    expect(parseGivingState("not json")).toEqual(DEFAULT_GIVING_STATE)
    expect(parseGivingState("[]")).toEqual(DEFAULT_GIVING_STATE)
    expect(parseGivingState("5")).toEqual(DEFAULT_GIVING_STATE)
    expect(parseGivingState("null")).toEqual(DEFAULT_GIVING_STATE)
  })

  it("does not hand back the shared default object", () => {
    expect(parseGivingState(null)).not.toBe(DEFAULT_GIVING_STATE)
    expect(parseGivingState(null).query).not.toBe(DEFAULT_QUERY)
  })

  it("whitelists the tab", () => {
    expect(parseGivingState(JSON.stringify({ tab: "arrived" })).tab).toBe("gifts")
    expect(parseGivingState(JSON.stringify({ tab: "trends" })).tab).toBe("trends")
  })

  it("passes the query through its parser", () => {
    const s = parseGivingState(JSON.stringify({ query: { q: "x", fund: "not-a-uuid", sort: "bad" } }))
    expect(s.query).toEqual({ ...DEFAULT_QUERY, q: "x" })
  })

  it("accepts a year that is 'this' or an integer from 1900 to 2200", () => {
    const year = (y: unknown) => parseGivingState(JSON.stringify({ year: y })).year
    expect(year("this")).toBe("this")
    expect(year(2025)).toBe(2025)
    expect(year(1900)).toBe(1900)
    expect(year(2200)).toBe(2200)
    expect(year(1899)).toBe("this")
    expect(year(2201)).toBe("this")
    expect(year(2025.5)).toBe("this")
    expect(year("2025")).toBe("this")
    expect(year(null)).toBe("this")
  })

  it("accepts a page that is a non-negative integer", () => {
    const page = (p: unknown) => parseGivingState(JSON.stringify({ page: p })).page
    expect(page(0)).toBe(0)
    expect(page(7)).toBe(7)
    expect(page(-1)).toBe(0)
    expect(page(1.5)).toBe(0)
    expect(page("3")).toBe(0)
  })
})
