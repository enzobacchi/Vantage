import { describe, expect, it } from "vitest"

import { buildPacing, compareMetric, pacingWindow, summariseMetrics, type MonthlyRow } from "./pacing"

const day = (iso: string) => new Date(`${iso}T12:00:00Z`)
const row = (month: string, total: number, gifts = 1): MonthlyRow => ({ month, total, gifts })

describe("pacingWindow", () => {
  it("covers three calendar years to date when the fiscal year starts in January", () => {
    expect(pacingWindow(day("2026-11-29"), 1)).toEqual({
      fiscalYears: [2024, 2025, 2026],
      start: "2024-01-01",
      end: "2026-11-29",
      thisYear: { start: "2026-01-01", end: "2026-11-29" },
      lastYearToDate: { start: "2025-01-01", end: "2025-11-29" },
    })
  })

  it("follows a July fiscal year, before and after the turn of the calendar year", () => {
    expect(pacingWindow(day("2026-11-29"), 7)).toMatchObject({
      fiscalYears: [2024, 2025, 2026],
      start: "2024-07-01",
      thisYear: { start: "2026-07-01", end: "2026-11-29" },
      lastYearToDate: { start: "2025-07-01", end: "2025-11-29" },
    })
    expect(pacingWindow(day("2027-02-10"), 7)).toMatchObject({
      fiscalYears: [2024, 2025, 2026],
      thisYear: { start: "2026-07-01", end: "2027-02-10" },
      lastYearToDate: { start: "2025-07-01", end: "2026-02-10" },
    })
  })

  it("compares a leap day with 28 February the year before", () => {
    expect(pacingWindow(day("2028-02-29"), 1).lastYearToDate).toEqual({ start: "2027-01-01", end: "2027-02-28" })
  })
})

describe("buildPacing", () => {
  const rows = [
    row("2024-01-01", 100),
    row("2024-12-01", 50),
    row("2025-01-01", 200, 2),
    row("2025-03-01", 300),
    row("2025-12-01", 500),
    row("2026-01-01", 400),
    row("2026-03-01", 100),
  ]

  it("adds each fiscal year up month by month", () => {
    const p = buildPacing(rows, day("2026-03-15"), 1)
    expect(p.years.map((y) => y.label)).toEqual(["2024", "2025", "2026"])
    expect(p.months.map((m) => m.label)).toEqual([
      "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ])
    expect(p.months[0].cumulative).toEqual([100, 200, 400])
    expect(p.months[1].cumulative).toEqual([100, 200, 400])
    expect(p.months[2].cumulative).toEqual([100, 500, 500])
    expect(p.months[11].cumulative).toEqual([150, 1000, null])
  })

  it("stops the current year at the current month instead of drawing a flat line into the future", () => {
    const p = buildPacing(rows, day("2026-03-15"), 1)
    expect(p.months[2].monthly).toEqual([0, 300, 100])
    expect(p.months[3].cumulative[2]).toBeNull()
    expect(p.months[3].monthly).toEqual([0, 0, null])
    expect(p.currentMonthIndex).toBe(2)
  })

  it("gives each year its total so far and its full-year total", () => {
    const p = buildPacing(rows, day("2026-03-15"), 1)
    expect(p.years.map((y) => y.total)).toEqual([150, 1000, 500])
    expect(p.years.map((y) => y.gifts)).toEqual([2, 4, 2])
  })

  it("orders months from the start of a non-January fiscal year and labels the year by both calendar years", () => {
    const fiscal = [row("2025-07-01", 10), row("2026-06-01", 20), row("2026-07-01", 30), row("2026-11-01", 5)]
    const p = buildPacing(fiscal, day("2026-11-29"), 7)
    expect(p.years.map((y) => y.label)).toEqual(["FY 2024–25", "FY 2025–26", "FY 2026–27"])
    expect(p.months[0].label).toBe("Jul")
    expect(p.months[11].label).toBe("Jun")
    expect(p.months[0].cumulative).toEqual([0, 10, 30])
    expect(p.months[4].cumulative).toEqual([0, 10, 35])
    expect(p.months[11].cumulative).toEqual([0, 30, null])
    expect(p.currentMonthIndex).toBe(4)
  })

  it("ignores rows outside the three years and rows it cannot read", () => {
    const p = buildPacing(
      [row("2023-12-01", 999), row("not-a-date", 5), row("2027-01-01", 7), row("2026-01-01", 1)],
      day("2026-02-01"),
      1
    )
    expect(p.years.map((y) => y.total)).toEqual([0, 0, 1])
  })
})

describe("metrics", () => {
  it("reports the change against last year, and no change when there is nothing to compare with", () => {
    expect(compareMetric(110, 100)).toEqual({ value: 110, previous: 100, changePct: 10 })
    expect(compareMetric(50, 100).changePct).toBe(-50)
    expect(compareMetric(50, 0).changePct).toBeNull()
    expect(compareMetric(0, 0).changePct).toBeNull()
  })

  it("derives gifts per donor and the average gift, safely when there are no donors or gifts", () => {
    const now = { total: 9000, gifts: 30, donors: 20, donorGifts: 30, median: 100 }
    const then = { total: 4000, gifts: 20, donors: 10, donorGifts: 20, median: 80 }
    expect(summariseMetrics(now, then)).toEqual({
      raised: { value: 9000, previous: 4000, changePct: 125 },
      donors: { value: 20, previous: 10, changePct: 100 },
      giftsPerDonor: { value: 1.5, previous: 2, changePct: -25 },
      averageGift: { value: 300, previous: 200, changePct: 50 },
      medianGift: { value: 100, previous: 80, changePct: 25 },
    })
    // Gifts with no donor attached count towards the average, not towards gifts per donor.
    const anonymous = { total: 1000, gifts: 10, donors: 3, donorGifts: 6, median: 100 }
    expect(summariseMetrics(anonymous, anonymous)).toMatchObject({
      giftsPerDonor: { value: 2 },
      averageGift: { value: 100 },
    })
    const empty = { total: 0, gifts: 0, donors: 0, donorGifts: 0, median: 0 }
    expect(summariseMetrics(empty, empty).giftsPerDonor).toEqual({ value: 0, previous: 0, changePct: null })
  })
})
