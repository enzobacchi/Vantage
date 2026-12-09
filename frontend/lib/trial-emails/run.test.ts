import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/subscription", () => ({
  PLANS: { growth: { name: "Growth" }, essentials: { name: "Starter" } },
  billingPageUrl: (appUrl: string) => `${appUrl}/settings?tab=billing`,
}))

import {
  STAGE_STAMP,
  runTrialEmails,
  stageWindow,
  thankNewCustomer,
  type DueTrial,
  type Owner,
  type StampColumn,
  type TrialEmailDeps,
  type TrialStage,
} from "./run"

const NOW = new Date("2027-01-10T14:00:00Z")
const DAY = 86_400_000
const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString()

const OWNER: Owner = { email: "ruth@grace.org", fullName: "Ruth Ames", billingInterval: null }

/** A small in-memory stand-in for the subscriptions table and the mail service. */
function fakeWorld(trials: Array<DueTrial & { stamps?: Partial<Record<StampColumn, string>> }>, opts: { failSendTo?: string; owner?: Owner | null } = {}) {
  const stamps = new Map(trials.map((t) => [t.id, { ...(t.stamps ?? {}) } as Partial<Record<StampColumn, string>>]))
  const sent: Array<{ to: string; subject: string; from: string; text?: string }> = []
  const deps: TrialEmailDeps = {
    now: NOW,
    env: { FOUNDER_EMAIL_FROM: "Enzo <enzo@vantagedonorai.com>", FOUNDER_BOOKING_URL: "https://calendar.app.google/x", NEXT_PUBLIC_APP_URL: "https://app.example.test" },
    findOwner: async () => (opts.owner === undefined ? OWNER : opts.owner),
    findDue: async (stage: TrialStage, window) =>
      trials.filter(
        (t) => !stamps.get(t.id)?.[STAGE_STAMP[stage]] && t.trialEndsAt > window.after && t.trialEndsAt <= window.until
      ),
    claim: async (id, column) => {
      const row = stamps.get(id)!
      if (row[column]) return false
      row[column] = NOW.toISOString()
      return true
    },
    release: async (id, column) => {
      delete stamps.get(id)![column]
    },
    send: async (m) => {
      if (opts.failSendTo && m.to === opts.failSendTo) throw new Error("mail service refused")
      sent.push(m)
    },
  }
  return { deps, sent, stamps }
}

describe("stageWindow", () => {
  it("covers a week left, two days left and just ended without overlap", () => {
    expect(stageWindow("week_left", NOW)).toEqual({ after: at(5.5), until: at(7.5) })
    expect(stageWindow("two_days_left", NOW)).toEqual({ after: at(0), until: at(2.5) })
    expect(stageWindow("ended", NOW)).toEqual({ after: at(-3), until: at(0) })
  })
})

