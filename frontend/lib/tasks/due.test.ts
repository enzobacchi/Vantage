import { describe, expect, it } from "vitest"

import { buildFollowUps } from "@/lib/donor-profile/timeline"
import type { InteractionInput } from "@/lib/donor-profile/types"

import { dueDay, dueLabel, dueState, isDue } from "./due"

describe("dueDay", () => {
  it("reads local midnight in Los Angeles", () => {
    // 2026-12-10 08:00Z is 00:00 PST on the 10th
    expect(dueDay("2026-12-10T07:59:59.000Z", "America/Los_Angeles")).toBe("2026-12-09")
    expect(dueDay("2026-12-10T08:00:00.000Z", "America/Los_Angeles")).toBe("2026-12-10")
  })
  it("reads local midnight in New York", () => {
    expect(dueDay("2026-12-10T04:59:59.000Z", "America/New_York")).toBe("2026-12-09")
    expect(dueDay("2026-12-10T05:00:00.000Z", "America/New_York")).toBe("2026-12-10")
  })
  it("reads local midnight in UTC", () => {
    expect(dueDay("2026-12-09T23:59:59.000Z", "UTC")).toBe("2026-12-09")
    expect(dueDay("2026-12-10T00:00:00.000Z", "UTC")).toBe("2026-12-10")
  })
  it("reads local midnight in Auckland (UTC+13 in December)", () => {
    expect(dueDay("2026-12-09T10:59:59.000Z", "Pacific/Auckland")).toBe("2026-12-09")
    expect(dueDay("2026-12-09T11:00:00.000Z", "Pacific/Auckland")).toBe("2026-12-10")
  })
  it("keeps a task stored at noon UTC on the same day in every US zone", () => {
    for (const tz of [
      "America/New_York",
      "America/Chicago",
      "America/Denver",
      "America/Phoenix",
      "America/Los_Angeles",
      "America/Anchorage",
      "Pacific/Honolulu",
    ]) {
      expect(dueDay("2026-03-08T12:00:00.000Z", tz)).toBe("2026-03-08")
      expect(dueDay("2026-11-01T12:00:00.000Z", tz)).toBe("2026-11-01")
    }
  })
  it("handles the spring-forward day (2026-03-08)", () => {
    // New York jumps at 07:00Z
    expect(dueDay("2026-03-08T04:59:59.000Z", "America/New_York")).toBe("2026-03-07")
    expect(dueDay("2026-03-08T05:00:00.000Z", "America/New_York")).toBe("2026-03-08")
    expect(dueDay("2026-03-09T03:59:59.000Z", "America/New_York")).toBe("2026-03-08")
    expect(dueDay("2026-03-09T04:00:00.000Z", "America/New_York")).toBe("2026-03-09")
  })
  it("handles the fall-back day (2026-11-01)", () => {
    expect(dueDay("2026-11-01T03:59:59.000Z", "America/New_York")).toBe("2026-10-31")
    expect(dueDay("2026-11-01T04:00:00.000Z", "America/New_York")).toBe("2026-11-01")
    expect(dueDay("2026-11-02T04:59:59.000Z", "America/New_York")).toBe("2026-11-01")
    expect(dueDay("2026-11-02T05:00:00.000Z", "America/New_York")).toBe("2026-11-02")
  })
  it("crosses the year boundary", () => {
    expect(dueDay("2027-01-01T02:00:00.000Z", "America/Los_Angeles")).toBe("2026-12-31")
    expect(dueDay("2026-12-31T23:00:00.000Z", "Pacific/Auckland")).toBe("2027-01-01")
  })
  it("returns null when it cannot be read", () => {
    expect(dueDay(null, "UTC")).toBeNull()
    expect(dueDay(undefined, "UTC")).toBeNull()
    expect(dueDay("", "UTC")).toBeNull()
    expect(dueDay("   ", "UTC")).toBeNull()
    expect(dueDay("not a date", "UTC")).toBeNull()
  })
})

