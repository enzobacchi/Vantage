import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/subscription", () => ({
  PLANS: { growth: { name: "Growth" }, essentials: { name: "Starter" } },
  billingPageUrl: (appUrl: string) => `${appUrl}/settings?tab=billing`,
}))

import {
  STAGE_STAMP,
  runTrialEmails,
  stageWindow,
  stalledWindow,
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
type FakeTrial = DueTrial & {
  stamps?: Partial<Record<StampColumn, string>>
  /** For the stalled check: when the organisation was made, its name and its donor count. */
  orgCreatedAt?: string
  orgName?: string | null
  donors?: number
}

function fakeWorld(trials: FakeTrial[], opts: { failSendTo?: string; owner?: Owner | null } = {}) {
  const stamps = new Map(trials.map((t) => [t.id, { ...(t.stamps ?? {}) } as Partial<Record<StampColumn, string>>]))
  const sent: Array<{ to: string; subject: string; from: string; text?: string; replyTo?: string }> = []
  const deps: TrialEmailDeps = {
    now: NOW,
    env: { FOUNDER_EMAIL_FROM: "Enzo <enzo@vantagedonorai.com>", FOUNDER_BOOKING_URL: "https://calendar.app.google/x", NEXT_PUBLIC_APP_URL: "https://app.example.test" },
    // Like the real query: only rows whose organisation is old enough and whose trial still runs.
    findStalled: async (window) =>
      trials
        .filter(
          (t) =>
            t.orgCreatedAt &&
            !stamps.get(t.id)?.stalled_alert_sent_at &&
            t.orgCreatedAt <= window.createdBefore &&
            t.trialEndsAt > window.trialEndsAfter
        )
        .map((t) => ({ id: t.id, orgId: t.orgId, orgName: t.orgName ?? null, orgCreatedAt: t.orgCreatedAt! })),
    countDonors: async (orgId) => trials.find((t) => t.orgId === orgId)?.donors ?? 0,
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

describe("stalled trials", () => {
  const ENZO = "enzo@inbox.example.test"
  /** A free trial started `daysAgo` days ago (14-day trial), with `donors` donors. */
  const trial = (id: string, daysAgo: number, donors = 0): FakeTrial => ({
    id,
    orgId: `org-${id}`,
    orgName: `Org ${id}`,
    orgCreatedAt: at(-daysAgo),
    trialEndsAt: at(14 - daysAgo),
    donors,
  })
  const stalledWorld = (trials: FakeTrial[], opts: Parameters<typeof fakeWorld>[1] = {}) => {
    const world = fakeWorld(trials, { owner: { ...OWNER, phone: "(269) 555-0142" }, ...opts })
    world.deps.env = { ...world.deps.env, FEEDBACK_EMAIL_TO: ENZO }
    const alerts = () => world.sent.filter((m) => m.to === ENZO)
    return { ...world, alerts }
  }

  it("looks at trials made 3 or more days ago that are still running", () => {
    expect(stalledWindow(NOW)).toEqual({ createdBefore: at(-3), trialEndsAfter: at(0) })
  })

  it("tells Enzo about trials 3+ days in with no donors, and no one else", async () => {
    const { deps, alerts, stamps } = stalledWorld([
      trial("young", 2),
      trial("stalled", 4),
      trial("going", 5, 12),
      trial("just-3", 3),
    ])
    const summary = await runTrialEmails(deps)
    expect(summary).toMatchObject({ stalled: 2, failed: 0, errors: [] })
    expect(alerts().map((m) => m.subject)).toEqual([
      "No donors yet: Org stalled (4 days in)",
      "No donors yet: Org just-3 (3 days in)",
    ])
    expect(stamps.get("stalled")?.stalled_alert_sent_at).toBeTruthy()
    // A trial with donors is never stamped, nor one too young to judge.
    expect(stamps.get("going")?.stalled_alert_sent_at).toBeUndefined()
    expect(stamps.get("young")?.stalled_alert_sent_at).toBeUndefined()
  })

  it("leaves out trials that have already ended", async () => {
    const { deps, alerts } = stalledWorld([trial("ended", 20)])
    await runTrialEmails(deps)
    expect(alerts()).toHaveLength(0)
  })

  it("gives Enzo who to contact and says plainly why", async () => {
    const { deps, alerts } = stalledWorld([trial("stalled", 4)])
    await runTrialEmails(deps)
    const [m] = alerts()
    expect(m.from).toBe("Vantage <notifications@vantagedonorai.com>")
    expect(m.replyTo).toBe(OWNER.email)
    expect(m.text).toContain("no donors yet, worth a personal email or call")
    expect(m.text).toContain("Organisation: Org stalled")
    expect(m.text).toContain("Owner: Ruth Ames")
    expect(m.text).toContain("Email: ruth@grace.org")
    expect(m.text).toContain("Phone: (269) 555-0142")
    expect(m.text).toContain("Signed up: Jan 6, 2027 (4 days ago)")
  })

  it("reports each organisation once, however many times the run goes", async () => {
    const { deps, alerts } = stalledWorld([trial("stalled", 4)])
    await runTrialEmails(deps)
    await runTrialEmails(deps)
    deps.now = new Date(NOW.getTime() + DAY)
    await runTrialEmails(deps)
    expect(alerts()).toHaveLength(1)
  })

  it("skips test logins but keeps them stamped", async () => {
    const { deps, alerts, stamps } = stalledWorld([trial("stalled", 4)], {
      owner: { email: "owner@sample.vantage.test", fullName: null, billingInterval: null },
    })
    const summary = await runTrialEmails(deps)
    expect(summary).toMatchObject({ stalled: 0, skipped: 1 })
    expect(alerts()).toHaveLength(0)
    expect(stamps.get("stalled")?.stalled_alert_sent_at).toBeTruthy()
  })

  it("clears the stamp when the send fails, so tomorrow's run tries again", async () => {
    const { deps, stamps } = stalledWorld([trial("stalled", 4)], { failSendTo: ENZO })
    const summary = await runTrialEmails(deps)
    expect(summary.failed).toBe(1)
    expect(summary.errors[0]).toContain("mail service refused")
    expect(stamps.get("stalled")?.stalled_alert_sent_at).toBeUndefined()
  })

  it("still tells Enzo when the organisation has no owner login", async () => {
    const { deps, alerts } = stalledWorld([trial("stalled", 4)], { owner: null })
    await runTrialEmails(deps)
    expect(alerts()[0].text).toContain("Email: no owner login found")
    expect(alerts()[0].replyTo).toBeUndefined()
  })

  it("is off while FEEDBACK_EMAIL_TO is unset, and stamps nothing", async () => {
    const { deps, sent, stamps } = stalledWorld([trial("stalled", 4)])
    deps.env = { ...deps.env, FEEDBACK_EMAIL_TO: " " }
    await runTrialEmails(deps)
    expect(sent).toHaveLength(0)
    expect(stamps.get("stalled")).toEqual({})
  })

  it("carries on with the next trial when one claim fails", async () => {
    const { deps, alerts } = stalledWorld([trial("broken", 4), trial("fine", 5)])
    const claim = deps.claim
    deps.claim = async (id, column) => {
      if (id === "broken") throw new Error("database busy")
      return claim(id, column)
    }
    const summary = await runTrialEmails(deps)
    expect(summary.errors).toEqual(["stalled broken: database busy"])
    expect(alerts().map((m) => m.subject)).toEqual(["No donors yet: Org fine (5 days in)"])
  })

  it("keeps the trial emails going when the stalled lookup fails", async () => {
    const { deps, sent } = stalledWorld([trial("stalled", 12)])
    deps.findStalled = async () => {
      throw new Error("database busy")
    }
    const summary = await runTrialEmails(deps)
    expect(summary.errors).toEqual(["stalled: database busy"])
    expect(sent.map((m) => m.subject)).toEqual(["Your Vantage trial ends in 2 days"])
  })
})
