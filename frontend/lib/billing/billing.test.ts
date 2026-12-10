import { describe, expect, it } from "vitest"

import { planForPrice, priceEnvKey } from "@/lib/billing/price-map"
import {
  billingView,
  canManageBilling,
  changeKind,
  isValidProrationDate,
  renewsOn,
  rowAction,
  suggestedPlan,
  usageLevel,
  usagePercent,
} from "@/lib/billing/rules"
import {
  cardLine,
  formatCents,
  overLimitWarning,
  previewSentence,
  statusLabel,
  summarySentence,
  type SummaryFacts,
  managedNote,
  invoiceStatusWord,
  creditLine,
} from "@/lib/billing/words"

const NOW = new Date("2026-12-08T15:00:00Z")
const TZ = "America/New_York"

describe("planForPrice", () => {
  const env = {
    STRIPE_PRICE_ESSENTIALS_MONTHLY: "price_s_m",
    STRIPE_PRICE_ESSENTIALS_ANNUAL: "price_s_y",
    STRIPE_PRICE_GROWTH_MONTHLY: "price_g_m ",
    STRIPE_PRICE_GROWTH_ANNUAL: "price_g_y",
    STRIPE_PRICE_PRO_MONTHLY: "price_p_m",
    STRIPE_PRICE_PRO_ANNUAL: undefined,
  }
  it("finds the plan and interval for a price we sell", () => {
    expect(planForPrice("price_s_y", env)).toEqual({ plan: "essentials", interval: "annual" })
    expect(planForPrice("price_g_m", env)).toEqual({ plan: "growth", interval: "monthly" })
  })
  it("returns null for anything else", () => {
    expect(planForPrice("price_old", env)).toBeNull()
    expect(planForPrice(null, env)).toBeNull()
    expect(planForPrice("", env)).toBeNull()
  })
  it("uses the same keys as checkout", () => {
    expect(priceEnvKey("pro", "annual")).toBe("STRIPE_PRICE_PRO_ANNUAL")
    expect(priceEnvKey("essentials", "monthly")).toBe("STRIPE_PRICE_ESSENTIALS_MONTHLY")
  })
})

describe("billingView", () => {
  const base = { trialEndsAt: null, hasStripeSubscription: false } as const
  it("keeps an invoiced Enterprise org away from prices", () => {
    expect(billingView({ ...base, planId: "enterprise", status: "active" }, NOW)).toBe("managed")
    expect(billingView({ ...base, planId: "enterprise", status: "canceled" }, NOW)).toBe("locked")
  })
  it("treats a running plan set up by hand as managed, never as ended", () => {
    expect(billingView({ ...base, planId: "pro", status: "active" }, NOW)).toBe("managed")
    expect(billingView({ ...base, planId: "growth", status: "trialing" }, NOW)).toBe("managed")
    expect(billingView({ ...base, planId: "pro", status: "canceled" }, NOW)).toBe("locked")
    expect(billingView({ ...base, planId: "pro", status: "past_due" }, NOW)).toBe("locked")
  })
  it("sends a subscriber who owes money to their subscription, never to a new one", () => {
    for (const status of ["active", "past_due", "unpaid"] as const) {
      expect(billingView({ ...base, planId: "growth", status, hasStripeSubscription: true }, NOW)).toBe("subscribed")
    }
  })
  it("tells a running trial from an ended one", () => {
    expect(billingView({ ...base, planId: "trial", status: "trialing", trialEndsAt: "2026-12-20T00:00:00Z" }, NOW)).toBe(
      "trial"
    )
    expect(billingView({ ...base, planId: "trial", status: "trialing", trialEndsAt: "2026-12-01T00:00:00Z" }, NOW)).toBe(
      "locked"
    )
  })
  it("locks a canceled plan", () => {
    expect(billingView({ ...base, planId: "growth", status: "canceled", hasStripeSubscription: true }, NOW)).toBe("locked")
  })
})

describe("who may change billing", () => {
  it("is owners and admins", () => {
    expect(canManageBilling("owner")).toBe(true)
    expect(canManageBilling("admin")).toBe(true)
    expect(canManageBilling("member")).toBe(false)
    expect(canManageBilling(null)).toBe(false)
  })
})

