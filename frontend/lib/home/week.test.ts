import { describe, expect, it } from "vitest"

import {
  addDays,
  addMonths,
  daysBetween,
  groupTouchpointsByPerson,
  isValidTimeZone,
  latestLine,
  localDate,
  localHour,
  monthDay,
  monthName,
  monthYear,
  relativeDay,
  safeTimeZone,
  startOfLocalDayUtc,
  weekStart,
  weekdayName,
  type TouchpointRow,
} from "./week"

describe("time zones", () => {
  it("validates zones", () => {
    expect(isValidTimeZone("America/New_York")).toBe(true)
    expect(isValidTimeZone("Not/AZone")).toBe(false)
    expect(isValidTimeZone(42)).toBe(false)
    expect(isValidTimeZone(undefined)).toBe(false)
    expect(safeTimeZone("Asia/Kolkata")).toBe("Asia/Kolkata")
    expect(safeTimeZone("nope")).toBe("UTC")
    expect(safeTimeZone(null)).toBe("UTC")
  })

  it("finds the local date across day edges", () => {
    const instant = new Date("2026-12-02T03:30:00Z")
    expect(localDate(instant, "UTC")).toBe("2026-12-02")
    expect(localDate(instant, "America/New_York")).toBe("2026-12-01")
    expect(localDate(instant, "Asia/Kolkata")).toBe("2026-12-02")
    expect(localDate("2026-12-02T20:00:00Z", "Asia/Kolkata")).toBe("2026-12-03")
  })

  it("finds the local hour, midnight as 0", () => {
    expect(localHour(new Date("2026-12-02T03:30:00Z"), "America/New_York")).toBe(22)
    expect(localHour(new Date("2026-12-02T05:00:00Z"), "America/New_York")).toBe(0)
    expect(localHour(new Date("2026-12-02T12:00:00Z"), "UTC")).toBe(12)
  })

  it("finds the start of a local day, across DST", () => {
    expect(startOfLocalDayUtc("2026-12-02", "UTC").toISOString()).toBe("2026-12-02T00:00:00.000Z")
    expect(startOfLocalDayUtc("2026-12-02", "Asia/Kolkata").toISOString()).toBe("2026-12-01T18:30:00.000Z")
    expect(startOfLocalDayUtc("2026-03-08", "America/New_York").toISOString()).toBe("2026-03-08T05:00:00.000Z")
    expect(startOfLocalDayUtc("2026-03-09", "America/New_York").toISOString()).toBe("2026-03-09T04:00:00.000Z")
    expect(startOfLocalDayUtc("2026-11-01", "America/New_York").toISOString()).toBe("2026-11-01T04:00:00.000Z")
    expect(startOfLocalDayUtc("2026-11-02", "America/New_York").toISOString()).toBe("2026-11-02T05:00:00.000Z")
  })
})

describe("date arithmetic", () => {
  it("adds days across month, year and DST boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09")
  })

  it("adds months, clamping the day", () => {
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28")
    expect(addMonths("2028-03-31", -1)).toBe("2028-02-29")
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15")
    expect(addMonths("2026-01-15", -1)).toBe("2025-12-15")
    expect(addMonths("2026-12-02", -36)).toBe("2023-12-02")
  })

  it("counts days between", () => {
    expect(daysBetween("2026-11-20", "2026-12-02")).toBe(12)
    expect(daysBetween("2026-12-02", "2026-12-02")).toBe(0)
    expect(daysBetween("2026-12-02", "2026-12-01")).toBe(-1)
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2)
  })

  it("finds the Monday on or before", () => {
    expect(weekStart("2026-11-30")).toBe("2026-11-30") // Monday
    expect(weekStart("2026-12-02")).toBe("2026-11-30") // Wednesday
    expect(weekStart("2026-12-06")).toBe("2026-11-30") // Sunday
    expect(weekStart("2026-12-07")).toBe("2026-12-07")
  })
})

describe("names", () => {
  it("names weekdays and months in English", () => {
    expect(weekdayName("2026-12-02")).toBe("Wednesday")
    expect(weekdayName("2026-11-29")).toBe("Sunday")
    expect(monthName("2026-12-02")).toBe("December")
    expect(monthYear("2025-12-31")).toBe("December 2025")
    expect(monthDay("2026-11-20")).toBe("November 20")
    expect(monthDay("2026-01-05")).toBe("January 5")
  })

  it("describes a day relative to today", () => {
    const today = "2026-12-02"
    expect(relativeDay("2026-12-02", today)).toBe("today")
    expect(relativeDay("2026-12-01", today)).toBe("yesterday")
    expect(relativeDay("2026-11-30", today)).toBe("Monday")
    expect(relativeDay("2026-11-26", today)).toBe("Thursday")
    expect(relativeDay("2026-11-25", today)).toBe("November 25")
  })
})

describe("touchpoint grouping", () => {
  const opts = { today: "2026-12-02", timeZone: "UTC" }
  const row = (createdBy: string | null, createdAt: string, kindLabel: string, donorName: string | null): TouchpointRow => ({
    createdBy,
    createdAt,
    kindLabel,
    donorName,
  })

  it("ignores rows with no author", () => {
    expect(groupTouchpointsByPerson([row(null, "2026-12-02T10:00:00Z", "call", "A")], {}, opts)).toEqual([])
  })

  it("groups per user, picks the latest, names unknown users, sorts by count then name", () => {
    const rows = [
      row("u1", "2026-12-01T10:00:00Z", "call", "John Whitaker"),
      row("u1", "2026-12-02T09:00:00Z", "coffee", "Ruth Okafor"),
      row("u2", "2026-11-30T09:00:00Z", "call", "John Whitaker"),
      row("u3", "2026-12-02T08:00:00Z", "text", null),
      row("u2", "2026-11-29T09:00:00Z", "visit", "X"),
      row("u1", "2026-11-28T09:00:00Z", "note", "Y"),
    ]
    const panels = groupTouchpointsByPerson(rows, { u1: "Zed", u2: "Amy" }, opts)
    expect(panels).toEqual([
      { userId: "u1", name: "Zed", count: 3, latest: { kindLabel: "coffee", donorName: "Ruth Okafor", when: "today" } },
      { userId: "u2", name: "Amy", count: 2, latest: { kindLabel: "call", donorName: "John Whitaker", when: "Monday" } },
      { userId: "u3", name: "A teammate", count: 1, latest: { kindLabel: "text", donorName: null, when: "today" } },
    ])
  })

  it("breaks count ties by name and uses the zone for the day", () => {
    const rows = [
      row("a", "2026-12-02T03:00:00Z", "call", "D"),
      row("b", "2026-12-02T03:00:00Z", "call", "D"),
    ]
    const panels = groupTouchpointsByPerson(rows, { a: "Zoe", b: "Abe" }, { today: "2026-12-02", timeZone: "America/New_York" })
    expect(panels.map((p) => p.name)).toEqual(["Abe", "Zoe"])
    expect(panels[0].latest.when).toBe("yesterday")
  })

  it("writes the latest line", () => {
    expect(latestLine({ kindLabel: "call", donorName: "John Whitaker", when: "Tuesday" })).toBe(
      "Call with John Whitaker, Tuesday"
    )
    expect(latestLine({ kindLabel: "coffee", donorName: "Ruth Okafor", when: "today" })).toBe(
      "Coffee with Ruth Okafor, today"
    )
    expect(latestLine({ kindLabel: "text", donorName: null, when: "yesterday" })).toBe("Text, yesterday")
  })
})
