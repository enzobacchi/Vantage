import { describe, expect, it } from "vitest"

import { buildPicture, otherCount, typedIn, windowStart } from "./arrivals"
import type { Arrivals } from "./types"

function arr(over: Partial<Record<"quickbooks" | "manual" | "voice" | "csv_import", { count: number; lastAddedAt: string | null }>> = {}, windowTotal = 0, allTimeTotal = 0): Arrivals {
  const none = { count: 0, lastAddedAt: null }
  return {
    windowTotal,
    allTimeTotal,
    bySource: { quickbooks: none, manual: none, voice: none, csv_import: none, ...over },
  }
}

describe("windowStart", () => {
  it("is local midnight six days before today (UTC)", () => {
    expect(windowStart("2026-12-05", "UTC").toISOString()).toBe("2026-11-29T00:00:00.000Z")
  })
  it("west of UTC (Los Angeles, UTC-8 in winter)", () => {
    expect(windowStart("2026-12-05", "America/Los_Angeles").toISOString()).toBe("2026-11-29T08:00:00.000Z")
  })
  it("east of UTC (Auckland, UTC+13 in December)", () => {
    expect(windowStart("2026-12-05", "Pacific/Auckland").toISOString()).toBe("2026-11-28T11:00:00.000Z")
  })
  it("crosses a month and a year", () => {
    expect(windowStart("2027-01-03", "UTC").toISOString()).toBe("2026-12-28T00:00:00.000Z")
  })
})

describe("counts", () => {
  it("typedIn is manual plus voice", () => {
    expect(typedIn(arr({ manual: { count: 2, lastAddedAt: null }, voice: { count: 3, lastAddedAt: null } }))).toBe(5)
  })
  it("otherCount is the remainder, never below 0", () => {
    const a = arr({ quickbooks: { count: 4, lastAddedAt: null }, manual: { count: 1, lastAddedAt: null } }, 8)
    expect(otherCount(a)).toBe(3)
    expect(otherCount({ ...a, windowTotal: 2 })).toBe(0)
  })
})

describe("buildPicture", () => {
  const off = { kind: "off" } as const
  const on = { kind: "on" } as const

  it("nothing connected and no gifts", () => {
    const p = buildPicture({ qb: off, lastSyncedAt: null, arrivals: arr() })
    expect(p.empty).toBe(true)
    expect(p.lanes).toEqual([{ kind: "quickbooks", state: off, lastSyncedAt: null, count: 0 }])
  })
  it("QuickBooks only", () => {
    const p = buildPicture({ qb: on, lastSyncedAt: "2026-12-05T11:00:00Z", arrivals: arr({ quickbooks: { count: 12, lastAddedAt: "2026-12-04T00:00:00Z" } }, 12, 300) })
    expect(p.empty).toBe(false)
    expect(p.lanes).toEqual([{ kind: "quickbooks", state: on, lastSyncedAt: "2026-12-05T11:00:00Z", count: 12 }])
  })
  it("counts unknown gives null and not empty", () => {
    const p = buildPicture({ qb: on, lastSyncedAt: null, arrivals: null })
    expect(p.empty).toBe(false)
    expect(p.lanes).toEqual([{ kind: "quickbooks", state: on, lastSyncedAt: null, count: null }])
  })
  it("hand and spreadsheet lanes appear once ever used", () => {
    const p = buildPicture({
      qb: off,
      lastSyncedAt: null,
      arrivals: arr(
        {
          manual: { count: 1, lastAddedAt: "2026-11-12T10:00:00Z" },
          voice: { count: 1, lastAddedAt: "2026-12-01T10:00:00Z" },
          csv_import: { count: 0, lastAddedAt: "2026-10-01T10:00:00Z" },
        },
        2,
        40
      ),
    })
    expect(p.lanes).toEqual([
      { kind: "quickbooks", state: off, lastSyncedAt: null, count: 0 },
      { kind: "hand", count: 2, lastAddedAt: "2026-12-01T10:00:00Z" },
      { kind: "spreadsheet", count: 0, lastAddedAt: "2026-10-01T10:00:00Z" },
    ])
  })
  it("voice alone makes the hand lane", () => {
    const p = buildPicture({ qb: off, lastSyncedAt: null, arrivals: arr({ voice: { count: 0, lastAddedAt: "2026-11-01T00:00:00Z" } }, 0, 1) })
    expect(p.lanes[1]).toEqual({ kind: "hand", count: 0, lastAddedAt: "2026-11-01T00:00:00Z" })
  })
  it("other lane only when the window has gifts the others do not explain", () => {
    const p = buildPicture({ qb: on, lastSyncedAt: null, arrivals: arr({ quickbooks: { count: 2, lastAddedAt: "2026-12-04T00:00:00Z" } }, 5, 5) })
    expect(p.lanes[p.lanes.length - 1]).toEqual({ kind: "other", count: 3 })
  })
})
