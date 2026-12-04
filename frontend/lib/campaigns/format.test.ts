import { describe, expect, it } from "vitest"

import {
  amountsLine,
  barPercent,
  datesLine,
  largestGiftText,
  leadPill,
  noGoalLine,
  otherStatus,
  percentOf,
  priorYearRowLine,
  priorYearSummary,
  progressLabel,
} from "./format"
import type { Campaign, PriorYearPerson } from "./types"

const TODAY = "2026-11-30"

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

describe("percentOf and barPercent", () => {
  it("rounds down below the goal", () => {
    expect(percentOf(99600, 100000)).toBe(99)
    expect(percentOf(99999.99, 100000)).toBe(99)
    expect(percentOf(68400, 100000)).toBe(68)
  })
  it("is the true whole percent at or above the goal", () => {
    expect(percentOf(100000, 100000)).toBe(100)
    expect(percentOf(100400, 100000)).toBe(100)
    expect(percentOf(106200, 100000)).toBe(106)
  })
  it("is zero for nothing, a refund or no goal", () => {
    expect(percentOf(0, 100000)).toBe(0)
    expect(percentOf(-50, 100000)).toBe(0)
    expect(percentOf(10, 0)).toBe(0)
  })
  it("fills the bar between 0 and 100", () => {
    expect(barPercent(25000, 100000)).toBe(25)
    expect(barPercent(250000, 100000)).toBe(100)
    expect(barPercent(-5, 100000)).toBe(0)
    expect(barPercent(5, 0)).toBe(0)
  })
})

describe("datesLine", () => {
  it("covers each case, adding the year when it is not this year", () => {
    expect(datesLine({ startsOn: "2026-11-01", endsOn: "2026-12-31" }, TODAY)).toBe("November 1 to December 31")
    expect(datesLine({ startsOn: "2026-11-01", endsOn: null }, TODAY)).toBe("Since November 1")
    expect(datesLine({ startsOn: null, endsOn: "2026-12-31" }, TODAY)).toBe("Until December 31")
    expect(datesLine({ startsOn: "2026-11-01", endsOn: "2027-01-15" }, TODAY)).toBe("November 1 to January 15, 2027")
    expect(datesLine({ startsOn: null, endsOn: null }, TODAY)).toBeNull()
  })
})

describe("leadPill", () => {
  it("running", () => {
    expect(leadPill({ startsOn: null, endsOn: "2026-12-31" }, TODAY)).toBe("31 days left")
    expect(leadPill({ startsOn: null, endsOn: "2026-12-01" }, TODAY)).toBe("1 day left")
    expect(leadPill({ startsOn: null, endsOn: TODAY }, TODAY)).toBe("Last day")
    expect(leadPill({ startsOn: "2026-11-01", endsOn: null }, TODAY)).toBeNull()
  })
  it("not started and finished", () => {
    expect(leadPill({ startsOn: "2027-03-01", endsOn: null }, TODAY)).toBe("Starts March 1, 2027")
    expect(leadPill({ startsOn: "2026-12-10", endsOn: null }, TODAY)).toBe("Starts December 10")
    expect(leadPill({ startsOn: null, endsOn: "2026-11-29" }, TODAY)).toBe("Finished November 29")
  })
})

describe("otherStatus", () => {
  it("running", () => {
    expect(otherStatus(camp({ endsOn: "2027-06-15" }), TODAY)).toEqual({ text: "Ends June 2027", goalMet: false })
    expect(otherStatus(camp({ endsOn: "2027-01-29" }), TODAY).text).toBe("60 days left")
    expect(otherStatus(camp({ endsOn: "2027-01-30" }), TODAY).text).toBe("Ends January 2027")
    expect(otherStatus(camp({ endsOn: "2026-12-30" }), TODAY).text).toBe("30 days left")
    expect(otherStatus(camp({ endsOn: TODAY }), TODAY).text).toBe("Last day")
    expect(otherStatus(camp({ endsOn: "2026-12-01" }), TODAY).text).toBe("1 day left")
    expect(otherStatus(camp({ goal: 5 }), TODAY).text).toBe("No end date")
  })
  it("says a month in this year without the year", () => {
    expect(otherStatus(camp({ endsOn: "2026-12-31" }), "2026-08-01").text).toBe("Ends December")
  })
  it("not started", () => {
    expect(otherStatus(camp({ startsOn: "2027-03-01" }), TODAY).text).toBe("Starts March 1, 2027")
    expect(otherStatus(camp({ startsOn: "2026-12-05" }), TODAY).text).toBe("Starts December 5")
  })
  it("finished, with the goal met or not", () => {
    expect(otherStatus(camp({ endsOn: "2026-08-20", goal: 100, raised: 100 }), TODAY)).toEqual({ text: "Finished in August", goalMet: true })
    expect(otherStatus(camp({ endsOn: "2026-08-20", goal: 100, raised: 99 }), TODAY)).toEqual({ text: "Finished in August", goalMet: false })
    expect(otherStatus(camp({ endsOn: "2026-08-20", raised: 9999 }), TODAY).goalMet).toBe(false)
    expect(otherStatus(camp({ endsOn: "2025-08-20" }), TODAY).text).toBe("Finished in August 2025")
  })
})

