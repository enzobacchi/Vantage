import { describe, expect, it } from "vitest"
import {
  ABSOLUTE_DONOR_CEILING,
  PLANS,
  TRIAL_DURATION_DAYS,
  effectiveDonorCap,
  getStripePriceId,
  initialBillingInterval,
  parseBillingInterval,
  parseTrialTier,
  resolveTrialLimits,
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

  it("gives a Medium/Large trial that plan's donor cap, not the 500 default", () => {
    expect(resolveTrialLimits("trial", "growth").maxDonors).toBe(2_500)
    expect(resolveTrialLimits("trial", "pro").maxDonors).toBe(10_000)
    expect(resolveTrialLimits("trial", null).maxDonors).toBe(500)
  })
})

// Canonical pricing — must match the public pricing page
// (Website/vantage_shadcn/components/pricing-cards.tsx). If one side changes,
// the other must change in the same release.
describe("canonical pricing", () => {
  it("matches the public pricing page", () => {
    expect(PLANS.essentials.name).toBe("Starter")
    expect(PLANS.essentials.monthlyPrice).toBe(49)
    expect(PLANS.essentials.annualMonthlyPrice).toBe(39)
    expect(PLANS.growth.monthlyPrice).toBe(99)
    expect(PLANS.growth.annualMonthlyPrice).toBe(79)
    expect(PLANS.pro.monthlyPrice).toBe(179)
    expect(PLANS.pro.annualMonthlyPrice).toBe(143)
  })

  it("trial length matches the public pricing page", () => {
    expect(TRIAL_DURATION_DAYS).toBe(14)
  })

  it("tier caps match the public pricing page", () => {
    expect(PLANS.essentials.maxDonors).toBe(500)
    expect(PLANS.essentials.maxAiInsightsPerMonth).toBe(30)
    expect(PLANS.growth.maxDonors).toBe(2_500)
    expect(PLANS.growth.maxAiInsightsPerMonth).toBe(100)
    expect(PLANS.pro.maxDonors).toBe(10_000)
    expect(PLANS.pro.maxAiInsightsPerMonth).toBe(0) // unlimited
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
    expect(effectiveDonorCap(PLANS.essentials.maxDonors)).toBe(500)
    expect(effectiveDonorCap(PLANS.pro.maxDonors)).toBe(10_000)
    expect(effectiveDonorCap(PLANS.enterprise.maxDonors)).toBe(ABSOLUTE_DONOR_CEILING)
  })

  it("never advertises Enterprise donors as unlimited", () => {
    expect(PLANS.enterprise.features.join(" ")).not.toMatch(/unlimited donors/i)
  })
})
