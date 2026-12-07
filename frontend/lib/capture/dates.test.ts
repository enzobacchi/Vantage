import { describe, expect, it } from "vitest"

import { followUpTimestamp, isValidDate, parseWhen, resolveFollowUp, resolveHappened } from "./dates"

// 2026-12-06 is a Sunday.
const TODAY = "2026-12-06"
const f = (phrase: string, today = TODAY) => parseWhen(phrase, today, "future")
const p = (phrase: string, today = TODAY) => parseWhen(phrase, today, "past")

describe("isValidDate", () => {
  it("accepts real dates only", () => {
    expect(isValidDate("2026-12-06")).toBe(true)
    expect(isValidDate("2028-02-29")).toBe(true)
    expect(isValidDate("2026-02-29")).toBe(false)
    expect(isValidDate("2026-02-30")).toBe(false)
    expect(isValidDate("2026-13-01")).toBe(false)
    expect(isValidDate("tomorrow")).toBe(false)
    expect(isValidDate("2026-1-5")).toBe(false)
  })
})

describe("parseWhen: relative days", () => {
  it("reads today, tomorrow and yesterday phrases", () => {
    expect(f("today")).toBe("2026-12-06")
    expect(f("Tonight")).toBe("2026-12-06")
    expect(f("this morning")).toBe("2026-12-06")
    expect(p("this afternoon")).toBe("2026-12-06")
    expect(f("this evening")).toBe("2026-12-06")
    expect(f("tomorrow")).toBe("2026-12-07")
    expect(f("day after tomorrow")).toBe("2026-12-08")
    expect(p("yesterday")).toBe("2026-12-05")
    expect(p("last night")).toBe("2026-12-05")
  })

  it("tolerates surrounding words and punctuation", () => {
    expect(f("by tomorrow.")).toBe("2026-12-07")
    expect(f("  On   Friday! ")).toBe("2026-12-11")
    expect(f("around next week")).toBe("2026-12-13")
  })
})

describe("parseWhen: counts", () => {
  it("reads in N units", () => {
    expect(f("in 3 days")).toBe("2026-12-09")
    expect(f("in two weeks")).toBe("2026-12-20")
    expect(f("in a week")).toBe("2026-12-13")
    expect(f("in an hour")).toBeNull()
    expect(f("in a couple of weeks")).toBe("2026-12-20")
    expect(f("in a few days")).toBe("2026-12-09")
    expect(f("in twelve days")).toBe("2026-12-18")
    expect(f("in 1 month")).toBe("2027-01-06")
    expect(f("in six months")).toBe("2027-06-06")
  })

  it("reads bare counts as the future", () => {
    expect(f("2 weeks")).toBe("2026-12-20")
    expect(f("three days")).toBe("2026-12-09")
    expect(p("2 weeks")).toBeNull()
  })

  it("reads N units ago", () => {
    expect(p("3 days ago")).toBe("2026-12-03")
    expect(p("a week ago")).toBe("2026-11-29")
    expect(p("a couple of days ago")).toBe("2026-12-04")
    expect(p("two weeks ago")).toBe("2026-11-22")
    expect(p("a month ago")).toBe("2026-11-06")
  })

  it("clamps month ends and rolls the year", () => {
    expect(f("in 1 month", "2027-01-31")).toBe("2027-02-28")
    expect(f("in 1 month", "2028-01-31")).toBe("2028-02-29")
    expect(f("in 2 months", "2026-12-31")).toBe("2027-02-28")
    expect(f("in 3 days", "2026-12-30")).toBe("2027-01-02")
    expect(p("3 days ago", "2027-01-02")).toBe("2026-12-30")
  })
})

describe("parseWhen: weeks and months", () => {
  it("reads next and last week and month", () => {
    expect(f("next week")).toBe("2026-12-13")
    expect(f("next month")).toBe("2027-01-06")
    expect(p("last week")).toBe("2026-11-29")
    expect(p("last month")).toBe("2026-11-06")
  })

  it("reads the end of the month", () => {
    expect(f("end of the month")).toBe("2026-12-31")
    expect(f("end of month")).toBe("2026-12-31")
    expect(f("end of this month", "2028-02-10")).toBe("2028-02-29")
    expect(f("end of next month")).toBe("2027-01-31")
    expect(f("the end of next month", "2026-01-31")).toBe("2026-02-28")
  })
})

describe("parseWhen: weekdays", () => {
  // Sunday 2026-12-06: Monday is the 7th, Friday the 11th, Tuesday the 8th.
  it("future: the next occurrence strictly after today", () => {
    expect(f("Friday")).toBe("2026-12-11")
    expect(f("on Friday")).toBe("2026-12-11")
    expect(f("this Friday")).toBe("2026-12-11")
    expect(f("next Friday")).toBe("2026-12-11")
    expect(f("sunday")).toBe("2026-12-13")
    expect(f("Mon")).toBe("2026-12-07")
    expect(f("thurs")).toBe("2026-12-10")
    expect(f("last Friday")).toBeNull()
  })

  it("past: on Tuesday is on or before today, last Tuesday is strictly before", () => {
    expect(p("on Tuesday")).toBe("2026-12-01")
    expect(p("Friday")).toBe("2026-12-04")
    expect(p("last Friday")).toBe("2026-12-04")
    expect(p("on Sunday")).toBe("2026-12-06")
    expect(p("last Sunday")).toBe("2026-11-29")
    expect(p("next Friday")).toBeNull()
    expect(p("on Tuesday", "2026-12-08")).toBe("2026-12-08")
    expect(p("last Tuesday", "2026-12-08")).toBe("2026-12-01")
  })
})

