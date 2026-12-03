import { describe, expect, it } from "vitest"

import { DEFAULT_LIST_STATE, LIST_STATE_KEY, parseListState, serialiseListState } from "./list-state"
import type { ChipKey, ListState } from "./types"

const ALL: ChipKey[] = ["everyone", "lapsed_this_year", "first_this_month", "ready_or_close", "slipping"]

describe("defaults", () => {
  it("are what the page opens on", () => {
    expect(LIST_STATE_KEY).toBe("vantage:v2:donors-list")
    expect(DEFAULT_LIST_STATE).toEqual({
      q: "",
      chip: "everyone",
      tagId: null,
      owner: null,
      sort: "last_gift_desc",
      page: 0,
    })
  })
})

describe("parseListState", () => {
  it("round trips", () => {
    const s: ListState = { q: "dana", chip: "slipping", tagId: "t1", owner: "none", sort: "name_desc", page: 3 }
    expect(parseListState(serialiseListState(s), ALL)).toEqual(s)
  })
  it("gives the default for missing, bad or non-object JSON", () => {
    expect(parseListState(null, ALL)).toEqual(DEFAULT_LIST_STATE)
    expect(parseListState("{nope", ALL)).toEqual(DEFAULT_LIST_STATE)
    expect(parseListState("5", ALL)).toEqual(DEFAULT_LIST_STATE)
    expect(parseListState("null", ALL)).toEqual(DEFAULT_LIST_STATE)
    expect(parseListState("[]", ALL)).toEqual(DEFAULT_LIST_STATE)
  })
  it("falls back to everyone for an unknown or disallowed chip", () => {
    expect(parseListState('{"chip":"bogus"}', ALL).chip).toBe("everyone")
    expect(parseListState('{"chip":"ready_or_close"}', ["everyone", "slipping"]).chip).toBe("everyone")
    expect(parseListState('{"chip":"slipping"}', ["everyone", "slipping"]).chip).toBe("slipping")
  })
  it("falls back for an unknown sort", () => {
    expect(parseListState('{"sort":"zzz"}', ALL).sort).toBe("last_gift_desc")
    expect(parseListState('{"sort":"meter_desc"}', ALL).sort).toBe("meter_desc")
  })
  it("clips q to 100 characters and ignores a non-string q", () => {
    expect(parseListState(JSON.stringify({ q: "x".repeat(300) }), ALL).q).toHaveLength(100)
    expect(parseListState('{"q":5}', ALL).q).toBe("")
  })
  it("keeps only non-negative whole pages", () => {
    expect(parseListState('{"page":-2}', ALL).page).toBe(0)
    expect(parseListState('{"page":1.5}', ALL).page).toBe(0)
    expect(parseListState('{"page":"3"}', ALL).page).toBe(0)
    expect(parseListState('{"page":4}', ALL).page).toBe(4)
  })
  it("keeps tagId and owner only as short strings", () => {
    expect(parseListState('{"tagId":7,"owner":false}', ALL)).toMatchObject({ tagId: null, owner: null })
    expect(parseListState(JSON.stringify({ tagId: "x".repeat(65), owner: "y".repeat(65) }), ALL)).toMatchObject({
      tagId: null,
      owner: null,
    })
    expect(parseListState(JSON.stringify({ tagId: "x".repeat(64) }), ALL).tagId).toBe("x".repeat(64))
    expect(parseListState('{"tagId":"","owner":""}', ALL)).toMatchObject({ tagId: null, owner: null })
  })
})
