import { describe, expect, it } from "vitest"
import {
  ABSOLUTE_DONOR_CEILING,
  PLANS,
  billingPageUrl,
  TRIAL_DURATION_DAYS,
  effectiveDonorCap,
  donorLimitLabel,
  getStripePriceId,
  initialBillingInterval,
  parseBillingInterval,
  parseTrialTier,
  resolveTrialLimits,
  scoutLimitLabel,
} from "./subscription"

describe("trial tier picked at signup", () => {
  it("accepts only the three signup sizes", () => {
    expect(parseTrialTier("essentials")).toBe("essentials")
    expect(parseTrialTier("growth")).toBe("growth")
    expect(parseTrialTier("pro")).toBe("pro")
    expect(parseTrialTier("enterprise")).toBeNull()
    expect(parseTrialTier(undefined)).toBeNull()
    expect(parseTrialTier(42)).toBeNull()
  })

  it("gives each trial size that plan's caps, and a plain trial Starter's", () => {
    expect(resolveTrialLimits("trial", "essentials").maxDonors).toBe(1_000)
    expect(resolveTrialLimits("trial", "growth").maxDonors).toBe(5_000)
    expect(resolveTrialLimits("trial", "growth").maxChatMessagesPerMonth).toBe(1_500)
    expect(resolveTrialLimits("trial", "pro").maxDonors).toBe(10_000)
    expect(resolveTrialLimits("trial", "pro").maxChatMessagesPerMonth).toBe(3_000)
    expect(resolveTrialLimits("trial", null).maxDonors).toBe(1_000)
    expect(resolveTrialLimits("trial", null).maxChatMessagesPerMonth).toBe(300)
    expect(resolveTrialLimits("trial", null).maxAiInsightsPerMonth).toBe(30)
  })
})

// Canonical pricing — must match the public website's plan table
// (Website/vantage_shadcn/components/landing-v2/plans.ts). If one side changes,
// the other must change in the same release.
describe("canonical pricing", () => {
  it("matches the public pricing page", () => {
    expect(PLANS.essentials.name).toBe("Starter")
    expect(PLANS.essentials.monthlyPrice).toBe(59)
    expect(PLANS.essentials.annualPrice).toBe(590)
    expect(PLANS.growth.monthlyPrice).toBe(149)
    expect(PLANS.growth.annualPrice).toBe(1_490)
    expect(PLANS.pro.monthlyPrice).toBe(249)
    expect(PLANS.pro.annualPrice).toBe(2_490)
  })

  it("prices a year at ten months (two months free)", () => {
    for (const key of ["essentials", "growth", "pro"] as const) {
      expect(PLANS[key].annualPrice).toBe(PLANS[key].monthlyPrice * 10)
    }
  })

  it("trial length matches the public pricing page", () => {
    expect(TRIAL_DURATION_DAYS).toBe(14)
  })

  it("donor caps match the public pricing page", () => {
    expect(PLANS.essentials.maxDonors).toBe(1_000)
    expect(PLANS.growth.maxDonors).toBe(5_000)
    expect(PLANS.pro.maxDonors).toBe(10_000)
  })

  it("Scout limits match the public pricing page", () => {
    expect(PLANS.essentials.maxChatMessagesPerMonth).toBe(300)
    expect(PLANS.growth.maxChatMessagesPerMonth).toBe(1_500)
    expect(PLANS.pro.maxChatMessagesPerMonth).toBe(3_000)
    expect(PLANS.enterprise.maxChatMessagesPerMonth).toBe(0) // unlimited
  })

  it("keeps AI briefings as they were (the site does not show them)", () => {
    expect(PLANS.essentials.maxAiInsightsPerMonth).toBe(30)
    expect(PLANS.growth.maxAiInsightsPerMonth).toBe(100)
    expect(PLANS.pro.maxAiInsightsPerMonth).toBe(0) // unlimited
  })

  it("describes each plan's limits from its numbers", () => {
    expect(donorLimitLabel(1_000)).toBe("Up to 1,000 donors")
    expect(scoutLimitLabel(300)).toBe("Scout, up to 300 messages a month")
    expect(scoutLimitLabel(0)).toBe("Unlimited Scout messages")
    expect(PLANS.growth.features).toContain("Up to 5,000 donors")
    expect(PLANS.growth.features).toContain("Scout, up to 1,500 messages a month")
    expect(PLANS.trial.features).toContain("Up to 1,000 donors")
  })
})

