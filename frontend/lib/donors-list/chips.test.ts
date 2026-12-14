import { describe, expect, it } from "vitest"

import { CHIP_LABEL, chipMatches, visibleChips } from "./chips"
import { standOf, toStandContext } from "./stand"
import type { IndexRow, MeterReading, Standing } from "./types"

const TODAY = "2026-12-03"

function row(over: Partial<IndexRow> = {}): IndexRow {
  return {
    id: "d1",
    name: "Dana Reyes",
    donorType: "individual",
    city: null,
    state: null,
    lastGiftDate: null,
    lastGiftAmount: null,
    lifetime: null,
    assignedTo: null,
    ...over,
  }
}

function ctx(over: Partial<Standing> = {}, today = TODAY) {
  return toStandContext(today, { firstGifts: {}, monthlyStopped: [], meters: null, ...over })
}

describe("labels and visibility", () => {
  it("has the six labels", () => {
    expect(CHIP_LABEL).toEqual({
      everyone: "Everyone",
      biggest_givers: "Biggest givers",
      lapsed_this_year: "Gave last year, not yet this year",
      first_this_month: "First gift this month",
      ready_or_close: "Ready or close to an ask",
      slipping: "Slipping away",
    })
  })
  it("lists all six with the meter on, Biggest givers right after Everyone", () => {
    expect(visibleChips({ meter: true })).toEqual([
      "everyone",
      "biggest_givers",
      "lapsed_this_year",
      "first_this_month",
      "ready_or_close",
      "slipping",
    ])
  })
  it("leaves out ready_or_close with the meter off", () => {
    expect(visibleChips({ meter: false })).toEqual([
      "everyone",
      "biggest_givers",
      "lapsed_this_year",
      "first_this_month",
      "slipping",
    ])
  })
})

describe("chipMatches", () => {
  it("everyone matches everyone", () => {
    expect(chipMatches("everyone", row(), ctx())).toBe(true)
  })

  it("biggest_givers keeps only people who have given", () => {
    expect(chipMatches("biggest_givers", row({ lifetime: 25 }), ctx())).toBe(true)
    expect(chipMatches("biggest_givers", row({ lifetime: 0 }), ctx())).toBe(false)
    expect(chipMatches("biggest_givers", row({ lifetime: null }), ctx())).toBe(false)
  })

  it("lapsed_this_year covers the whole previous calendar year", () => {
    const m = (d: string | null) => chipMatches("lapsed_this_year", row({ lastGiftDate: d }), ctx())
    expect(m("2025-01-01")).toBe(true)
    expect(m("2025-12-31")).toBe(true)
    expect(m("2024-12-31")).toBe(false)
    expect(m("2026-01-01")).toBe(false)
    expect(m(null)).toBe(false)
  })

  it("first_this_month starts on the 1st and ends today", () => {
    const m = (date: string) =>
      chipMatches("first_this_month", row(), ctx({ firstGifts: { d1: { date, amount: 5 } } }))
    expect(m("2026-12-01")).toBe(true)
    expect(m("2026-12-03")).toBe(true)
    expect(m("2026-11-30")).toBe(false)
    expect(m("2026-12-04")).toBe(false)
    expect(chipMatches("first_this_month", row(), ctx())).toBe(false)
  })

  it("ready_or_close needs two thirds of a real capacity", () => {
    const m = (r: MeterReading | undefined) =>
      chipMatches("ready_or_close", row(), ctx({ meters: r ? { d1: r } : {} }))
    expect(m({ fill: 99, capacity: 150 })).toBe(false)
    expect(m({ fill: 100, capacity: 150 })).toBe(true)
    expect(m({ fill: 0, capacity: 0 })).toBe(false)
    expect(m(undefined)).toBe(false)
  })

  it("ready_or_close matches nobody when meters are null", () => {
    expect(chipMatches("ready_or_close", row(), ctx({ meters: null }))).toBe(false)
  })

  it("slipping matches exactly the rows whose stand is slipping", () => {
    const dates: Array<string | null> = [null]
    for (let m = 0; m <= 40; m++) {
      for (const day of ["01", "15", "28"]) {
        const d = new Date(Date.UTC(2026, 11 - m, Number(day))).toISOString().slice(0, 10)
        dates.push(d)
      }
    }
    dates.push("2027-05-05", "2025-12-03", "2025-12-04", "2024-12-03", "2024-12-04")
    const rows = dates.map((d, i) => row({ id: `r${i}`, lastGiftDate: d }))
    const c = ctx({
      monthlyStopped: ["r3", "r10", "r40"],
      firstGifts: { r5: { date: "2026-10-10", amount: 1 }, r6: { date: "2026-12-02", amount: 1 } },
    })
    let slipping = 0
    for (const r of rows) {
      const isSlipping = standOf(r, c) === "slipping"
      if (isSlipping) slipping += 1
      expect(chipMatches("slipping", r, c)).toBe(isSlipping)
    }
    expect(slipping).toBeGreaterThan(5)
    expect(slipping).toBeLessThan(rows.length)
  })
})