describe("changeKind", () => {
  it("ranks plans before intervals", () => {
    expect(changeKind({ plan: "essentials", interval: "annual" }, { plan: "growth", interval: "monthly" })).toBe("upgrade")
    expect(changeKind({ plan: "pro", interval: "monthly" }, { plan: "growth", interval: "annual" })).toBe("downgrade")
    expect(changeKind({ plan: "growth", interval: "monthly" }, { plan: "growth", interval: "annual" })).toBe("to_annual")
    expect(changeKind({ plan: "growth", interval: "annual" }, { plan: "growth", interval: "monthly" })).toBe("to_monthly")
    expect(changeKind({ plan: "growth", interval: "annual" }, { plan: "growth", interval: "annual" })).toBe("same")
  })
})

describe("rowAction", () => {
  const growthYear = { plan: "growth", interval: "annual" } as const
  it("never offers checkout to a subscriber (that would bill twice)", () => {
    const a = rowAction({ view: "subscribed", canManage: true, current: growthYear, target: { plan: "pro", interval: "annual" } })
    expect(a).toBe("change")
    expect(rowAction({ view: "subscribed", canManage: true, current: growthYear, target: growthYear })).toBe("current")
    expect(rowAction({ view: "subscribed", canManage: true, current: null, target: growthYear })).toBe("none")
  })
  it("holds switching while a cancel is scheduled or a payment is owed", () => {
    const target = { plan: "pro", interval: "annual" } as const
    expect(rowAction({ view: "subscribed", canManage: true, current: growthYear, target, cancelScheduled: true })).toBe("none")
    expect(rowAction({ view: "subscribed", canManage: true, current: growthYear, target, owesPayment: true })).toBe("none")
  })
  it("offers checkout during a trial and when locked", () => {
    expect(rowAction({ view: "trial", canManage: true, current: null, target: growthYear })).toBe("checkout")
    expect(rowAction({ view: "locked", canManage: true, current: null, target: growthYear })).toBe("checkout")
  })
  it("offers members nothing, and Enterprise nothing", () => {
    expect(rowAction({ view: "trial", canManage: false, current: null, target: growthYear })).toBe("none")
    expect(rowAction({ view: "managed", canManage: true, current: null, target: growthYear })).toBe("none")
    expect(rowAction({ view: "subscribed", canManage: false, current: growthYear, target: growthYear })).toBe("current")
  })
})

describe("suggestedPlan", () => {
  it("prefers the trial size, then the last plan, then Starter", () => {
    expect(suggestedPlan("trial", "pro")).toBe("pro")
    expect(suggestedPlan("growth", null)).toBe("growth")
    expect(suggestedPlan("trial", null)).toBe("essentials")
    expect(suggestedPlan("enterprise", null)).toBe("essentials")
  })
})

describe("renewsOn", () => {
  it("keeps the period when the interval stays", () => {
    const d = renewsOn({
      current: { plan: "essentials", interval: "monthly" },
      target: { plan: "growth", interval: "monthly" },
      currentPeriodEnd: "2027-01-03T00:00:00Z",
      now: NOW,
    })
    expect(d?.toISOString()).toBe("2027-01-03T00:00:00.000Z")
  })
  it("starts a new period when switching interval", () => {
    const year = renewsOn({
      current: { plan: "growth", interval: "monthly" },
      target: { plan: "growth", interval: "annual" },
      currentPeriodEnd: "2027-01-03T00:00:00Z",
      now: NOW,
    })
    expect(year?.toISOString()).toBe("2027-12-08T15:00:00.000Z")
  })
})

describe("isValidProrationDate", () => {
  const nowS = Math.floor(NOW.getTime() / 1000)
  it("accepts a recent preview time", () => {
    expect(isValidProrationDate(nowS - 60, nowS)).toBe(true)
  })
  it("refuses old, future, fractional or missing times", () => {
    expect(isValidProrationDate(nowS - 3600, nowS)).toBe(false)
    expect(isValidProrationDate(nowS + 600, nowS)).toBe(false)
    expect(isValidProrationDate(nowS - 1.5, nowS)).toBe(false)
    expect(isValidProrationDate("123", nowS)).toBe(false)
    expect(isValidProrationDate(undefined, nowS)).toBe(false)
  })
})

describe("usage", () => {
  it("levels", () => {
    expect(usageLevel(10, 0)).toBe("unlimited")
    expect(usageLevel(500, 1000)).toBe("ok")
    expect(usageLevel(800, 1000)).toBe("near")
    expect(usageLevel(1200, 1000)).toBe("full")
    expect(usagePercent(1200, 1000)).toBe(100)
    expect(usagePercent(5, 0)).toBe(0)
  })
})