describe("parseWhen: month and day", () => {
  it("reads names, abbreviations, ordinals and day-first", () => {
    expect(f("December 19")).toBe("2026-12-19")
    expect(f("Dec 19")).toBe("2026-12-19")
    expect(f("Dec. 19th")).toBe("2026-12-19")
    expect(f("19 December")).toBe("2026-12-19")
    expect(f("the 19th of December")).toBe("2026-12-19")
    expect(f("12/19")).toBe("2026-12-19")
    expect(f("12/19/2026")).toBe("2026-12-19")
    expect(f("Dec 19, 2027")).toBe("2027-12-19")
    expect(f("Sept 3")).toBe("2027-09-03")
  })

  it("picks the right year without one", () => {
    expect(f("March 3")).toBe("2027-03-03")
    expect(f("December 6")).toBe("2026-12-06")
    expect(f("December 5")).toBe("2027-12-05")
    expect(p("March 3")).toBe("2026-03-03")
    expect(p("December 19")).toBe("2025-12-19")
    expect(p("December 6")).toBe("2026-12-06")
  })

  it("handles Feb 29 and rejects impossible days", () => {
    expect(f("Feb 29")).toBe("2028-02-29")
    expect(f("Feb 30")).toBeNull()
    expect(f("13/45")).toBeNull()
    expect(f("2/29/2027")).toBeNull()
  })
})

describe("parseWhen: a bare month", () => {
  it("is the 1st of the next such month", () => {
    expect(f("in January")).toBe("2027-01-01")
    expect(f("January")).toBe("2027-01-01")
    expect(f("early March")).toBe("2027-03-01")
    expect(f("next may")).toBe("2027-05-01")
    expect(f("in Jan.")).toBe("2027-01-01")
    expect(f("in May", "2026-02-10")).toBe("2026-05-01")
  })
  it("means next year for the current month, whose 1st has passed, and today on the 1st itself", () => {
    expect(f("in December")).toBe("2027-12-01")
    expect(f("in December", "2026-12-01")).toBe("2026-12-01")
  })
  it("is not read for when something happened", () => {
    expect(p("in January")).toBeNull()
  })
})

describe("parseWhen: anything else", () => {
  it("is null", () => {
    for (const t of ["", "soon", "at some point", "when she is back", "sometime in spring", "the other day"]) {
      expect(f(t), t).toBeNull()
    }
  })
})

describe("resolveFollowUp", () => {
  it("prefers the code's reading of the phrase", () => {
    expect(resolveFollowUp("in two weeks", "2030-01-01", TODAY)).toEqual({ date: "2026-12-20", droppedPast: false })
  })
  it("falls back to a valid model date", () => {
    expect(resolveFollowUp("sometime soon", "2026-12-19", TODAY)).toEqual({ date: "2026-12-19", droppedPast: false })
    expect(resolveFollowUp(null, "2026-12-06", TODAY)).toEqual({ date: "2026-12-06", droppedPast: false })
  })
  it("drops a past date and says so", () => {
    expect(resolveFollowUp("soon", "2026-12-01", TODAY)).toEqual({ date: null, droppedPast: true })
    expect(resolveFollowUp("yesterday", null, TODAY)).toEqual({ date: null, droppedPast: true })
  })
  it("refuses a date more than two years ahead", () => {
    expect(resolveFollowUp(null, "2029-12-06", TODAY)).toEqual({ date: null, droppedPast: false })
    expect(resolveFollowUp(null, "2028-12-05", TODAY)).toEqual({ date: "2028-12-05", droppedPast: false })
    expect(resolveFollowUp(null, "2028-12-06", TODAY)).toEqual({ date: null, droppedPast: false })
  })
  it("ignores invalid model dates", () => {
    expect(resolveFollowUp(null, "2026-02-30", TODAY)).toEqual({ date: null, droppedPast: false })
    expect(resolveFollowUp(null, "tomorrow", TODAY)).toEqual({ date: null, droppedPast: false })
    expect(resolveFollowUp(null, null, TODAY)).toEqual({ date: null, droppedPast: false })
  })
})

describe("resolveHappened", () => {
  it("prefers the phrase, then a valid model date, else today", () => {
    expect(resolveHappened("yesterday", "2020-01-01", TODAY)).toBe("2026-12-05")
    expect(resolveHappened("a while back", "2026-12-01", TODAY)).toBe("2026-12-01")
    expect(resolveHappened(null, null, TODAY)).toBe(TODAY)
    expect(resolveHappened(null, "2026-02-30", TODAY)).toBe(TODAY)
    expect(resolveHappened(null, "tomorrow", TODAY)).toBe(TODAY)
  })
  it("never lands in the future or more than 90 days back", () => {
    expect(resolveHappened("tomorrow", null, TODAY)).toBe(TODAY)
    expect(resolveHappened(null, "2026-12-20", TODAY)).toBe(TODAY)
    expect(resolveHappened(null, "2026-09-07", TODAY)).toBe("2026-09-07")
    expect(resolveHappened(null, "2026-09-06", TODAY)).toBe(TODAY)
    expect(resolveHappened("on Tuesday", null, TODAY)).toBe("2026-12-01")
  })
})

describe("followUpTimestamp", () => {
  it("is noon UTC", () => {
    expect(followUpTimestamp("2026-12-19")).toBe("2026-12-19T12:00:00.000Z")
  })
})
