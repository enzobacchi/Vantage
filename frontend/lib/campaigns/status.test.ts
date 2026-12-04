import { describe, expect, it } from "vitest"

import { addOneYear, cardParts, daysLeft, headerLine, isSetUp, noGoalYet, otherCampaigns, phaseOf, pickLead, priorYearWindow, windowDays } from "./status"
import type { Campaign } from "./types"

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

describe("phaseOf", () => {
  it("is upcoming before the start", () => {
    expect(phaseOf({ startsOn: "2026-12-01", endsOn: "2026-12-31" }, TODAY)).toBe("upcoming")
    expect(phaseOf({ startsOn: "2026-12-01", endsOn: null }, TODAY)).toBe("upcoming")
  })
  it("is running on the first and last day", () => {
    expect(phaseOf({ startsOn: TODAY, endsOn: "2026-12-31" }, TODAY)).toBe("running")
    expect(phaseOf({ startsOn: "2026-11-01", endsOn: TODAY }, TODAY)).toBe("running")
  })
  it("is finished after the end", () => {
    expect(phaseOf({ startsOn: "2026-10-01", endsOn: "2026-11-29" }, TODAY)).toBe("finished")
    expect(phaseOf({ startsOn: null, endsOn: "2026-11-29" }, TODAY)).toBe("finished")
  })
  it("never makes a missing date upcoming or finished", () => {
    expect(phaseOf({ startsOn: null, endsOn: null }, TODAY)).toBe("running")
    expect(phaseOf({ startsOn: "2026-11-01", endsOn: null }, TODAY)).toBe("running")
    expect(phaseOf({ startsOn: null, endsOn: "2026-12-31" }, TODAY)).toBe("running")
  })
})

describe("isSetUp, daysLeft, windowDays", () => {
  it("is set up with any of goal, start or end", () => {
    expect(isSetUp(camp())).toBe(false)
    expect(isSetUp(camp({ goal: 1 }))).toBe(true)
    expect(isSetUp(camp({ startsOn: TODAY }))).toBe(true)
    expect(isSetUp(camp({ endsOn: TODAY }))).toBe(true)
  })
  it("counts days left", () => {
    expect(daysLeft({ endsOn: "2026-12-01" }, TODAY)).toBe(1)
    expect(daysLeft({ endsOn: TODAY }, TODAY)).toBe(0)
    expect(daysLeft({ endsOn: "2026-11-29" }, TODAY)).toBe(-1)
    expect(daysLeft({ endsOn: null }, TODAY)).toBeNull()
  })
  it("counts the window with both days included", () => {
    expect(windowDays({ startsOn: "2026-11-01", endsOn: "2026-12-31" })).toBe(61)
    expect(windowDays({ startsOn: "2026-11-01", endsOn: "2026-11-01" })).toBe(1)
    expect(windowDays({ startsOn: "2026-11-01", endsOn: null })).toBeNull()
    expect(windowDays({ startsOn: null, endsOn: "2026-11-01" })).toBeNull()
    expect(windowDays({ startsOn: "2026-11-02", endsOn: "2026-11-01" })).toBeNull()
  })
})

describe("addOneYear", () => {
  it("keeps the day and moves 29 February to 28 February, as Postgres does", () => {
    expect(addOneYear("2026-01-01")).toBe("2027-01-01")
    expect(addOneYear("2028-02-29")).toBe("2029-02-28")
    expect(addOneYear("2027-02-28")).toBe("2028-02-28")
  })
})

