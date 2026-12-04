import { describe, expect, it } from "vitest"

import { aboutMoney, computePace, runningTotals, type Pace } from "./pace"
import type { DayTotal } from "./types"

const goal = 100000
const startsOn = "2026-11-01"
const endsOn = "2026-12-31"

function day(d: string, amount: number, gifts = 1): DayTotal {
  return { day: d, amount, gifts }
}

function pace(days: DayTotal[], today: string, over: { goal?: number; startsOn?: string; endsOn?: string } = {}): Pace {
  return computePace({ goal, startsOn, endsOn, days, today, ...over })
}

function expectFinite(p: Pace) {
  for (const [key, value] of Object.entries(p)) {
    if (typeof value === "number") expect(Number.isFinite(value), key).toBe(true)
  }
  if (p.forecast?.kind === "amount") expect(Number.isFinite(p.forecast.amount)).toBe(true)
  if (p.forecast?.kind === "date") expect(p.forecast.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
}

describe("runningTotals", () => {
  it("sorts, accumulates and stops at upTo", () => {
    expect(runningTotals([day("2026-11-03", 50), day("2026-11-01", 100), day("2026-11-09", 5)], "2026-11-05")).toEqual([
      { day: "2026-11-01", total: 100 },
      { day: "2026-11-03", total: 150 },
    ])
  })
  it("merges rows for the same day and avoids float noise", () => {
    expect(runningTotals([day("2026-11-01", 0.1), day("2026-11-01", 0.2)], "2026-11-30")).toEqual([{ day: "2026-11-01", total: 0.3 }])
  })
  it("is empty with no days", () => {
    expect(runningTotals([], "2026-11-30")).toEqual([])
  })
})

describe("steady pace", () => {
  it("day 1 counts as a whole day", () => {
    const p = pace([], "2026-11-01")
    expect(p.windowDays).toBe(61)
    expect(p.elapsed).toBe(1)
    expect(p.steady).toBeCloseTo(1639.34, 2)
  })
  it("the last day is the whole goal", () => {
    const p = pace([], "2026-12-31")
    expect(p.elapsed).toBe(61)
    expect(p.steady).toBe(goal)
  })
  it("matches the spec's worked example", () => {
    const p = pace([day("2026-11-10", 30000, 10), day("2026-11-20", 38400, 12)], "2026-11-30")
    expect(p.elapsed).toBe(30)
    expect(p.steady).toBeCloseTo(49180.33, 2)
    expect(p.raisedToDate).toBe(68400)
    expect(p.difference).toBeCloseTo(19219.67, 2)
    expect(p.standing).toBe("ahead")
    expect(p.phase).toBe("running")
  })
  it("is behind when under", () => {
    const p = pace([day("2026-11-10", 10000, 5)], "2026-11-30")
    expect(p.standing).toBe("behind")
    expect(p.difference).toBeLessThan(0)
  })
  it("is on within 1% of the goal, ahead or behind at exactly 1%", () => {
    const opts = { goal: 1000, startsOn: "2026-11-01", endsOn: "2026-11-10" }
    const today = "2026-11-05" // e = 5 of 10: steady 500
    expect(pace([day("2026-11-02", 509.99)], today, opts).standing).toBe("on")
    expect(pace([day("2026-11-02", 510)], today, opts).standing).toBe("ahead")
    expect(pace([day("2026-11-02", 490.01)], today, opts).standing).toBe("on")
    expect(pace([day("2026-11-02", 490)], today, opts).standing).toBe("behind")
    expect(pace([day("2026-11-02", 500)], today, opts).standing).toBe("on")
  })
  it("leaves out a gift dated tomorrow", () => {
    const p = pace([day("2026-11-30", 1000), day("2026-12-01", 5000, 3)], "2026-11-30")
    expect(p.raisedToDate).toBe(1000)
    expect(p.giftsToDate).toBe(1)
  })
})

describe("goal met", () => {
  it("is met on the day the total reaches the goal exactly", () => {
    const p = pace([day("2026-11-05", 60000), day("2026-11-12", 40000)], "2026-11-30")
    expect(p.metOn).toBe("2026-11-12")
    expect(p.forecast).toBeNull()
  })
  it("is not met below the goal", () => {
    expect(pace([day("2026-11-05", 99999.99)], "2026-11-30").metOn).toBeNull()
  })
  it("is not met when a negative day pulls the total under", () => {
    const p = pace([day("2026-11-05", 100000), day("2026-11-12", -500)], "2026-11-30")
    expect(p.metOn).toBeNull()
  })
  it("takes the later crossing when the total falls back and recovers", () => {
    const p = pace([day("2026-11-05", 100000), day("2026-11-12", -500), day("2026-11-20", 600)], "2026-11-30")
    expect(p.metOn).toBe("2026-11-20")
  })
  it("keeps the first day when the total stays above", () => {
    const p = pace([day("2026-11-05", 100000), day("2026-11-12", 500)], "2026-11-30")
    expect(p.metOn).toBe("2026-11-05")
  })
  it("works in a 10-day window", () => {
    const p = pace([day("2026-11-03", 1500)], "2026-11-06", { goal: 1000, startsOn: "2026-11-01", endsOn: "2026-11-10" })
    expect(p.windowDays).toBe(10)
    expect(p.metOn).toBe("2026-11-03")
    expect(p.forecast).toBeNull()
  })
  it("a finished campaign is met by its end", () => {
    const p = pace([day("2026-12-31", 104000)], "2027-01-15")
    expect(p.metOn).toBe("2026-12-31")
    expect(p.phase).toBe("finished")
  })
})

describe("forecast guards", () => {
  const gifts3 = (n: number): DayTotal[] => [day("2026-11-02", 1000, 1), day("2026-11-03", 1000, 1), day("2026-11-04", 1000, n - 2)]

  it("needs 7 days gone", () => {
    expect(pace(gifts3(3), "2026-11-06").forecast).toBeNull()
    expect(pace(gifts3(3), "2026-11-07").forecast).not.toBeNull()
  })
  it("needs 3 gifts", () => {
    expect(pace(gifts3(2), "2026-11-10").forecast).toBeNull()
    expect(pace(gifts3(3), "2026-11-10").forecast).not.toBeNull()
  })
  it("needs a window of 14 days", () => {
    const g = [day("2026-11-02", 100, 3)]
    expect(pace(g, "2026-11-10", { startsOn: "2026-11-01", endsOn: "2026-11-13" }).forecast).toBeNull()
    expect(pace(g, "2026-11-10", { startsOn: "2026-11-01", endsOn: "2026-11-14" }).forecast).not.toBeNull()
  })
  it("needs a rate above zero", () => {
    expect(pace([day("2026-11-02", 100, 3), day("2026-11-03", -100, 1)], "2026-11-10").forecast).toBeNull()
    expect(pace([day("2026-11-02", 100, 3), day("2026-11-03", -300, 1)], "2026-11-10").forecast).toBeNull()
  })
  it("is not made on the last day", () => {
    expect(pace(gifts3(5), "2026-12-30").forecast).not.toBeNull()
    expect(pace(gifts3(5), "2026-12-31").forecast).toBeNull()
  })
  it("is only for a running campaign", () => {
    expect(pace(gifts3(5), "2027-01-10").forecast).toBeNull()
    expect(pace(gifts3(5), "2026-10-20").forecast).toBeNull()
  })
})

describe("forecast values", () => {
  it("by date when the goal is reached inside the dates", () => {
    const p = pace([day("2026-11-10", 30000, 10), day("2026-11-20", 38400, 12)], "2026-11-30")
    // rate 2,280 a day, needed ceil(43.86) = 44 days: 1 Nov + 43 days
    expect(p.forecast).toEqual({ kind: "date", date: "2026-12-14" })
  })
  it("by amount when the goal is out of reach", () => {
    const p = pace([day("2026-11-10", 20000, 10), day("2026-11-20", 20000, 12)], "2026-11-30")
    // 40,000 over 30 days, carried over 61 days
    expect(p.forecast).toEqual({ kind: "amount", amount: 81333.33 })
  })
  it("falls to the amount form for an astronomical needed", () => {
    const p = pace([day("2026-11-02", 0.01, 3)], "2026-11-10", { goal: 1e11 })
    expect(p.forecast?.kind).toBe("amount")
    expectFinite(p)
  })
  it("reaches the goal on the last day exactly", () => {
    const p = pace([day("2026-11-10", 61000, 5)], "2026-12-01", { goal: 61000 * 61 / 31 })
    expect(p.forecast).toEqual({ kind: "date", date: "2026-12-31" })
  })
})

describe("edges", () => {
  it("before the start nothing divides by zero", () => {
    const p = pace([], "2026-10-15")
    expect(p.elapsed).toBe(0)
    expect(p.steady).toBe(0)
    expect(p.phase).toBe("upcoming")
    expect(p.standing).toBe("on")
    expectFinite(p)
  })
  it("after the end the steady pace is the goal", () => {
    const p = pace([day("2026-12-20", 92000, 40)], "2027-02-01")
    expect(p.elapsed).toBe(61)
    expect(p.steady).toBe(goal)
    expect(p.raisedToDate).toBe(92000)
    expect(p.difference).toBe(-8000)
    expect(p.standing).toBe("behind")
    expect(p.forecast).toBeNull()
    expectFinite(p)
  })
  it("nothing raised", () => {
    const p = pace([], "2026-11-30")
    expect(p.raisedToDate).toBe(0)
    expect(p.giftsToDate).toBe(0)
    expect(p.metOn).toBeNull()
    expect(p.forecast).toBeNull()
    expectFinite(p)
  })
  it("a 29 February start", () => {
    const p = pace([day("2028-03-02", 10, 3)], "2028-03-10", { startsOn: "2028-02-29", endsOn: "2028-03-31" })
    expect(p.windowDays).toBe(32)
    expect(p.elapsed).toBe(11)
    expectFinite(p)
  })
})

describe("aboutMoney", () => {
  it("rounds to $10, $100 and $1,000", () => {
    expect(aboutMoney(4912.3)).toBe("$4,900")
    expect(aboutMoney(847)).toBe("$850")
    expect(aboutMoney(81333.33)).toBe("$81,300")
    expect(aboutMoney(81433)).toBe("$81,400")
    expect(aboutMoney(181600)).toBe("$182,000")
    expect(aboutMoney(0)).toBe("$0")
  })
})
