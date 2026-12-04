import { describe, expect, it } from "vitest"

import { computePace } from "./pace"
import { scoutLine } from "./scout"
import type { Campaign, DayTotal } from "./types"

function camp(over: Partial<Campaign> = {}): Campaign {
  return {
    id: "c1",
    name: "Year-end 2026",
    goal: null,
    startsOn: null,
    endsOn: null,
    raised: 0,
    gifts: 0,
    people: 0,
    largest: null,
    firstGiftOn: null,
    lastGiftOn: null,
    ...over,
  }
}

function day(d: string, amount: number, gifts = 1): DayTotal {
  return { day: d, amount, gifts }
}

/** A campaign with a pace built from its days, the way the screen does it. */
function withPace(over: Partial<Campaign>, days: DayTotal[], today: string) {
  const c = camp({
    goal: 100000,
    startsOn: "2026-11-01",
    endsOn: "2026-12-31",
    raised: days.reduce((s, d) => s + d.amount, 0),
    gifts: days.reduce((s, d) => s + d.gifts, 0),
    ...over,
  })
  const pace = computePace({ goal: c.goal!, startsOn: c.startsOn!, endsOn: c.endsOn!, days, today })
  return { c, pace }
}

const TODAY = "2026-11-30"

describe("not started", () => {
  it("says when it starts", () => {
    expect(scoutLine(camp({ startsOn: "2026-12-01" }), null, TODAY)).toBe("Starts on December 1.")
    expect(scoutLine(camp({ startsOn: "2027-03-01", goal: 5 }), null, TODAY)).toBe("Starts on March 1, 2027.")
  })
})

describe("finished", () => {
  const base = { startsOn: "2026-11-01", endsOn: "2026-12-31" }
  const after = "2027-01-10"
  it("over, exactly, short", () => {
    expect(scoutLine(camp({ ...base, goal: 100000, raised: 104000 }), null, after)).toBe(
      "Finished on December 31, 2026. $104,000 raised, $4,000 over the goal."
    )
    expect(scoutLine(camp({ ...base, goal: 100000, raised: 100000 }), null, after)).toBe(
      "Finished on December 31, 2026. $100,000 raised, the goal exactly."
    )
    expect(scoutLine(camp({ ...base, goal: 100000, raised: 92000 }), null, after)).toBe(
      "Finished on December 31, 2026. $92,000 raised, $8,000 short of the goal."
    )
  })
  it("no goal", () => {
    expect(scoutLine(camp({ ...base, raised: 42300, gifts: 61 }), null, after)).toBe("Finished on December 31, 2026. $42,300 raised from 61 gifts.")
    expect(scoutLine(camp({ ...base, raised: 50, gifts: 1 }), null, after)).toBe("Finished on December 31, 2026. $50 raised from 1 gift.")
  })
  it("in the same year the year is left off", () => {
    expect(scoutLine(camp({ endsOn: "2026-10-31", goal: 100, raised: 90 }), null, TODAY)).toBe(
      "Finished on October 31. $90 raised, $10 short of the goal."
    )
  })
  it("ignores a pace", () => {
    const { c, pace } = withPace({}, [day("2026-11-10", 104000, 9)], after)
    expect(scoutLine(c, pace, after)).toBe("Finished on December 31, 2026. $104,000 raised, $4,000 over the goal.")
  })
})

describe("goal met by today", () => {
  it("days to spare", () => {
    const { c, pace } = withPace({}, [day("2026-12-14", 100000, 9)], "2026-12-20")
    expect(scoutLine(c, pace, "2026-12-20")).toBe("The goal was met on December 14, with 17 days to spare.")
  })
  it("one day to spare", () => {
    const { c, pace } = withPace({}, [day("2026-12-30", 100000, 9)], "2026-12-31")
    expect(scoutLine(c, pace, "2026-12-31")).toBe("The goal was met on December 30, with 1 day to spare.")
  })
  it("the last day", () => {
    const { c, pace } = withPace({}, [day("2026-12-31", 100000, 9)], "2026-12-31")
    expect(scoutLine(c, pace, "2026-12-31")).toBe("The goal was met on December 31, the last day.")
  })
  it("works in a short window", () => {
    const c = camp({ goal: 1000, startsOn: "2026-11-25", endsOn: "2026-12-04", raised: 1200, gifts: 2 })
    const pace = computePace({ goal: 1000, startsOn: "2026-11-25", endsOn: "2026-12-04", days: [day("2026-11-28", 1200, 2)], today: TODAY })
    expect(scoutLine(c, pace, TODAY)).toBe("The goal was met on November 28, with 6 days to spare.")
  })
  it("is not said when a refund pulled it back under", () => {
    const { c, pace } = withPace({}, [day("2026-11-05", 100000, 9), day("2026-11-12", -500, 1)], TODAY)
    expect(scoutLine(c, pace, TODAY)).toMatch(/^You are .* ahead of a steady pace\./)
  })
})