describe("cardParts", () => {
  const full = { goal: 100000, startsOn: "2026-11-01", endsOn: "2026-12-31" }
  it("goal and both dates, long window, running", () => {
    expect(cardParts(full, TODAY)).toEqual({ bar: true, pace: true, chart: true, priorYear: true, needsDays: true })
  })
  it("no chart before the start, but pace applies", () => {
    expect(cardParts({ ...full, startsOn: "2026-12-10" }, TODAY)).toEqual({
      bar: true,
      pace: true,
      chart: false,
      priorYear: false,
      needsDays: true,
    })
  })
  it("finished keeps the chart but not the last-year list", () => {
    const parts = cardParts({ goal: 100, startsOn: "2026-01-01", endsOn: "2026-02-01" }, TODAY)
    expect(parts.chart).toBe(true)
    expect(parts.priorYear).toBe(false)
  })
  it("13 and 14 day windows", () => {
    expect(cardParts({ goal: 1, startsOn: "2026-11-20", endsOn: "2026-12-02" }, TODAY)).toEqual({
      bar: true,
      pace: false,
      chart: false,
      priorYear: true,
      needsDays: true,
    })
    const fourteen = cardParts({ goal: 1, startsOn: "2026-11-20", endsOn: "2026-12-03" }, TODAY)
    expect(fourteen.pace).toBe(true)
    expect(fourteen.chart).toBe(true)
  })
  it("goal with a missing date", () => {
    expect(cardParts({ goal: 1, startsOn: "2026-11-01", endsOn: null }, TODAY)).toEqual({
      bar: true,
      pace: false,
      chart: false,
      priorYear: false,
      needsDays: false,
    })
    expect(cardParts({ goal: 1, startsOn: null, endsOn: "2026-12-31" }, TODAY).needsDays).toBe(false)
  })
  it("dates without a goal", () => {
    expect(cardParts({ goal: null, startsOn: "2026-11-01", endsOn: "2026-12-31" }, TODAY)).toEqual({
      bar: false,
      pace: false,
      chart: false,
      priorYear: true,
      needsDays: false,
    })
  })
  it("a year or less for the last-year list", () => {
    const today = "2026-06-01"
    expect(cardParts({ goal: null, startsOn: "2026-01-01", endsOn: "2026-12-31" }, today).priorYear).toBe(true)
    expect(cardParts({ goal: null, startsOn: "2026-01-01", endsOn: "2027-01-01" }, today).priorYear).toBe(false)
  })
  it("handles a 29 February start", () => {
    const today = "2028-06-01"
    // The database asks `ends_on < (starts_on + interval '1 year')::date`, which is 2029-02-28 here.
    expect(cardParts({ goal: null, startsOn: "2028-02-29", endsOn: "2029-02-27" }, today).priorYear).toBe(true)
    expect(cardParts({ goal: null, startsOn: "2028-02-29", endsOn: "2029-02-28" }, today).priorYear).toBe(false)
  })
})

describe("pickLead", () => {
  const planned = (id: string, endsOn: string, raised = 0) =>
    camp({ id, name: id, goal: 1000, startsOn: "2026-10-01", endsOn, raised })

  it("tier 1: running with goal and both dates, soonest end", () => {
    const list = [
      camp({ id: "noGoal", name: "noGoal", endsOn: "2026-12-01" }),
      planned("later", "2026-12-31"),
      planned("sooner", "2026-12-10"),
    ]
    expect(pickLead(list, TODAY)).toBe("sooner")
  })
  it("tier 2: other running, end dates first then raised", () => {
    const list = [
      camp({ id: "open", name: "open", goal: 10, raised: 900 }),
      camp({ id: "ends", name: "ends", endsOn: "2026-12-31", raised: 1 }),
    ]
    expect(pickLead(list, TODAY)).toBe("ends")
    expect(pickLead([list[0], camp({ id: "open2", name: "open2", goal: 10, raised: 5 })], TODAY)).toBe("open")
  })
  it("tier 3: not started, soonest start", () => {
    const list = [
      camp({ id: "b", name: "b", startsOn: "2027-03-01" }),
      camp({ id: "a", name: "a", startsOn: "2027-01-01" }),
      camp({ id: "done", name: "done", endsOn: "2026-01-01" }),
    ]
    expect(pickLead(list, TODAY)).toBe("a")
  })
  it("tier 4: finished, most recent end", () => {
    const list = [
      camp({ id: "old", name: "old", endsOn: "2026-01-01" }),
      camp({ id: "new", name: "new", endsOn: "2026-09-01" }),
    ]
    expect(pickLead(list, TODAY)).toBe("new")
  })
  it("ignores campaigns that are not set up", () => {
    expect(pickLead([camp({ raised: 500 })], TODAY)).toBeNull()
    expect(pickLead([], TODAY)).toBeNull()
  })
  it("a requested id wins only if it exists and is set up", () => {
    const list = [planned("lead", "2026-12-10"), camp({ id: "plain", name: "plain" }), camp({ id: "old", name: "old", endsOn: "2026-01-01" })]
    expect(pickLead(list, TODAY, "old")).toBe("old")
    expect(pickLead(list, TODAY, "missing")).toBe("lead")
    expect(pickLead(list, TODAY, "plain")).toBe("lead")
    expect(pickLead(list, TODAY, null)).toBe("lead")
  })
})