describe("dueState and isDue", () => {
  const today = "2026-12-06"
  it("classifies each branch", () => {
    expect(dueState("2026-12-05", today)).toBe("overdue")
    expect(dueState("2025-12-31", today)).toBe("overdue")
    expect(dueState("2026-12-06", today)).toBe("today")
    expect(dueState("2026-12-07", today)).toBe("upcoming")
    expect(dueState("2027-01-01", today)).toBe("upcoming")
  })
  it("counts today and earlier as due", () => {
    expect(isDue("2026-12-05", today)).toBe(true)
    expect(isDue("2026-12-06", today)).toBe(true)
    expect(isDue("2026-12-07", today)).toBe(false)
  })
})

describe("dueLabel", () => {
  const today = "2026-12-06"
  it("words each case", () => {
    expect(dueLabel("2026-12-06", today)).toBe("Due today")
    expect(dueLabel("2026-12-07", today)).toBe("Due tomorrow")
    expect(dueLabel("2026-12-12", today)).toBe("Due December 12")
    expect(dueLabel("2026-12-05", today)).toBe("Due yesterday")
    expect(dueLabel("2026-11-04", today)).toBe("Was due November 4")
  })
  it("adds the year when it is not this year", () => {
    expect(dueLabel("2025-11-04", today)).toBe("Was due November 4, 2025")
    expect(dueLabel("2027-02-01", today)).toBe("Due February 1, 2027")
  })
  it("handles the year boundary for tomorrow", () => {
    expect(dueLabel("2027-01-01", "2026-12-31")).toBe("Due tomorrow")
  })
})

describe("agreement with the donor profile", () => {
  const task = (id: string, date: string): InteractionInput => ({
    id,
    type: "task",
    touchpointType: null,
    subject: "Call back",
    content: null,
    date,
    status: "pending",
    points: 0,
    createdBy: null,
  })

  const cases: Array<[string, string, string]> = [
    ["2026-12-06T12:00:00.000Z", "America/Los_Angeles", "2026-12-06"],
    ["2026-12-05T12:00:00.000Z", "America/New_York", "2026-12-06"],
    ["2026-12-07T12:00:00.000Z", "America/New_York", "2026-12-06"],
    ["2026-12-12T12:00:00.000Z", "UTC", "2026-12-06"],
    ["2025-11-04T12:00:00.000Z", "America/Chicago", "2026-12-06"],
    ["2026-11-04T12:00:00.000Z", "America/Chicago", "2026-12-06"],
    ["2027-02-01T12:00:00.000Z", "Pacific/Auckland", "2026-12-06"],
    ["2026-12-06T07:59:59.000Z", "America/Los_Angeles", "2026-12-06"],
    ["2026-12-06T08:00:00.000Z", "America/Los_Angeles", "2026-12-06"],
    ["2026-12-09T11:00:00.000Z", "Pacific/Auckland", "2026-12-10"],
    ["2027-01-01T02:00:00.000Z", "America/Los_Angeles", "2026-12-31"],
    ["2026-12-31T23:00:00.000Z", "UTC", "2027-01-01"],
    ["2026-03-08T12:00:00.000Z", "America/Denver", "2026-03-08"],
    ["2026-11-01T12:00:00.000Z", "America/New_York", "2026-11-02"],
    ["2026-12-05T00:00:00.000Z", "UTC", "2026-12-06"],
  ]

  it.each(cases)("%s in %s on %s", (instant, tz, today) => {
    const [followUp] = buildFollowUps([task("t1", instant)], { today, timeZone: tz })
    const day = dueDay(instant, tz)
    expect(followUp).toBeDefined()
    expect(day).not.toBeNull()
    expect(followUp.dueDate).toBe(day)
    expect(followUp.overdue).toBe(dueState(followUp.dueDate, today) === "overdue")
    expect(followUp.dueLabel).toBe(dueLabel(followUp.dueDate, today))
  })
})