describe("pace", () => {
  it("nothing arrived", () => {
    const c = camp({ goal: 100000, startsOn: "2026-11-01", endsOn: "2026-12-31" })
    const pace = computePace({ goal: 100000, startsOn: "2026-11-01", endsOn: "2026-12-31", days: [], today: "2026-11-03" })
    expect(scoutLine(c, pace, "2026-11-03")).toBe("Nothing has arrived yet. A steady pace would be about $4,900 by today.")
  })
  it("ahead, with a forecast by date (the spec's example)", () => {
    const { c, pace } = withPace({}, [day("2026-11-10", 30000, 10), day("2026-11-20", 38400, 12)], TODAY)
    expect(scoutLine(c, pace, TODAY)).toBe(
      "You are $19,220 ahead of a steady pace. If giving holds at this rate, the goal is met around December 14."
    )
  })
  it("behind, with a forecast by amount", () => {
    const { c, pace } = withPace({}, [day("2026-11-10", 20000, 10), day("2026-11-20", 20000, 12)], TODAY)
    expect(scoutLine(c, pace, TODAY)).toBe(
      "You are $9,180 behind a steady pace. If giving holds at this rate, you would reach about $81,300 by December 31."
    )
  })
  it("behind with no forecast when too few days have passed", () => {
    const { c, pace } = withPace({}, [day("2026-11-03", 100, 3)], "2026-11-05")
    expect(scoutLine(c, pace, "2026-11-05")).toBe("You are $8,097 behind a steady pace.")
  })
  it("right on a steady pace", () => {
    const c = camp({ goal: 1000, startsOn: "2026-11-01", endsOn: "2026-11-20", raised: 500, gifts: 2 })
    const pace = computePace({ goal: 1000, startsOn: "2026-11-01", endsOn: "2026-11-20", days: [day("2026-11-05", 500, 2)], today: "2026-11-10" })
    expect(scoutLine(c, pace, "2026-11-10")).toBe("You are right on a steady pace.")
  })
  it("leaves a gift dated tomorrow out of the pace", () => {
    const { c, pace } = withPace({}, [day("2026-12-01", 9000, 3)], TODAY)
    expect(scoutLine(c, pace, TODAY)).toBe("Nothing has arrived yet. A steady pace would be about $49,200 by today.")
  })
})

describe("running, no pace", () => {
  it("goal met", () => {
    expect(scoutLine(camp({ goal: 250000, raised: 252000, gifts: 5, endsOn: "2027-06-30" }), null, TODAY)).toBe(
      "The goal is met. $252,000 raised, $2,000 over."
    )
    expect(scoutLine(camp({ goal: 250000, raised: 250000, gifts: 5 }), null, TODAY)).toBe("The goal is met. $250,000 raised.")
  })
  it("goal not met: days left, no end, last day", () => {
    const base = { goal: 250000, raised: 182000, gifts: 40 }
    expect(scoutLine(camp({ ...base, endsOn: "2027-06-26" }), null, TODAY)).toBe("$182,000 raised and $68,000 to go, with 208 days left.")
    expect(scoutLine(camp({ ...base, startsOn: "2026-01-01" }), null, TODAY)).toBe("$182,000 raised and $68,000 to go.")
    expect(scoutLine(camp({ goal: 10000, raised: 2400, gifts: 4, endsOn: TODAY }), null, TODAY)).toBe(
      "$2,400 raised and $7,600 to go. Today is the last day."
    )
    expect(scoutLine(camp({ ...base, endsOn: "2026-12-01" }), null, TODAY)).toBe("$182,000 raised and $68,000 to go, with 1 day left.")
  })
  it("a short window with a goal uses the plain form even with a pace", () => {
    const c = camp({ goal: 1000, startsOn: "2026-11-25", endsOn: "2026-12-04", raised: 300, gifts: 2 })
    const pace = computePace({ goal: 1000, startsOn: "2026-11-25", endsOn: "2026-12-04", days: [day("2026-11-26", 300, 2)], today: TODAY })
    expect(scoutLine(c, pace, TODAY)).toBe("$300 raised and $700 to go, with 4 days left.")
  })
  it("a goal and one date", () => {
    expect(scoutLine(camp({ goal: 1000, startsOn: "2026-11-01", raised: 300, gifts: 2 }), null, TODAY)).toBe("$300 raised and $700 to go.")
  })
  it("no goal", () => {
    expect(scoutLine(camp({ endsOn: "2026-12-31", raised: 12300, gifts: 41 }), null, TODAY)).toBe("$12,300 raised from 41 gifts, with 31 days left.")
    expect(scoutLine(camp({ startsOn: "2026-01-01", raised: 12300, gifts: 41 }), null, TODAY)).toBe("$12,300 raised from 41 gifts so far.")
    expect(scoutLine(camp({ endsOn: TODAY, raised: 50, gifts: 1 }), null, TODAY)).toBe("$50 raised from 1 gift. Today is the last day.")
  })
  it("nothing arrived", () => {
    expect(scoutLine(camp({ endsOn: "2026-12-31" }), null, TODAY)).toBe("Nothing has arrived yet. 31 days left.")
    expect(scoutLine(camp({ goal: 5000, endsOn: "2026-12-01" }), null, TODAY)).toBe("Nothing has arrived yet. 1 day left.")
    expect(scoutLine(camp({ endsOn: TODAY }), null, TODAY)).toBe("Nothing has arrived yet. Today is the last day.")
    expect(scoutLine(camp({ goal: 5000 }), null, TODAY)).toBe("Nothing has arrived yet.")
    expect(scoutLine(camp(), null, TODAY)).toBe("Nothing has arrived yet.")
  })
})
