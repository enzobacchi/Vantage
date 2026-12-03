import { describe, expect, it } from "vitest"

import { DEFAULT_TOUCHPOINT_KINDS } from "@/lib/meter/rules"

import { readyDetail } from "./readiness"
import type { CycleTouchpoint, PersonMeter } from "./types"

const kinds = DEFAULT_TOUCHPOINT_KINDS

function meter(fill: number, capacity: number, cycleStartedAt: string | null = null): PersonMeter {
  return { fill, capacity, manual: false, cycleStartedAt }
}

function tp(createdAt: string, points: number, touchpointType: string | null, type = "meeting"): CycleTouchpoint {
  return { createdAt, points, type, touchpointType }
}

describe("readyDetail", () => {
  it("finds the touchpoint that filled the meter, counting carried points", () => {
    // carried = 95 - (10 + 50 + 15) = 20
    const d = readyDetail({
      meter: meter(95, 80, "2026-10-01T00:00:00Z"),
      touchpoints: [
        tp("2026-11-01T15:00:00Z", 10, "text", "note"),
        tp("2026-11-14T15:00:00Z", 50, "coffee"),
        tp("2026-11-20T15:00:00Z", 15, "call", "call"),
      ],
      kinds,
      timeZone: "UTC",
    })
    expect(d).toEqual({ filledOn: "2026-11-14", filledKindLabel: "Coffee or meal", touchpointsSince: 3, hadAsk: true })
  })

  it("finds it with nothing carried", () => {
    const d = readyDetail({
      meter: meter(80, 80),
      touchpoints: [
        tp("2026-11-01T15:00:00Z", 50, "coffee"),
        tp("2026-11-05T15:00:00Z", 15, "call", "call"),
        tp("2026-11-09T15:00:00Z", 15, "letter", "note"),
      ],
      kinds,
      timeZone: "UTC",
    })
    expect(d.filledOn).toBe("2026-11-09")
    expect(d.filledKindLabel).toBe("Handwritten note")
    expect(d.hadAsk).toBe(false)
  })

  it("counts the touchpoint that lands exactly on capacity", () => {
    const d = readyDetail({
      meter: meter(100, 100),
      touchpoints: [tp("2026-11-01T15:00:00Z", 50, "coffee"), tp("2026-11-02T15:00:00Z", 50, "visit")],
      kinds,
      timeZone: "UTC",
    })
    expect(d.filledOn).toBe("2026-11-02")
    expect(d.filledKindLabel).toBe("Visit")
  })

  it("sorts oldest first whatever the input order", () => {
    const d = readyDetail({
      meter: meter(100, 100),
      touchpoints: [tp("2026-11-09T15:00:00Z", 50, "visit"), tp("2026-11-01T15:00:00Z", 50, "coffee")],
      kinds,
      timeZone: "UTC",
    })
    expect(d.filledOn).toBe("2026-11-09")
    expect(d.filledKindLabel).toBe("Visit")
  })

  it("gives nulls when the carried points alone fill it", () => {
    // carried = 100 - 10 = 90 >= 80
    const d = readyDetail({
      meter: meter(100, 80, "2026-10-01T00:00:00Z"),
      touchpoints: [tp("2026-11-01T15:00:00Z", 10, "text", "note")],
      kinds,
      timeZone: "UTC",
    })
    expect(d).toEqual({ filledOn: null, filledKindLabel: null, touchpointsSince: 1, hadAsk: true })
  })

  it("gives nulls when the touchpoints never reach capacity", () => {
    const d = readyDetail({
      meter: meter(50, 80),
      touchpoints: [tp("2026-11-01T15:00:00Z", 50, "coffee")],
      kinds,
      timeZone: "UTC",
    })
    expect(d.filledOn).toBeNull()
    expect(d.filledKindLabel).toBeNull()
  })

  it("gives nulls and a zero count with no touchpoints", () => {
    const d = readyDetail({ meter: meter(80, 80, "2026-10-01T00:00:00Z"), touchpoints: [], kinds, timeZone: "UTC" })
    expect(d).toEqual({ filledOn: null, filledKindLabel: null, touchpointsSince: 0, hadAsk: true })
  })

  it("does not count tasks, bulk emails or receipts", () => {
    const d = readyDetail({
      meter: meter(100, 100),
      touchpoints: [
        tp("2026-11-01T15:00:00Z", 100, "coffee"),
        tp("2026-11-02T15:00:00Z", 0, "task", "task"),
        tp("2026-11-03T15:00:00Z", 0, null, "task"),
        tp("2026-11-04T15:00:00Z", 0, "bulk_email", "email"),
        tp("2026-11-05T15:00:00Z", 0, "receipt", "email"),
        tp("2026-11-06T15:00:00Z", 5, "email", "email"),
      ],
      kinds,
      timeZone: "UTC",
    })
    expect(d.touchpointsSince).toBe(2)
  })

  it("uses the local day of a late-evening instant", () => {
    const d = readyDetail({
      meter: meter(50, 50),
      touchpoints: [tp("2026-11-14T02:30:00Z", 50, "coffee")],
      kinds,
      timeZone: "America/New_York",
    })
    expect(d.filledOn).toBe("2026-11-13")
  })

  it("labels a touchpoint without a kind by its base type", () => {
    const d = readyDetail({
      meter: meter(15, 15),
      touchpoints: [tp("2026-11-14T15:00:00Z", 15, null, "call")],
      kinds,
      timeZone: "UTC",
    })
    expect(d.filledKindLabel).toBe("Call")
  })
})
