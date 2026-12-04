import { describe, expect, it } from "vitest"

import {
  fiscalYearLabel,
  monthlyGiverMonths,
  monthsEarlier,
  resolvePeriod,
  toUtcDate,
  twoYearsAgoRange,
  yearChoices,
} from "./period"

describe("fiscalYearLabel", () => {
  it("is the plain year for a January start", () => {
    expect(fiscalYearLabel(2026, 1)).toBe("2026")
  })
  it("is FY with two-digit second year otherwise", () => {
    expect(fiscalYearLabel(2026, 7)).toBe("FY 2026–27")
    expect(fiscalYearLabel(1999, 10)).toBe("FY 1999–00")
    expect(fiscalYearLabel(2009, 4)).toBe("FY 2009–10")
  })
  it("treats a bad start month as January", () => {
    expect(fiscalYearLabel(2026, 0)).toBe("2026")
    expect(fiscalYearLabel(2026, 13)).toBe("2026")
    expect(fiscalYearLabel(2026, 2.5)).toBe("2026")
  })
})

describe("yearChoices", () => {
  it("lists this year then each earlier fiscal year back to the first gift, newest first", () => {
    expect(yearChoices("2023-05-10", "2026-12-03", 1)).toEqual([
      { year: "this", label: "This year" },
      { year: 2025, label: "2025" },
      { year: 2024, label: "2024" },
      { year: 2023, label: "2023" },
    ])
  })
  it("uses the fiscal year of the first gift", () => {
    expect(yearChoices("2024-06-30", "2026-12-03", 7)).toEqual([
      { year: "this", label: "This year" },
      { year: 2025, label: "FY 2025–26" },
      { year: 2024, label: "FY 2024–25" },
      { year: 2023, label: "FY 2023–24" },
    ])
  })
  it("is only This year when there is no earlier gift", () => {
    const only = [{ year: "this", label: "This year" }]
    expect(yearChoices(null, "2026-12-03", 1)).toEqual(only)
    expect(yearChoices("2026-01-02", "2026-12-03", 1)).toEqual(only)
    expect(yearChoices("2027-03-01", "2026-12-03", 1)).toEqual(only)
    expect(yearChoices("2026-06-30", "2026-12-03", 7)).toEqual([
      { year: "this", label: "This year" },
      { year: 2025, label: "FY 2025–26" },
    ])
  })
  it("offers at most ten earlier years", () => {
    const choices = yearChoices("1990-01-01", "2026-12-03", 1)
    expect(choices).toHaveLength(11)
    expect(choices[1].year).toBe(2025)
    expect(choices[10].year).toBe(2016)
  })
})

