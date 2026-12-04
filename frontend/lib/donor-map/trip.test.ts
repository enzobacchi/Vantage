import { describe, expect, it } from "vitest"

import { lastYearStart, pickStops, qualifies, yearTotalsCents } from "./trip"
import type { AtLeast, TripCandidate } from "./types"

const TODAY = "2026-12-03"

function cand(id: string, over: Partial<TripCandidate> = {}): TripCandidate {
  return {
    id,
    name: id,
    lat: 0,
    lng: 0,
    lastGiftDate: "2026-05-01",
    ready: false,
    thisYearCents: 100000,
    lastYearCents: 0,
    miles: 5,
    ...over,
  }
}

describe("lastYearStart", () => {
  it("is the first day of the year before", () => {
    expect(lastYearStart("2026-12-03")).toBe("2025-01-01")
    expect(lastYearStart("2026-01-01")).toBe("2025-01-01")
  })
})

describe("yearTotalsCents", () => {
  it("sums each donor for this year and last year in integer cents", () => {
    const totals = yearTotalsCents(
      [
        { donorId: "a", date: "2026-01-02", amount: 0.1 },
        { donorId: "a", date: "2026-06-02", amount: 0.2 },
        { donorId: "a", date: "2025-03-02", amount: 19.99 },
        { donorId: "b", date: "2025-12-31", amount: 500 },
      ],
      TODAY
    )
    expect(totals.get("a")).toEqual({ thisYearCents: 30, lastYearCents: 1999 })
    expect(totals.get("b")).toEqual({ thisYearCents: 0, lastYearCents: 50000 })
  })
  it("ignores other years, null donors and bad amounts", () => {
    const totals = yearTotalsCents(
      [
        { donorId: "a", date: "2024-12-31", amount: 100 },
        { donorId: "a", date: "2027-01-01", amount: 100 },
        { donorId: null, date: "2026-02-02", amount: 100 },
        { donorId: "a", date: "2026-02-02", amount: Number.NaN },
        { donorId: "a", date: "2026-02-02", amount: Infinity },
      ],
      TODAY
    )
    expect(totals.size).toBe(0)
  })
  it("counts a date after today inside this calendar year", () => {
    const totals = yearTotalsCents([{ donorId: "a", date: "2026-12-20", amount: 10 }], TODAY)
    expect(totals.get("a")).toEqual({ thisYearCents: 1000, lastYearCents: 0 })
  })
})

describe("qualifies", () => {
  const none = { thisYearCents: 0, lastYearCents: 0 }
  it("keeps anyone, even with nothing given", () => {
    expect(qualifies("anyone", none)).toBe(true)
  })
  it("recent needs either year above zero", () => {
    expect(qualifies("recent", none)).toBe(false)
    expect(qualifies("recent", { thisYearCents: 1, lastYearCents: 0 })).toBe(true)
    expect(qualifies("recent", { thisYearCents: 0, lastYearCents: 1 })).toBe(true)
  })
  for (const n of [500, 1000, 5000] as const) {
    const cents = n * 100
    it(`${n} at, one cent under and one cent over, in each year`, () => {
      expect(qualifies(n, { thisYearCents: cents, lastYearCents: 0 })).toBe(true)
      expect(qualifies(n, { thisYearCents: cents - 1, lastYearCents: 0 })).toBe(false)
      expect(qualifies(n, { thisYearCents: cents + 1, lastYearCents: 0 })).toBe(true)
      expect(qualifies(n, { thisYearCents: 0, lastYearCents: cents })).toBe(true)
      expect(qualifies(n, { thisYearCents: 0, lastYearCents: cents - 1 })).toBe(false)
      expect(qualifies(n, { thisYearCents: 0, lastYearCents: cents + 1 })).toBe(true)
    })
    it(`${n}: the two years are not added together`, () => {
      expect(qualifies(n, { thisYearCents: cents - 1, lastYearCents: cents - 1 })).toBe(false)
      expect(qualifies(n, { thisYearCents: Math.floor(cents / 2), lastYearCents: Math.ceil(cents / 2) })).toBe(false)
    })
  }
})

