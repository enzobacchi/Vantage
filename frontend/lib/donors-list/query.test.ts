import { describe, expect, it } from "vitest"

import { runQuery } from "./query"
import { toStandContext } from "./stand"
import { DEFAULT_LIST_STATE } from "./list-state"
import { NO_OWNER, type IndexRow, type ListState } from "./types"

function row(id: string, name: string, over: Partial<IndexRow> = {}): IndexRow {
  return {
    id,
    name,
    donorType: "individual",
    city: "Orlando",
    state: "FL",
    lastGiftDate: null,
    lastGiftAmount: null,
    lifetime: null,
    assignedTo: null,
    ...over,
  }
}

const ctx = toStandContext("2026-12-03", {
  firstGifts: {},
  monthlyStopped: [],
  meters: { a: { fill: 120, capacity: 150 }, b: { fill: 10, capacity: 150 } },
})

const rows = [
  row("a", "Anna Park", { lastGiftDate: "2025-05-01", assignedTo: "u1" }),
  row("b", "Anna Cole", { lastGiftDate: "2025-08-01", assignedTo: null }),
  row("c", "Ben Park", { lastGiftDate: "2026-02-01", assignedTo: "u1", city: "Tampa" }),
  row("d", "Cara Lin", { lastGiftDate: null, assignedTo: "u2" }),
]

const state = (over: Partial<ListState> = {}): ListState => ({ ...DEFAULT_LIST_STATE, ...over })
const ids = (r: IndexRow[]) => r.map((x) => x.id)

describe("runQuery", () => {
  it("everyone, newest gift first", () => {
    const r = runQuery(rows, state(), ctx, null)
    expect(ids(r.rows)).toEqual(["c", "b", "a", "d"])
    expect([r.total, r.from, r.to, r.page]).toEqual([4, 1, 4, 0])
    expect(r.matching).toHaveLength(4)
  })
  it("combines chip, text, tag and owner", () => {
    const r = runQuery(
      rows,
      state({ chip: "lapsed_this_year", q: "anna", tagId: "t1", owner: "u1" }),
      ctx,
      new Set(["a", "b", "c"])
    )
    expect(ids(r.rows)).toEqual(["a"])
    expect(r.total).toBe(1)
  })
  it("text narrows by town too", () => {
    expect(ids(runQuery(rows, state({ q: "park tampa" }), ctx, null).rows)).toEqual(["c"])
  })
  it("a tag with no members loaded matches nothing", () => {
    expect(runQuery(rows, state({ tagId: "t1" }), ctx, null).total).toBe(0)
  })
  it("owner none keeps the unassigned", () => {
    expect(ids(runQuery(rows, state({ owner: NO_OWNER }), ctx, null).rows)).toEqual(["b"])
  })
  it("ready_or_close uses the meter order by the caller's sort", () => {
    const r = runQuery(rows, state({ chip: "ready_or_close", sort: "meter_desc" }), ctx, null)
    expect(ids(r.rows)).toEqual(["a"])
  })
  it("pages: clamps past the end and reports from/to/total", () => {
    const many = Array.from({ length: 120 }, (_, i) => row(`x${String(i).padStart(3, "0")}`, `Name ${i}`))
    const last = runQuery(many, state({ sort: "name_asc", page: 99 }), ctx, null)
    expect([last.page, last.from, last.to, last.total, last.rows.length]).toEqual([2, 101, 120, 120, 20])
    expect(last.matching).toHaveLength(120)
  })
  it("nothing matching gives 0 to 0", () => {
    const r = runQuery(rows, state({ q: "zzz", page: 3 }), ctx, null)
    expect([r.total, r.from, r.to, r.page, r.rows]).toEqual([0, 0, 0, 0, []])
  })
})

describe("runQuery with a list", () => {
  const L = { id: "3f2b8c1e-5a4d-4e6f-8b7a-1c2d3e4f5a6b", criteria: null, columns: null }
  const members = new Set(["a", "b"])

  it("keeps only members and ignores the suggestion and the tag", () => {
    expect(runQuery(rows, state({ list: L, chip: "slipping", tagId: "t1" }), ctx, null, members).total).toBe(2)
  })
  it("shows no one while members are not loaded", () => {
    expect(runQuery(rows, state({ list: L }), ctx, null, null).total).toBe(0)
    expect(runQuery(rows, state({ list: L }), ctx, null).total).toBe(0)
  })
  it("still applies typed words and owner", () => {
    expect(ids(runQuery(rows, state({ list: L, q: "park" }), ctx, null, members).matching)).toEqual(["a"])
    expect(ids(runQuery(rows, state({ list: L, owner: NO_OWNER }), ctx, null, members).matching)).toEqual(["b"])
  })
  it("ignores the list members when no list is chosen", () => {
    expect(runQuery(rows, state(), ctx, null, new Set(["a"])).total).toBe(4)
  })
})