describe("ordering", () => {
  it("otherCampaigns: running, upcoming, finished, without the lead", () => {
    const list = [
      camp({ id: "fin1", name: "fin1", endsOn: "2026-03-01" }),
      camp({ id: "fin2", name: "fin2", endsOn: "2026-08-01" }),
      camp({ id: "up2", name: "up2", startsOn: "2027-05-01" }),
      camp({ id: "up1", name: "up1", startsOn: "2027-02-01" }),
      camp({ id: "open", name: "open", goal: 5 }),
      camp({ id: "r2", name: "r2", endsOn: "2026-12-31" }),
      camp({ id: "r1", name: "r1", endsOn: "2026-12-05" }),
      camp({ id: "lead", name: "lead", endsOn: "2026-12-01" }),
      camp({ id: "plain", name: "plain" }),
    ]
    expect(otherCampaigns(list, "lead", TODAY).map((c) => c.id)).toEqual(["r1", "r2", "open", "up1", "up2", "fin2", "fin1"])
  })
  it("noGoalYet: most raised, then name ignoring case", () => {
    const list = [
      camp({ id: "1", name: "beta", raised: 10 }),
      camp({ id: "2", name: "Alpha", raised: 10 }),
      camp({ id: "3", name: "zeta", raised: 99 }),
      camp({ id: "4", name: "set", goal: 5 }),
    ]
    expect(noGoalYet(list).map((c) => c.id)).toEqual(["3", "2", "1"])
  })
})

describe("headerLine", () => {
  it("no labels: no line", () => {
    expect(headerLine([], TODAY)).toBeNull()
  })
  it("none set up", () => {
    expect(headerLine([camp()], TODAY)).toBe("1 campaign, no goal yet")
    expect(headerLine([camp({ id: "a" }), camp({ id: "b" }), camp({ id: "c" }), camp({ id: "d" }), camp({ id: "e" })], TODAY)).toBe(
      "5 campaigns, none with a goal yet"
    )
  })
  it("counts running, starting soon and finished this year", () => {
    const list = [
      camp({ id: "1", goal: 1 }),
      camp({ id: "2", endsOn: "2026-12-31" }),
      camp({ id: "3", startsOn: "2027-01-01" }),
      camp({ id: "4", endsOn: "2026-02-01" }),
      camp({ id: "5", endsOn: "2025-02-01" }),
      camp({ id: "6" }),
    ]
    expect(headerLine(list, TODAY)).toBe("Two running, one starting soon, one finished this year")
  })
  it("only the parts that are not zero", () => {
    expect(headerLine([camp({ goal: 1 })], TODAY)).toBe("One running")
    expect(headerLine([camp({ startsOn: "2027-01-01" })], TODAY)).toBe("One starting soon")
    expect(headerLine([camp({ endsOn: "2026-01-01" })], TODAY)).toBe("One finished this year")
  })
  it("None running when only older campaigns are finished", () => {
    expect(headerLine([camp({ endsOn: "2025-01-01" })], TODAY)).toBe("None running")
  })
  it("uses digits above ten", () => {
    const list = Array.from({ length: 12 }, (_, i) => camp({ id: String(i), goal: 1 }))
    expect(headerLine(list, TODAY)).toBe("12 running")
  })
})

describe("priorYearWindow", () => {
  it("moves both dates back a year", () => {
    expect(priorYearWindow("2026-11-01", "2026-12-31")).toEqual({ from: "2025-11-01", to: "2025-12-31" })
  })
  it("keeps the leap day when last year's window ends in February", () => {
    // This year ends 28 Feb 2025; a year back the month had 29 days.
    expect(priorYearWindow("2025-02-01", "2025-02-28")).toEqual({ from: "2024-02-01", to: "2024-02-29" })
  })
  it("a 29 February start falls back to the 28th", () => {
    expect(priorYearWindow("2028-02-29", "2028-03-31")).toEqual({ from: "2027-02-28", to: "2027-03-31" })
  })
  it("a 29 February end", () => {
    expect(priorYearWindow("2028-02-01", "2028-02-29")).toEqual({ from: "2027-02-01", to: "2027-02-28" })
  })
})