describe("runTrialEmails", () => {
  it("sends each trial the email for where it stands, from Enzo, and stamps it", async () => {
    const { deps, sent, stamps } = fakeWorld([
      { id: "a", orgId: "o1", trialEndsAt: at(7) },
      { id: "b", orgId: "o2", trialEndsAt: at(2) },
      { id: "c", orgId: "o3", trialEndsAt: at(-0.5) },
      { id: "d", orgId: "o4", trialEndsAt: at(-10) },
      { id: "e", orgId: "o5", trialEndsAt: at(12) },
    ])
    const summary = await runTrialEmails(deps)
    expect(summary).toMatchObject({ sent: 3, failed: 0, skipped: 0 })
    expect(sent.map((m) => m.subject)).toEqual([
      "Your Vantage trial ends in 7 days",
      "Your Vantage trial ends in 2 days",
      "Your Vantage trial has ended",
    ])
    expect(sent.every((m) => m.from === "Enzo <enzo@vantagedonorai.com>")).toBe(true)
    expect(stamps.get("a")?.trial_reminder_sent_at).toBeTruthy()
    expect(stamps.get("b")?.trial_ending_soon_sent_at).toBeTruthy()
    expect(stamps.get("c")?.trial_ended_sent_at).toBeTruthy()
    expect(stamps.get("d")).toEqual({})
  })

  it("never sends the same email twice, even when run again", async () => {
    const { deps, sent } = fakeWorld([{ id: "a", orgId: "o1", trialEndsAt: at(2) }])
    await runTrialEmails(deps)
    await runTrialEmails(deps)
    expect(sent).toHaveLength(1)
  })

  it("sends nothing a stamp already covers", async () => {
    const { deps, sent } = fakeWorld([
      { id: "a", orgId: "o1", trialEndsAt: at(6), stamps: { trial_reminder_sent_at: at(-1) } },
    ])
    await runTrialEmails(deps)
    expect(sent).toHaveLength(0)
  })

  it("clears the stamp when the send fails, so tomorrow's run tries again", async () => {
    const { deps, sent, stamps } = fakeWorld([{ id: "a", orgId: "o1", trialEndsAt: at(2) }], {
      failSendTo: OWNER.email,
    })
    const summary = await runTrialEmails(deps)
    expect(summary.failed).toBe(1)
    expect(summary.errors[0]).toContain("mail service refused")
    expect(stamps.get("a")?.trial_ending_soon_sent_at).toBeUndefined()
    expect(sent).toHaveLength(0)
  })

  it("clears the stamp when the organisation has no owner to write to", async () => {
    const { deps, stamps } = fakeWorld([{ id: "a", orgId: "o1", trialEndsAt: at(2) }], { owner: null })
    const summary = await runTrialEmails(deps)
    expect(summary.failed).toBe(1)
    expect(stamps.get("a")?.trial_ending_soon_sent_at).toBeUndefined()
  })

  it("skips test logins but keeps them stamped", async () => {
    const { deps, sent, stamps } = fakeWorld([{ id: "a", orgId: "o1", trialEndsAt: at(2) }], {
      owner: { email: "owner@sample.local", fullName: null, billingInterval: null },
    })
    const summary = await runTrialEmails(deps)
    expect(summary).toMatchObject({ sent: 0, skipped: 1 })
    expect(sent).toHaveLength(0)
    expect(stamps.get("a")?.trial_ending_soon_sent_at).toBeTruthy()
  })

  it("falls back to the notifications address when Enzo's sender is not set", async () => {
    const { deps, sent } = fakeWorld([{ id: "a", orgId: "o1", trialEndsAt: at(2) }])
    deps.env = {}
    await runTrialEmails(deps)
    expect(sent[0].from).toBe("Vantage <notifications@vantagedonorai.com>")
    expect(sent[0].text).toContain("https://app.vantagedonorai.com/settings?tab=billing")
  })

  it("keeps going when one stage's lookup fails", async () => {
    const { deps, sent } = fakeWorld([{ id: "c", orgId: "o3", trialEndsAt: at(-1) }])
    const findDue = deps.findDue
    deps.findDue = async (stage, window) => {
      if (stage === "week_left") throw new Error("database busy")
      return findDue(stage, window)
    }
    const summary = await runTrialEmails(deps)
    expect(summary.errors).toEqual(["week_left: database busy"])
    expect(sent.map((m) => m.subject)).toEqual(["Your Vantage trial has ended"])
  })
})

describe("thankNewCustomer", () => {
  function thanksWorld(plan: "growth" | null, opts: { fail?: boolean } = {}) {
    let stamped = false
    const sent: Array<{ subject: string; text?: string }> = []
    const deps = {
      env: { FOUNDER_EMAIL_FROM: "Enzo <enzo@vantagedonorai.com>" },
      findOwner: async () => OWNER,
      send: async (m: { subject: string; text?: string }) => {
        if (opts.fail) throw new Error("mail service refused")
        sent.push(m)
      },
      claimThanks: async () => {
        if (!plan || stamped) return null
        stamped = true
        return plan
      },
      releaseThanks: async () => {
        stamped = false
      },
    }
    return { deps, sent, isStamped: () => stamped }
  }

  it("thanks a new customer once, naming their plan", async () => {
    const { deps, sent } = thanksWorld("growth")
    expect(await thankNewCustomer("o1", deps)).toBe("sent")
    expect(await thankNewCustomer("o1", deps)).toBe("not_due")
    expect(sent).toHaveLength(1)
    expect(sent[0].subject).toBe("Thank you for choosing Vantage")
    expect(sent[0].text).toContain("You're on the Growth plan")
  })

  it("does nothing while the organisation is still on a free trial", async () => {
    const { deps, sent } = thanksWorld(null)
    expect(await thankNewCustomer("o1", deps)).toBe("not_due")
    expect(sent).toHaveLength(0)
  })

  it("clears the stamp when the send fails, and never throws", async () => {
    const { deps, isStamped } = thanksWorld("growth", { fail: true })
    expect(await thankNewCustomer("o1", deps)).toBe("failed")
    expect(isStamped()).toBe(false)
  })
})
