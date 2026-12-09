import { describe, expect, it } from "vitest"

import {
  BATCH_SIZE,
  capSentence,
  mailingLimitsFor,
  MAX_ORG_EMAILS_PER_MONTH,
  MAX_RECIPIENTS_PER_MAILING,
  monthlyRoom,
  monthSentence,
  monthStartUtc,
  PAID_LIMITS,
  queueOutcome,
  TRIAL_LIMITS,
  trialAllowanceSentence,
} from "./caps"

describe("constants", () => {
  it("pins the caps", () => {
    expect(MAX_RECIPIENTS_PER_MAILING).toBe(5000)
    expect(MAX_ORG_EMAILS_PER_MONTH).toBe(15000)
    expect(BATCH_SIZE).toBe(100)
  })
  it("pins the paid and free-trial limits", () => {
    expect(PAID_LIMITS).toEqual({ perEmail: 5000, perMonth: 15000, trial: false })
    expect(TRIAL_LIMITS).toEqual({ perEmail: 50, perMonth: 100, trial: true })
  })
})

describe("mailingLimitsFor", () => {
  it("gives the free trial its small limits", () => {
    expect(mailingLimitsFor("trial")).toBe(TRIAL_LIMITS)
  })
  it("gives every chosen plan the full limits, a Stripe trial with a card included", () => {
    // A Stripe trial stores the plan picked at checkout, never "trial".
    for (const plan of ["essentials", "growth", "pro", "enterprise"] as const) {
      expect(mailingLimitsFor(plan)).toBe(PAID_LIMITS)
    }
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
    expect(monthlyRoom(0, 15000, PAID_LIMITS)).toEqual({ ok: true, remaining: 15000 })
    expect(monthlyRoom(14800, 200, PAID_LIMITS)).toEqual({ ok: true, remaining: 200 })
    expect(monthlyRoom(14800, 201, PAID_LIMITS)).toEqual({ ok: false, remaining: 200 })
  })
  it("never reports negative room", () => {
    expect(monthlyRoom(16000, 1, PAID_LIMITS)).toEqual({ ok: false, remaining: 0 })
    expect(monthlyRoom(140, 1, TRIAL_LIMITS)).toEqual({ ok: false, remaining: 0 })
  })
  it("counts against the free trial's 100", () => {
    expect(monthlyRoom(0, 50, TRIAL_LIMITS)).toEqual({ ok: true, remaining: 100 })
    expect(monthlyRoom(50, 50, TRIAL_LIMITS)).toEqual({ ok: true, remaining: 50 })
    expect(monthlyRoom(63, 38, TRIAL_LIMITS)).toEqual({ ok: false, remaining: 37 })
    expect(monthlyRoom(100, 1, TRIAL_LIMITS)).toEqual({ ok: false, remaining: 0 })
  })
})

describe("capSentence", () => {
  it("speaks only when over the cap", () => {
    expect(capSentence({ count: 5000, limits: PAID_LIMITS })).toBeNull()
    expect(capSentence({ count: 6214, limits: PAID_LIMITS })).toBe(
      "A group email can go to 5,000 people at most. This group has 6,214.",
    )
  })
  it("names the free trial and how to lift it", () => {
    expect(capSentence({ count: 50, limits: TRIAL_LIMITS })).toBeNull()
    expect(capSentence({ count: 120, limits: TRIAL_LIMITS })).toBe(
      "On the free trial a group email can go to 50 people at most. This group has 120. Choose a plan to lift the limit.",
    )
  })
})

describe("monthSentence", () => {
  it("speaks only when over", () => {
    expect(monthSentence(14800, 200, PAID_LIMITS)).toBeNull()
    expect(monthSentence(14800, 201, PAID_LIMITS)).toBe(
      "Your organisation has sent 14,800 of 15,000 group emails this month, so this one cannot go until next month.",
    )
  })
  it("says how many the free trial has left", () => {
    expect(monthSentence(63, 37, TRIAL_LIMITS)).toBeNull()
    expect(monthSentence(63, 40, TRIAL_LIMITS)).toBe(
      "Your free trial has 37 of 100 group emails left this month, and this one would go to 40 people. Choose a plan to lift the limit.",
    )
    expect(monthSentence(99, 2, TRIAL_LIMITS)).toBe(
      "Your free trial has 1 of 100 group emails left this month, and this one would go to 2 people. Choose a plan to lift the limit.",
    )
  })
  it("says plainly when the free trial has none left", () => {
    expect(monthSentence(100, 1, TRIAL_LIMITS)).toBe(
      "Your free trial has used all 100 group emails for this month. Choose a plan to lift the limit.",
    )
    expect(monthSentence(130, 5, TRIAL_LIMITS)).toBe(
      "Your free trial has used all 100 group emails for this month. Choose a plan to lift the limit.",
    )
  })
})

describe("trialAllowanceSentence", () => {
  it("is silent on a paid plan", () => {
    expect(trialAllowanceSentence(0, PAID_LIMITS)).toBeNull()
  })
  it("states the free trial's limits and what is left", () => {
    expect(trialAllowanceSentence(37, TRIAL_LIMITS)).toBe(
      "Free trial: up to 50 people an email, 63 of 100 group emails left this month.",
    )
    expect(trialAllowanceSentence(150, TRIAL_LIMITS)).toBe(
      "Free trial: up to 50 people an email, 0 of 100 group emails left this month.",
    )
  })
})

describe("queueOutcome", () => {
  it("reads the database's answer to queueing", () => {
    expect(queueOutcome(250)).toEqual({ kind: "queued", total: 250 })
    expect(queueOutcome(1)).toEqual({ kind: "queued", total: 1 })
    expect(queueOutcome(0)).toEqual({ kind: "empty" })
    expect(queueOutcome(-1)).toEqual({ kind: "not_draft" })
    expect(queueOutcome(-2)).toEqual({ kind: "changed" })
    expect(queueOutcome(-3)).toEqual({ kind: "over_month" })
    expect(queueOutcome(-4)).toEqual({ kind: "over_cap" })
  })
  it("treats anything else as a failure, never as sent", () => {
    for (const odd of [-5, Number.NaN, 1.5, Number.POSITIVE_INFINITY]) {
      expect(queueOutcome(odd)).toEqual({ kind: "unknown" })
    }
  })
})