describe("words", () => {
  const facts: SummaryFacts = {
    view: "subscribed",
    planName: "Growth",
    interval: "annual",
    renewalCents: 149_000,
    currentPeriodEnd: "2027-03-03T17:00:00Z",
    cancelAtPeriodEnd: false,
    owesPayment: false,
    trialEndsAt: null,
    trialSizeName: null,
    invoiced: false,
    now: NOW,
    timeZone: TZ,
  }
  it("says what they pay and when", () => {
    expect(summarySentence(facts)).toBe("You're on Growth, billed yearly. Your next charge is $1,490 on March 3, 2027.")
    expect(statusLabel(facts)).toBe("Renews March 3, 2027")
  })
  it("says when a cancelled plan ends", () => {
    expect(summarySentence({ ...facts, cancelAtPeriodEnd: true })).toBe(
      "You're on Growth until March 3, 2027. After that, your plan ends."
    )
    expect(statusLabel({ ...facts, cancelAtPeriodEnd: true })).toBe("Ends March 3, 2027")
  })
  it("asks for a new card when a payment failed", () => {
    expect(statusLabel({ ...facts, owesPayment: true })).toBe("Payment failed")
    expect(summarySentence({ ...facts, owesPayment: true })).toContain("Update your card")
  })
  it("counts trial days", () => {
    const trial = { ...facts, view: "trial" as const, trialEndsAt: "2026-12-17T15:00:00Z", trialSizeName: "Growth" }
    expect(summarySentence(trial)).toBe("You're trying Vantage with Growth limits. 9 days are left in your trial.")
    expect(statusLabel(trial)).toBe("Trial · 9 days left")
  })
  it("says Enterprise is billed by invoice", () => {
    expect(summarySentence({ ...facts, view: "managed", planName: "Enterprise", invoiced: true })).toBe(
      "You're on Enterprise, billed by invoice."
    )
    expect(statusLabel({ ...facts, view: "managed", planName: "Enterprise", invoiced: true })).toBe("Billed by invoice")
  })
  it("says a plan set up by hand is arranged with us", () => {
    const pro = { ...facts, view: "managed" as const, planName: "Pro", invoiced: false }
    expect(summarySentence(pro)).toBe("You're on Pro, arranged directly with Vantage.")
    expect(statusLabel(pro)).toBe("Active")
    expect(managedNote(false)).not.toContain("invoice")
    expect(managedNote(true)).toContain("invoice")
  })
  it("prices a change", () => {
    const renews = new Date("2027-12-08T15:00:00Z")
    expect(
      previewSentence({
        amountDueCents: 124_533,
        creditCents: 0,
        renewalCents: 149_000,
        interval: "annual",
        renewsOn: renews,
        now: NOW,
        timeZone: TZ,
      })
    ).toBe("You'll pay $1,245.33 today. After that, $1,490 a year, next on December 8, 2027.")
    expect(
      previewSentence({
        amountDueCents: 0,
        creditCents: 6_000,
        renewalCents: 5_900,
        interval: "monthly",
        renewsOn: new Date("2027-01-03T17:00:00Z"),
        now: NOW,
        timeZone: TZ,
      })
    ).toBe(
      "Nothing to pay today. You'll have $60 of credit, which comes off your next bills. After that, $59 a month, next on January 3, 2027."
    )
  })
  it("says when credit pays some or all of today's charge", () => {
    const base = { creditCents: 0, renewalCents: 149_000, interval: "annual" as const, renewsOn: null, now: NOW, timeZone: TZ }
    expect(previewSentence({ ...base, amountDueCents: 0, creditUsedCents: 90_000 })).toBe(
      "Nothing to pay today. Your credit covers the $900. After that, $1,490 a year."
    )
    expect(previewSentence({ ...base, amountDueCents: 99_999, creditUsedCents: 90_000 })).toBe(
      "You'll pay $999.99 today, after $900 of your credit. After that, $1,490 a year."
    )
  })
  it("leaves out stray cents of credit", () => {
    expect(creditLine(1)).toBeNull()
    expect(creditLine(90_000)).toBe("You have $900 of credit. It comes off your next bills.")
  })
  it("calls a credit invoice a credit", () => {
    expect(invoiceStatusWord("paid", -90_000)).toBe("Credit")
    expect(invoiceStatusWord("paid", 5_900)).toBe("Paid")
    expect(invoiceStatusWord("open", 5_900)).toBe("Not paid yet")
  })
  it("warns when a smaller plan holds fewer people", () => {
    expect(overLimitWarning(1240, 1000, "Starter")).toContain("You have 1,240 people and Starter holds 1,000")
    expect(overLimitWarning(900, 1000, "Starter")).toBeNull()
  })
  it("formats money and cards", () => {
    expect(formatCents(5900)).toBe("$59")
    expect(formatCents(1250)).toBe("$12.50")
    expect(cardLine({ brand: "visa", last4: "4242", expMonth: 8, expYear: 2028 })).toBe("Visa ending 4242 · expires 08/28")
  })
})