describe("resolvePeriod", () => {
  it("this year, January start", () => {
    expect(resolvePeriod("this", "2026-12-03", 1)).toEqual({
      year: "this",
      current: true,
      fiscalYear: 2026,
      start: "2026-01-01",
      asOf: "2026-12-03",
      lastStart: "2025-01-01",
      lastEnd: "2025-12-03",
      finishedMonths: 11,
      labels: { thisYear: "2026", lastYear: "2025", twoYearsAgo: "2024" },
    })
  })
  it("this year, July start", () => {
    const p = resolvePeriod("this", "2026-12-03", 7)
    expect(p).toMatchObject({
      fiscalYear: 2026,
      start: "2026-07-01",
      lastStart: "2025-07-01",
      lastEnd: "2025-12-03",
      finishedMonths: 5,
      labels: { thisYear: "FY 2026–27", lastYear: "FY 2025–26", twoYearsAgo: "FY 2024–25" },
    })
  })
  it("counts a month finished only when asOf is on or after its last day", () => {
    expect(resolvePeriod("this", "2026-11-30", 1).finishedMonths).toBe(11)
    expect(resolvePeriod("this", "2026-11-29", 1).finishedMonths).toBe(10)
    expect(resolvePeriod("this", "2026-12-31", 1).finishedMonths).toBe(12)
    expect(resolvePeriod("this", "2026-01-01", 1).finishedMonths).toBe(0)
    expect(resolvePeriod("this", "2026-01-31", 1).finishedMonths).toBe(1)
    expect(resolvePeriod("this", "2026-02-28", 1).finishedMonths).toBe(2)
    expect(resolvePeriod("this", "2028-02-28", 1).finishedMonths).toBe(1)
    expect(resolvePeriod("this", "2028-02-29", 1).finishedMonths).toBe(2)
  })
  it("moves Feb 29 back to Feb 28 for last year's end", () => {
    expect(resolvePeriod("this", "2028-02-29", 1).lastEnd).toBe("2027-02-28")
    expect(resolvePeriod("this", "2028-03-01", 1).lastEnd).toBe("2027-03-01")
  })
  it("an earlier year is the whole year against the whole year before", () => {
    expect(resolvePeriod(2025, "2026-12-03", 1)).toEqual({
      year: 2025,
      current: false,
      fiscalYear: 2025,
      start: "2025-01-01",
      asOf: "2025-12-31",
      lastStart: "2024-01-01",
      lastEnd: "2024-12-31",
      finishedMonths: 12,
      labels: { thisYear: "2025", lastYear: "2024", twoYearsAgo: "2023" },
    })
    expect(resolvePeriod(2024, "2026-12-03", 7)).toMatchObject({
      start: "2024-07-01",
      asOf: "2025-06-30",
      lastStart: "2023-07-01",
      lastEnd: "2024-06-30",
      labels: { thisYear: "FY 2024–25", lastYear: "FY 2023–24", twoYearsAgo: "FY 2022–23" },
    })
  })
  it("falls back to this year for the current year, the future or rubbish", () => {
    for (const y of [2026, 2027, 2025.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const p = resolvePeriod(y, "2026-12-03", 1)
      expect(p.current).toBe(true)
      expect(p.year).toBe("this")
      expect(p.asOf).toBe("2026-12-03")
    }
    // in a July fiscal year, 2026 is the current one on 2026-12-03 but 2025 is earlier
    expect(resolvePeriod(2026, "2026-12-03", 7).current).toBe(true)
    expect(resolvePeriod(2025, "2026-12-03", 7).current).toBe(false)
    // early in a July year the current fiscal year started last calendar year
    expect(resolvePeriod("this", "2026-03-15", 7).fiscalYear).toBe(2025)
  })
  it("treats a bad start month as January", () => {
    expect(resolvePeriod("this", "2026-12-03", 0).start).toBe("2026-01-01")
    expect(resolvePeriod("this", "2026-12-03", 99).start).toBe("2026-01-01")
    expect(resolvePeriod("this", "2026-12-03", 6.5).start).toBe("2026-01-01")
  })
})

describe("twoYearsAgoRange", () => {
  it("runs from the start of Y-2 to asOf two years back", () => {
    expect(twoYearsAgoRange(resolvePeriod("this", "2026-12-03", 1), 1)).toEqual({
      start: "2024-01-01",
      end: "2024-12-03",
    })
    expect(twoYearsAgoRange(resolvePeriod("this", "2026-12-03", 7), 7)).toEqual({
      start: "2024-07-01",
      end: "2024-12-03",
    })
  })
  it("moves Feb 29 to Feb 28", () => {
    expect(twoYearsAgoRange(resolvePeriod("this", "2028-02-29", 1), 1).end).toBe("2026-02-28")
  })
  it("covers a whole year for an earlier year", () => {
    expect(twoYearsAgoRange(resolvePeriod(2025, "2026-12-03", 1), 1)).toEqual({
      start: "2023-01-01",
      end: "2023-12-31",
    })
  })
})

describe("monthlyGiverMonths", () => {
  it("is the last three finished months, oldest first", () => {
    expect(monthlyGiverMonths("2026-12-03")).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"])
    expect(monthlyGiverMonths("2026-11-30")).toEqual(["2026-09-01", "2026-10-01", "2026-11-01"])
    expect(monthlyGiverMonths("2026-11-29")).toEqual(["2026-08-01", "2026-09-01", "2026-10-01"])
    expect(monthlyGiverMonths("2026-12-31")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"])
    expect(monthlyGiverMonths("2027-01-15")).toEqual(["2026-10-01", "2026-11-01", "2026-12-01"])
    expect(monthlyGiverMonths("2026-02-28")).toEqual(["2025-12-01", "2026-01-01", "2026-02-01"])
    expect(monthlyGiverMonths("2028-02-28")).toEqual(["2027-11-01", "2027-12-01", "2028-01-01"])
  })
})

describe("monthsEarlier / toUtcDate", () => {
  it("steps back whole months", () => {
    expect(monthsEarlier("2026-03-01", 1)).toBe("2026-02-01")
    expect(monthsEarlier("2026-03-01", 3)).toBe("2025-12-01")
    expect(monthsEarlier("2026-03-01", 0)).toBe("2026-03-01")
    expect(monthsEarlier("2026-03-01", 15)).toBe("2024-12-01")
  })
  it("makes midnight UTC", () => {
    expect(toUtcDate("2026-12-03").toISOString()).toBe("2026-12-03T00:00:00.000Z")
  })
})
