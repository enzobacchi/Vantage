import { describe, expect, it } from "vitest"

import { ago, count, day, gifts } from "./format"

const NOW = new Date("2026-12-05T15:00:00Z")
const MIN = 60_000
const HOUR = 3_600_000
const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString()

describe("count and gifts", () => {
  it("groups thousands", () => {
    expect(count(1240)).toBe("1,240")
    expect(count(999)).toBe("999")
    expect(count(1000)).toBe("1,000")
  })
  it("singular and plural", () => {
    expect(gifts(0)).toBe("0 gifts")
    expect(gifts(1)).toBe("1 gift")
    expect(gifts(12)).toBe("12 gifts")
    expect(gifts(1240)).toBe("1,240 gifts")
  })
})

describe("ago", () => {
  it("null and unparseable give null", () => {
    expect(ago(null, NOW, "UTC")).toBeNull()
    expect(ago("nope", NOW, "UTC")).toBeNull()
  })
  it("minutes", () => {
    expect(ago(at(0), NOW, "UTC")).toBe("just now")
    expect(ago(at(59_999), NOW, "UTC")).toBe("just now")
    expect(ago(at(MIN), NOW, "UTC")).toBe("1 minute ago")
    expect(ago(at(8 * MIN), NOW, "UTC")).toBe("8 minutes ago")
    expect(ago(at(59 * MIN), NOW, "UTC")).toBe("59 minutes ago")
  })
  it("a time in the future reads as just now", () => {
    expect(ago(new Date(NOW.getTime() + 5 * MIN).toISOString(), NOW, "UTC")).toBe("just now")
  })
  it("hours while under 24", () => {
    expect(ago(at(HOUR), NOW, "UTC")).toBe("1 hour ago")
    expect(ago(at(3 * HOUR), NOW, "UTC")).toBe("3 hours ago")
    expect(ago(at(24 * HOUR - 1), NOW, "UTC")).toBe("23 hours ago")
  })
  it("yesterday only for the previous local calendar day", () => {
    // 24h before 15:00 on Dec 5 is 15:00 on Dec 4.
    expect(ago(at(24 * HOUR), NOW, "UTC")).toBe("yesterday")
    // 40h before is 23:00 on Dec 3: two calendar days back.
    expect(ago(at(40 * HOUR), NOW, "UTC")).toBe("December 3")
    // 25h before 00:30 is 23:30 two days back.
    const early = new Date("2026-12-05T00:30:00Z")
    expect(ago(new Date(early.getTime() - 25 * HOUR).toISOString(), early, "UTC")).toBe("December 3")
  })
  it("uses the time zone for the calendar day", () => {
    // Dec 4 02:00Z is Dec 3 18:00 in Los Angeles; now is Dec 5 07:00 there.
    expect(ago("2026-12-04T02:00:00Z", NOW, "America/Los_Angeles")).toBe("December 3")
  })
  it("adds the year when it differs", () => {
    expect(ago("2025-11-12T10:00:00Z", NOW, "UTC")).toBe("November 12, 2025")
  })
})

describe("day", () => {
  it("omits this year", () => {
    expect(day("2026-12-02T10:00:00Z", NOW, "UTC")).toBe("December 2")
  })
  it("adds another year", () => {
    expect(day("2025-12-02T10:00:00Z", NOW, "UTC")).toBe("December 2, 2025")
  })
  it("reads the local date", () => {
    expect(day("2026-12-03T03:00:00Z", NOW, "America/Los_Angeles")).toBe("December 2")
  })
})