describe("billingModel", async () => {
  const { billingModel } = await import("@/lib/billing/model")
  const status = (over: Partial<{ view: "subscribed" | "trial" | "locked" | "managed"; canManage: boolean; planId: "growth" | "trial" | "enterprise"; st: string }> = {}) => ({
    subscription: {
      planId: over.planId ?? "growth",
      planName: over.planId === "enterprise" ? "Enterprise" : "Growth",
      status: over.st ?? "active",
      trialEndsAt: null,
      currentPeriodEnd: "2027-03-03T17:00:00Z",
      cancelAtPeriodEnd: false,
    },
    limits: { maxDonors: 5000, maxChatMessagesPerMonth: 1500 },
    usage: { donors: 4100, chatMessages: 12 },
    billing: { view: over.view ?? "subscribed", canManage: over.canManage ?? true, trialTier: null },
  })
  const stripe = { plan: "growth" as const, interval: "annual" as const, renewalCents: 149_000, cancelAtPeriodEnd: false, currentPeriodEnd: "2027-03-03T17:00:00Z" }

  it("marks the current row and offers switches on the others", () => {
    const m = billingModel({ status: status(), stripe, interval: "annual", now: NOW, timeZone: TZ })
    expect(m.rows.map((r) => r.action)).toEqual(["change", "current", "change"])
    expect(m.rows.map((r) => r.kind)).toEqual(["downgrade", null, "upgrade"])
    expect(m.people.level).toBe("near")
    expect(m.shows).toEqual({ plans: true, payment: true, invoices: true, cancel: true })
  })
  it("offers nothing to change while the Stripe details are unknown", () => {
    const m = billingModel({ status: status(), stripe: null, interval: "annual", now: NOW })
    expect(m.rows.every((r) => r.action === "none")).toBe(true)
  })
  it("shows an Enterprise org its usage only", () => {
    const m = billingModel({ status: status({ view: "managed", planId: "enterprise" }), stripe: null, interval: "annual", now: NOW })
    expect(m.shows).toEqual({ plans: false, payment: false, invoices: false, cancel: false })
    expect(m.summary).toBe("You're on Enterprise, billed by invoice.")
    expect(m.note).toContain("invoice")
  })
  it("shows a plan set up by hand its usage only, with no word of an ending", () => {
    const m = billingModel({ status: status({ view: "managed", planId: "growth" }), stripe: null, interval: "annual", now: NOW })
    expect(m.shows).toEqual({ plans: false, payment: false, invoices: false, cancel: false })
    expect(m.summary).toBe("You're on Growth, arranged directly with Vantage.")
    expect(m.statusLabel).toBe("Active")
  })
  it("suggests one plan while choosing, and only to someone who can buy it", () => {
    const trial = billingModel({ status: status({ view: "trial", planId: "trial" }), stripe: null, interval: "monthly", now: NOW })
    expect(trial.rows.filter((r) => r.suggested).map((r) => r.plan)).toEqual(["essentials"])
    expect(trial.rows.every((r) => r.action === "checkout")).toBe(true)
    const member = billingModel({ status: status({ view: "trial", planId: "trial", canManage: false }), stripe: null, interval: "monthly", now: NOW })
    expect(member.rows.some((r) => r.suggested)).toBe(false)
    expect(member.rows.every((r) => r.action === "none")).toBe(true)
  })
  it("puts the card first when a payment failed", () => {
    const m = billingModel({ status: status({ st: "past_due" }), stripe, interval: "annual", now: NOW })
    expect(m.owesPayment).toBe(true)
    expect(m.shows.cancel).toBe(false)
    expect(m.rows.filter((r) => r.action === "change")).toHaveLength(0)
  })
})