describe("amountsLine", () => {
  it("without a goal", () => {
    expect(amountsLine(camp({ raised: 12300 }))).toEqual({ raised: "$12,300 raised", rest: null })
  })
  it("to go, over and met", () => {
    expect(amountsLine(camp({ goal: 250000, raised: 182000 }))).toEqual({ raised: "$182,000 raised", rest: "of $250,000 · $68,000 to go" })
    expect(amountsLine(camp({ goal: 40000, raised: 42300 })).rest).toBe("of $40,000 · $2,300 over")
    expect(amountsLine(camp({ goal: 40000, raised: 40000 })).rest).toBe("of $40,000 · goal met")
  })
  it("keeps cents out of float noise", () => {
    expect(amountsLine(camp({ goal: 100, raised: 99.9 })).rest).toBe("of $100 · $0.10 to go")
  })
})

describe("noGoalLine", () => {
  it("covers none, one and many", () => {
    expect(noGoalLine(camp(), TODAY)).toBe("No gifts yet")
    expect(noGoalLine(camp({ raised: 12300, gifts: 41, lastGiftOn: "2026-11-28" }), TODAY)).toBe("$12,300 from 41 gifts · last gift Nov 28")
    expect(noGoalLine(camp({ raised: 50, gifts: 1, lastGiftOn: "2025-12-01" }), TODAY)).toBe("$50 from 1 gift · last gift Dec 1, 2025")
    expect(noGoalLine(camp({ raised: 50, gifts: 1 }), TODAY)).toBe("$50 from 1 gift")
  })
})

describe("prior year lines", () => {
  const person = (over: Partial<PriorYearPerson> = {}): PriorYearPerson => ({
    donorId: "d1",
    name: "Dana Reyes",
    total: 2500,
    gifts: 1,
    largestAmount: 2500,
    largestDate: "2025-12-20",
    ready: false,
    ...over,
  })
  it("row lines", () => {
    expect(priorYearRowLine(person())).toBe("Gave $2,500 on December 20, 2025")
    expect(priorYearRowLine(person({ total: 3100, gifts: 3 }))).toBe("Gave $3,100 in 3 gifts")
  })
  it("summary in one year and across two", () => {
    const base = { people: 86, total: 131750, from: "2025-11-01", to: "2025-12-31", rows: [] }
    expect(priorYearSummary(base)).toBe("86 people · $131,750 between them, November 1 to December 31, 2025")
    expect(priorYearSummary({ ...base, people: 1, total: 500 })).toBe("1 person · $500 between them, November 1 to December 31, 2025")
    expect(priorYearSummary({ ...base, to: "2026-01-15" })).toBe("86 people · $131,750 between them, November 1, 2025 to January 15, 2026")
  })
})

describe("largestGiftText", () => {
  it("names, anonymous and no donor", () => {
    const base = { amount: 5000, date: null, donorId: "d1", donorName: "Dana Reyes", anonymous: false }
    expect(largestGiftText(base)).toEqual({ amount: "$5,000", who: "Dana Reyes", donorId: "d1" })
    expect(largestGiftText({ ...base, donorName: null, anonymous: true })).toEqual({ amount: "$5,000", who: "given anonymously", donorId: null })
    expect(largestGiftText({ ...base, donorId: null, donorName: null })).toEqual({ amount: "$5,000", who: null, donorId: null })
  })
})

describe("progressLabel", () => {
  it("states the numbers", () => {
    expect(progressLabel(camp({ goal: 100000, raised: 68400 }))).toBe("Year-end 2026: $68,400 of $100,000, 68 percent")
    expect(progressLabel(camp({ raised: 5 }))).toBe("Year-end 2026: $5 raised")
  })
})