describe("billing interval picked on the website", () => {
  it("reads the website's words for monthly and yearly", () => {
    expect(parseBillingInterval("annual")).toBe("annual")
    expect(parseBillingInterval("yearly")).toBe("annual")
    expect(parseBillingInterval("monthly")).toBe("monthly")
  })

  it("ignores anything else", () => {
    expect(parseBillingInterval("Annual ")).toBeNull()
    expect(parseBillingInterval("weekly")).toBeNull()
    expect(parseBillingInterval("")).toBeNull()
    expect(parseBillingInterval(null)).toBeNull()
    expect(parseBillingInterval(undefined)).toBeNull()
    expect(parseBillingInterval(12)).toBeNull()
  })

  it("opens the billing page on the address's choice, then the saved one, then monthly", () => {
    expect(initialBillingInterval("monthly", "annual")).toBe("monthly")
    expect(initialBillingInterval("annual", null)).toBe("annual")
    expect(initialBillingInterval(null, "annual")).toBe("annual")
    expect(initialBillingInterval("junk", "annual")).toBe("annual")
    expect(initialBillingInterval(null, null)).toBe("monthly")
    expect(initialBillingInterval(undefined, "junk")).toBe("monthly")
  })
})

describe("billing page link in emails", () => {
  it("opens on Yearly only when the owner chose it", () => {
    expect(billingPageUrl("https://app.test", "annual")).toBe("https://app.test/settings?tab=billing&interval=annual")
    expect(billingPageUrl("https://app.test", "yearly")).toBe("https://app.test/settings?tab=billing&interval=annual")
    expect(billingPageUrl("https://app.test", "monthly")).toBe("https://app.test/settings?tab=billing")
    expect(billingPageUrl("https://app.test", undefined)).toBe("https://app.test/settings?tab=billing")
    expect(billingPageUrl("https://app.test", "junk")).toBe("https://app.test/settings?tab=billing")
  })
})

describe("getStripePriceId", () => {
  it("selects the monthly or annual env key per interval", () => {
    process.env.STRIPE_PRICE_GROWTH_MONTHLY = "price_monthly_test"
    process.env.STRIPE_PRICE_GROWTH_ANNUAL = "price_annual_test"
    expect(getStripePriceId("growth")).toBe("price_monthly_test")
    expect(getStripePriceId("growth", "monthly")).toBe("price_monthly_test")
    expect(getStripePriceId("growth", "annual")).toBe("price_annual_test")
  })

  it("throws a named error when the env var is missing", () => {
    delete process.env.STRIPE_PRICE_PRO_ANNUAL
    expect(() => getStripePriceId("pro", "annual")).toThrow("STRIPE_PRICE_PRO_ANNUAL")
  })
})

describe("effectiveDonorCap", () => {
  it("caps every plan at the absolute ceiling, Enterprise included", () => {
    expect(effectiveDonorCap(PLANS.essentials.maxDonors)).toBe(1_000)
    expect(effectiveDonorCap(PLANS.pro.maxDonors)).toBe(10_000)
    expect(effectiveDonorCap(PLANS.enterprise.maxDonors)).toBe(ABSOLUTE_DONOR_CEILING)
  })

  it("never advertises Enterprise donors as unlimited", () => {
    expect(PLANS.enterprise.features.join(" ")).not.toMatch(/unlimited donors/i)
  })
})
