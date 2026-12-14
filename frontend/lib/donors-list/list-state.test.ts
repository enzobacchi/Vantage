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
      list: null,
    })
  })
})

describe("parseListState", () => {
  it("round trips", () => {
    const s: ListState = { q: "dana", chip: "slipping", tagId: "t1", owner: "none", sort: "name_desc", page: 3, list: null }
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
  it("remembers a sort by money", () => {
    for (const sort of ["lifetime_desc", "lifetime_asc", "given_desc", "given_asc"]) {
      expect(parseListState(JSON.stringify({ sort }), ALL).sort).toBe(sort)
    }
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

describe("parseListState: list", () => {
  const UUID = "3f2b8c1e-5a4d-4e6f-8b7a-1c2d3e4f5a6b"
  const read = (list: unknown) => parseListState(JSON.stringify({ list }), ALL).list

  it("reads a saved list as stored", () => {
    expect(read({ id: UUID, criteria: null, columns: null })).toEqual({ id: UUID, criteria: null, columns: null })
    expect(read({ id: UUID })).toEqual({ id: UUID, criteria: null, columns: null })
  })
  it("drops a bad id", () => {
    expect(read({ id: "not-an-id" })).toBeNull()
    expect(read({ id: 5 })).toBeNull()
  })
  it("drops criteria that do not parse", () => {
    expect(read({ id: null, criteria: { conditions: [{ kind: "nope" }] }, columns: [] })).toBeNull()
    expect(read({ id: UUID, criteria: { conditions: [{ kind: "nope" }] }, columns: null })).toBeNull()
  })
  it("keeps parsed criteria and checked columns", () => {
    expect(read({ id: null, criteria: { conditions: [] }, columns: ["email"] })).toEqual({
      id: null,
      criteria: { conditions: [] },
      columns: ["email"],
    })
    expect(read({ id: UUID, criteria: { conditions: [] }, columns: null })).toEqual({
      id: UUID,
      criteria: { conditions: [] },
      columns: null,
    })
  })
  it("drops columns that fail the check", () => {
    expect(read({ id: UUID, criteria: null, columns: ["nope"] })).toBeNull()
    expect(read({ id: UUID, criteria: null, columns: "email" })).toBeNull()
  })
  it("a new list needs its people rule; its columns may be the usual ones", () => {
    expect(read({ id: null, criteria: null, columns: [] })).toBeNull()
    expect(read({})).toBeNull()
    // What "New list" makes before any column is changed: it must survive Open profile and Back.
    expect(read({ id: null, criteria: { conditions: [] }, columns: null })).toEqual({
      id: null,
      criteria: { conditions: [] },
      columns: null,
    })
    expect(read({ id: null, criteria: { conditions: [] } })).toEqual({ id: null, criteria: { conditions: [] }, columns: null })
    expect(read({ id: null, criteria: { conditions: [] }, columns: ["email"] })).toEqual({
      id: null,
      criteria: { conditions: [] },
      columns: ["email"],
    })
  })
  it("drops a list that is not an object", () => {
    expect(read(null)).toBeNull()
    expect(read([])).toBeNull()
    expect(read("x")).toBeNull()
  })
  it("still reads old stored state", () => {
    expect(parseListState(JSON.stringify({ q: "ann" }), ALL).list).toBeNull()
  })
  it("round trips a list", () => {
    const s: ListState = { ...DEFAULT_LIST_STATE, list: { id: UUID, criteria: null, columns: ["email"] } }
    expect(parseListState(serialiseListState(s), ALL)).toEqual(s)
  })
})
