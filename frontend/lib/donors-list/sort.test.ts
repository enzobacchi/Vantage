import { describe, expect, it } from "vitest"

import { pageOf, PAGE_SIZE, defaultSortFor, sortRows } from "./sort"
import { toStandContext } from "./stand"
import { UNNAMED_DONOR } from "@/lib/home/derive"
import type { IndexRow, MeterReading } from "./types"

function row(id: string, name: string, last: string | null = null): IndexRow {
  return {
    id,
    name,
    donorType: "individual",
    city: null,
    state: null,
    lastGiftDate: last,
    lastGiftAmount: null,
    lifetime: null,
    assignedTo: null,
  }
}

const gave = (id: string, name: string, lifetime: number | null): IndexRow => ({ ...row(id, name), lifetime })

function ctx(meters: Record<string, MeterReading> | null = null) {
  return toStandContext("2026-12-03", { firstGifts: {}, monthlyStopped: [], meters })
}

const ids = (rows: IndexRow[]) => rows.map((r) => r.id)

describe("defaultSortFor", () => {
  it("is fullest first for ready_or_close, newest gift otherwise", () => {
    expect(defaultSortFor("ready_or_close")).toBe("meter_desc")
    expect(defaultSortFor("everyone")).toBe("last_gift_desc")
    expect(defaultSortFor("slipping")).toBe("last_gift_desc")
  })
  it("is biggest lifetime giving first for biggest_givers", () => {
    expect(defaultSortFor("biggest_givers")).toBe("lifetime_desc")
  })
})

describe("sortRows", () => {
  const rows = [
    row("a", "Zed", "2026-01-01"),
    row("b", "Amy", null),
    row("c", "Bob", "2026-06-01"),
    row("d", "Cat", "2026-06-01"),
    row("e", UNNAMED_DONOR, "2026-11-01"),
  ]

  it("returns a new array and leaves the input alone", () => {
    const before = ids(rows)
    const out = sortRows(rows, "name_asc", ctx())
    expect(out).not.toBe(rows)
    expect(ids(rows)).toEqual(before)
  })
  it("last gift, newest first, no date last, ties by name", () => {
    expect(ids(sortRows(rows, "last_gift_desc", ctx()))).toEqual(["e", "c", "d", "a", "b"])
  })
  it("last gift, oldest first, no date still last", () => {
    expect(ids(sortRows(rows, "last_gift_asc", ctx()))).toEqual(["a", "c", "d", "e", "b"])
  })
  it("ties by name then id", () => {
    const tied = [row("2", "Same", "2026-01-01"), row("1", "Same", "2026-01-01"), row("0", "Aaa", "2026-01-01")]
    expect(ids(sortRows(tied, "last_gift_desc", ctx()))).toEqual(["0", "1", "2"])
  })
  it("name A to Z with unnamed last", () => {
    expect(ids(sortRows(rows, "name_asc", ctx()))).toEqual(["b", "c", "d", "a", "e"])
  })
  it("name Z to A with unnamed still last", () => {
    expect(ids(sortRows(rows, "name_desc", ctx()))).toEqual(["a", "d", "c", "b", "e"])
  })
  it("names ignore case and accents", () => {
    const r = [row("1", "émile"), row("2", "Adam"), row("3", "Zoe")]
    expect(ids(sortRows(r, "name_asc", ctx()))).toEqual(["2", "1", "3"])
  })
  it("name ties go by id", () => {
    const r = [row("2", "Same"), row("1", "Same")]
    expect(ids(sortRows(r, "name_asc", ctx()))).toEqual(["1", "2"])
    expect(ids(sortRows(r, "name_desc", ctx()))).toEqual(["1", "2"])
  })
  it("meter: fullest share first, then fill, then name; no meter last", () => {
    const r = [row("a", "A"), row("b", "B"), row("c", "C"), row("d", "D"), row("e", "E"), row("f", "F")]
    const m = ctx({
      a: { fill: 50, capacity: 100 },
      b: { fill: 100, capacity: 100 },
      c: { fill: 200, capacity: 200 },
      d: { fill: 10, capacity: 10 },
      f: { fill: 0, capacity: 0 },
    })
    // b, c, d are all 100%; larger fill first (c 200, b 100, d 10); then a; f has no share; e has no meter
    expect(ids(sortRows(r, "meter_desc", m))).toEqual(["c", "b", "d", "a", "f", "e"])
  })
  it("meter order with null meters puts everyone by name", () => {
    expect(ids(sortRows([row("b", "B"), row("a", "A")], "meter_desc", ctx(null)))).toEqual(["a", "b"])
  })
})

describe("pageOf", () => {
  const list = Array.from({ length: 120 }, (_, i) => i)
  it("uses 50 a page by default", () => {
    expect(PAGE_SIZE).toBe(50)
    const p = pageOf(list, 0)
    expect(p.rows).toHaveLength(50)
    expect([p.page, p.from, p.to]).toEqual([0, 1, 50])
  })
  it("gives a short last page", () => {
    const p = pageOf(list, 2)
    expect(p.rows).toHaveLength(20)
    expect([p.page, p.from, p.to]).toEqual([2, 101, 120])
  })
  it("clamps past the end and below zero", () => {
    expect(pageOf(list, 9).page).toBe(2)
    expect(pageOf(list, -3).page).toBe(0)
    expect(pageOf(list, 1.5).page).toBe(0)
    expect(pageOf(list, Number.NaN).page).toBe(0)
  })
  it("is 0 to 0 when empty", () => {
    expect(pageOf([], 4)).toEqual({ rows: [], page: 0, from: 0, to: 0 })
  })
  it("honours a custom size and exact multiples", () => {
    const p = pageOf([1, 2, 3, 4], 5, 2)
    expect([p.page, p.from, p.to, p.rows]).toEqual([1, 3, 4, [3, 4]])
  })
})

describe("sorting by money", () => {
  const people = [gave("a", "Zed", 500), gave("b", "Amy", null), gave("c", "Bob", 9000), gave("d", "Cat", 500), gave("e", "Dee", 0)]

  it("lifetime, biggest first: no amount on record last, ties by name", () => {
    expect(ids(sortRows(people, "lifetime_desc", ctx()))).toEqual(["c", "d", "a", "e", "b"])
  })
  it("lifetime, smallest first: no amount on record still last", () => {
    expect(ids(sortRows(people, "lifetime_asc", ctx()))).toEqual(["e", "d", "a", "c", "b"])
  })
  it("given this year uses the totals handed in, and nothing given counts as 0", () => {
    const given = { a: 50, c: 20, d: 50 }
    expect(ids(sortRows(people, "given_desc", ctx(), given))).toEqual(["d", "a", "c", "b", "e"])
    expect(ids(sortRows(people, "given_asc", ctx(), given))).toEqual(["b", "e", "c", "d", "a"])
  })
  it("given this year before the totals arrive is A to Z, so nothing jumps about at random", () => {
    expect(ids(sortRows(people, "given_desc", ctx(), null))).toEqual(["b", "c", "d", "e", "a"])
    expect(ids(sortRows(people, "given_desc", ctx()))).toEqual(["b", "c", "d", "e", "a"])
  })
  it("does not change the rows it was given", () => {
    const before = ids(people)
    sortRows(people, "lifetime_desc", ctx())
    expect(ids(people)).toEqual(before)
  })
})
