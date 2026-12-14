import { describe, expect, it } from "vitest"

import type { IndexRow, Standing } from "./types"
import { isReadyOrClose, STAND_LABEL, standOf, toStandContext } from "./stand"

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

function ctx(today: string, over: Partial<Standing> = {}) {
  return toStandContext(today, { firstGifts: {}, monthlyStopped: [], meters: null, ...over })
}

describe("STAND_LABEL", () => {
  it("has the five labels", () => {
    expect(STAND_LABEL).toEqual({
      new: "New",
      none: "No gifts yet",
      slipping: "Slipping away",
      quiet: "Gone quiet",
      giving: "Giving",
    })
  })
})

describe("toStandContext", () => {
  it("turns the array into a set", () => {
    const c = toStandContext(TODAY, { firstGifts: {}, monthlyStopped: ["a", "b"], meters: null })
    expect(c.monthlyStopped.has("a")).toBe(true)
    expect(c.monthlyStopped.has("z")).toBe(false)
    expect(c.today).toBe(TODAY)
  })
})

describe("standOf", () => {
  it("is new when the first gift is within six months", () => {
    const c = ctx(TODAY, { firstGifts: { d1: { date: "2026-06-04", amount: 10 } } })
    expect(standOf(row({ lastGiftDate: "2026-06-04" }), c)).toBe("new")
  })
  it("a first gift exactly six months ago is not new, one day later is", () => {
    const old = ctx(TODAY, { firstGifts: { d1: { date: "2026-06-03", amount: 10 } } })
    expect(standOf(row({ lastGiftDate: "2026-06-03" }), old)).toBe("giving")
    const fresh = ctx(TODAY, { firstGifts: { d1: { date: "2026-06-04", amount: 10 } } })
    expect(standOf(row({ lastGiftDate: "2026-06-04" }), fresh)).toBe("new")
  })
  it("a first gift dated in the future is not new", () => {
    const c = ctx(TODAY, { firstGifts: { d1: { date: "2026-12-04", amount: null } } })
    expect(standOf(row({ lastGiftDate: "2026-12-04" }), c)).toBe("giving")
  })
  it("new wins over a null lastGiftDate", () => {
    const c = ctx(TODAY, { firstGifts: { d1: { date: "2026-11-01", amount: null } } })
    expect(standOf(row({ lastGiftDate: null }), c)).toBe("new")
  })
  it("no last gift is none", () => {
    expect(standOf(row(), ctx(TODAY))).toBe("none")
  })
  it("last gift exactly 12 months ago is slipping, one day later is giving", () => {
    expect(standOf(row({ lastGiftDate: "2025-12-03" }), ctx(TODAY))).toBe("slipping")
    expect(standOf(row({ lastGiftDate: "2025-12-04" }), ctx(TODAY))).toBe("giving")
  })
  it("last gift exactly 24 months ago is quiet, one day later is slipping", () => {
    expect(standOf(row({ lastGiftDate: "2024-12-03" }), ctx(TODAY))).toBe("quiet")
    expect(standOf(row({ lastGiftDate: "2024-12-04" }), ctx(TODAY))).toBe("slipping")
  })
  it("handles the leap day", () => {
    const t = "2028-02-29"
    expect(standOf(row({ lastGiftDate: "2027-02-28" }), ctx(t))).toBe("slipping")
    expect(standOf(row({ lastGiftDate: "2027-03-01" }), ctx(t))).toBe("giving")
    expect(standOf(row({ lastGiftDate: "2026-02-28" }), ctx(t))).toBe("quiet")
    expect(standOf(row({ lastGiftDate: "2026-03-01" }), ctx(t))).toBe("slipping")
  })
  it("handles month ends", () => {
    const t = "2026-03-31"
    // six months back is 2025-09-30
    const at = ctx(t, { firstGifts: { d1: { date: "2025-09-30", amount: 1 } } })
    expect(standOf(row({ lastGiftDate: "2025-09-30" }), at)).toBe("giving")
    const after = ctx(t, { firstGifts: { d1: { date: "2025-10-01", amount: 1 } } })
    expect(standOf(row({ lastGiftDate: "2025-10-01" }), after)).toBe("new")
    // twelve months back is 2025-03-31
    expect(standOf(row({ lastGiftDate: "2025-03-31" }), ctx(t))).toBe("slipping")
    expect(standOf(row({ lastGiftDate: "2025-04-01" }), ctx(t))).toBe("giving")
  })
  it("a future-dated last gift is giving", () => {
    expect(standOf(row({ lastGiftDate: "2027-01-01" }), ctx(TODAY))).toBe("giving")
  })
  it("a monthly giver who stopped is slipping even with a recent last gift", () => {
    const c = ctx(TODAY, { monthlyStopped: ["d1"] })
    expect(standOf(row({ lastGiftDate: "2026-09-15" }), c)).toBe("slipping")
  })
  it("monthly stopped wins over quiet", () => {
    const c = ctx(TODAY, { monthlyStopped: ["d1"] })
    expect(standOf(row({ lastGiftDate: "2020-01-01" }), c)).toBe("slipping")
  })
})

describe("isReadyOrClose", () => {
  it("is two thirds or more of a real capacity", () => {
    expect(isReadyOrClose({ fill: 99, capacity: 150 })).toBe(false)
    expect(isReadyOrClose({ fill: 100, capacity: 150 })).toBe(true)
    expect(isReadyOrClose({ fill: 200, capacity: 150 })).toBe(true)
    expect(isReadyOrClose({ fill: 0, capacity: 0 })).toBe(false)
    expect(isReadyOrClose(null)).toBe(false)
    expect(isReadyOrClose(undefined)).toBe(false)
  })
})