describe("pickStops", () => {
  it("keeps everyone qualifying when there are few", () => {
    const r = pickStops([cand("a"), cand("b", { thisYearCents: 10 })], 1000, { meterOn: true })
    expect(r.chosen.map((c) => c.id)).toEqual(["a"])
    expect(r.matched).toBe(1)
    expect(r.leftOff).toEqual([{ id: "b", reason: "under" }])
  })

  it("gives a reason for each kind of left-off person", () => {
    const candidates = [
      cand("full1", { thisYearCents: 900000 }),
      cand("full2", { thisYearCents: 800000 }),
      cand("under", { thisYearCents: 100 }),
    ]
    const amount = pickStops(candidates, 5000, { meterOn: false, max: 1 })
    expect(amount.chosen.map((c) => c.id)).toEqual(["full1"])
    expect(amount.matched).toBe(2)
    expect(amount.leftOff).toEqual(
      expect.arrayContaining([
        { id: "full2", reason: "full" },
        { id: "under", reason: "under" },
      ])
    )
    expect(amount.leftOff).toHaveLength(2)

    const recent = pickStops([cand("a"), cand("none", { thisYearCents: 0, lastYearCents: 0 })], "recent", {
      meterOn: false,
    })
    expect(recent.leftOff).toEqual([{ id: "none", reason: "no_recent_gift" }])
    expect(pickStops([cand("z", { thisYearCents: 0 })], "anyone", { meterOn: false }).chosen).toHaveLength(1)
  })

  it("defaults to ten stops and reports how many matched", () => {
    const many = Array.from({ length: 23 }, (_, i) => cand(`p${String(i).padStart(2, "0")}`))
    const r = pickStops(many, "anyone", { meterOn: false })
    expect(r.chosen).toHaveLength(10)
    expect(r.matched).toBe(23)
    expect(r.leftOff).toHaveLength(13)
    expect(r.leftOff.every((l) => l.reason === "full")).toBe(true)
  })

  it("ranks ready, then the larger year total, then latest gift (null last), then nearer, then id", () => {
    const list = [
      cand("e", { miles: 2 }),
      cand("d", { miles: 1 }),
      cand("c", { lastGiftDate: null }),
      cand("b", { lastGiftDate: "2026-09-01" }),
      cand("a", { lastYearCents: 200000, thisYearCents: 0 }),
      cand("r", { ready: true, thisYearCents: 100000 }),
      cand("f", { miles: 1 }),
    ]
    const r = pickStops(list, "anyone", { meterOn: true, max: 20 })
    // r ready; a larger total (2000 vs 1000); b latest gift; d and f tie on all but... d,f,e share date 2026-05-01
    // miles: d 1, f 1, e 2 -> d, f (id), e; c has no gift date, last.
    expect(r.chosen.map((c) => c.id)).toEqual(["r", "a", "b", "d", "f", "e", "c"])
  })

  it("breaks ties at every level when more than ten qualify", () => {
    const list: TripCandidate[] = []
    for (let i = 0; i < 6; i++) list.push(cand(`ready${i}`, { ready: true, miles: 3, thisYearCents: 100000 }))
    for (let i = 0; i < 6; i++) list.push(cand(`plain${i}`, { miles: 3, thisYearCents: 100000 }))
    const r = pickStops([...list].reverse(), "anyone", { meterOn: true })
    expect(r.chosen.map((c) => c.id)).toEqual([
      "ready0", "ready1", "ready2", "ready3", "ready4", "ready5", "plain0", "plain1", "plain2", "plain3",
    ])
    expect(r.matched).toBe(12)
    expect(r.leftOff.map((l) => l.id).sort()).toEqual(["plain4", "plain5"])
  })

  it("ignores ready when the meter is off", () => {
    const list = [cand("a", { thisYearCents: 200000 }), cand("b", { ready: true, thisYearCents: 100000 })]
    expect(pickStops(list, "anyone", { meterOn: false }).chosen.map((c) => c.id)).toEqual(["a", "b"])
    expect(pickStops(list, "anyone", { meterOn: true }).chosen.map((c) => c.id)).toEqual(["b", "a"])
  })

  it("uses the larger of the two years, not their sum", () => {
    const list = [
      cand("split", { thisYearCents: 150000, lastYearCents: 150000 }),
      cand("one", { thisYearCents: 200000, lastYearCents: 0 }),
    ]
    expect(pickStops(list, "anyone", { meterOn: false }).chosen.map((c) => c.id)).toEqual(["one", "split"])
  })

  it("does not change its input", () => {
    const list = [cand("b"), cand("a")]
    const copy = JSON.parse(JSON.stringify(list)) as TripCandidate[]
    pickStops(list, "anyone" satisfies AtLeast, { meterOn: true })
    expect(list).toEqual(copy)
  })

  it("handles no candidates", () => {
    expect(pickStops([], 1000, { meterOn: true })).toEqual({ chosen: [], matched: 0, leftOff: [] })
  })
})
