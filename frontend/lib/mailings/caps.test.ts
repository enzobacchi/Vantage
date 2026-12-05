import { describe, expect, it } from "vitest"

import {
  BATCH_SIZE,
  capSentence,
  MAX_ORG_EMAILS_PER_MONTH,
  MAX_RECIPIENTS_PER_MAILING,
  monthlyRoom,
  monthSentence,
  monthStartUtc,
} from "./caps"

describe("constants", () => {
  it("pins the caps", () => {
    expect(MAX_RECIPIENTS_PER_MAILING).toBe(5000)
    expect(MAX_ORG_EMAILS_PER_MONTH).toBe(15000)
    expect(BATCH_SIZE).toBe(100)
  })
})

describe("monthStartUtc", () => {
  it("is the first instant of the UTC month", () => {
    expect(monthStartUtc(new Date("2026-12-04T15:30:00Z"))).toBe("2026-12-01T00:00:00.000Z")
    expect(monthStartUtc(new Date("2026-01-31T23:59:59.999Z"))).toBe("2026-01-01T00:00:00.000Z")
  })
  it("uses UTC, not the local zone", () => {
    expect(monthStartUtc(new Date("2026-03-01T00:00:00Z"))).toBe("2026-03-01T00:00:00.000Z")
    expect(monthStartUtc(new Date("2026-02-28T23:59:59Z"))).toBe("2026-02-01T00:00:00.000Z")
  })
})

describe("monthlyRoom", () => {
  it("says whether the wanted number fits", () => {
    expect(monthlyRoom(0, 15000)).toEqual({ ok: true, remaining: 15000 })
    expect(monthlyRoom(14800, 200)).toEqual({ ok: true, remaining: 200 })
    expect(monthlyRoom(14800, 201)).toEqual({ ok: false, remaining: 200 })
  })
  it("never reports negative room", () => {
    expect(monthlyRoom(16000, 1)).toEqual({ ok: false, remaining: 0 })
  })
})

describe("capSentence", () => {
  it("speaks only when over the cap", () => {
    expect(capSentence({ count: 5000 })).toBeNull()
    expect(capSentence({ count: 6214 })).toBe("A group email can go to 5,000 people at most. This group has 6,214.")
  })
})

describe("monthSentence", () => {
  it("speaks only when over", () => {
    expect(monthSentence(14800, 200)).toBeNull()
    expect(monthSentence(14800, 201)).toBe(
      "Your organisation has sent 14,800 of 15,000 group emails this month, so this one cannot go until next month.",
    )
  })
})
