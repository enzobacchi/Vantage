import { describe, expect, it } from "vitest"

import { msUntilSafeToResend, SETTLE_MS, splitIntoBatches } from "./batches"

describe("splitIntoBatches", () => {
  it("keeps every row, in order", () => {
    const rows = Array.from({ length: 1205 }, (_, i) => ({ row: i + 2, name: `Person ${i}` }))
    const batches = splitIntoBatches(rows, 500, 400_000)
    expect(batches.map((b) => b.length)).toEqual([500, 500, 205])
    expect(batches.flat()).toEqual(rows)
  })

  it("starts a new batch before the size limit is passed, counting bytes not characters", () => {
    const rows = Array.from({ length: 10 }, () => ({ note: "é".repeat(100) }))
    const batches = splitIntoBatches(rows, 500, 700)
    expect(batches.map((b) => b.length)).toEqual([3, 3, 3, 1])
  })

  it("sends a single oversized row on its own rather than drop it", () => {
    const rows = [{ note: "a" }, { note: "b".repeat(2000) }, { note: "c" }]
    expect(splitIntoBatches(rows, 500, 100).map((b) => b.length)).toEqual([1, 1, 1])
  })

  it("answers no batches for no rows", () => {
    expect(splitIntoBatches([], 500, 400_000)).toEqual([])
  })
})

describe("msUntilSafeToResend", () => {
  const started = 1_000_000

  it("waits out the rest of a minute from when the lost request was sent", () => {
    expect(SETTLE_MS).toBe(60_000)
    expect(msUntilSafeToResend(started, started + 2_000)).toBe(58_000)
  })

  it("does not wait once the minute has passed", () => {
    expect(msUntilSafeToResend(started, started + 60_000)).toBe(0)
    expect(msUntilSafeToResend(started, started + 5 * 60_000)).toBe(0)
  })

  it("does not wait when no request was lost", () => {
    expect(msUntilSafeToResend(null, started)).toBe(0)
  })

  it("never waits longer than the minute, whatever the clock says", () => {
    expect(msUntilSafeToResend(started, started - 10 * 60_000)).toBe(60_000)
  })
})
