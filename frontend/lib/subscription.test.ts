import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  ABSOLUTE_DONOR_CEILING,
  PLANS,
  billingPageUrl,
  TRIAL_DURATION_DAYS,
  effectiveDonorCap,
  donorLimitLabel,
  getOrgSubscription,
  getStripePriceId,
  getUsage,
  isLimitExceeded,
  initialBillingInterval,
  parseBillingInterval,
  parseTrialTier,
  resolveTrialLimits,
  scoutLimitLabel,
} from "./subscription"

// A stand-in for the admin client: the subscriptions read answers with
// `readResults` in turn, and every write is recorded.
type ReadResult = { data: Record<string, unknown> | null; error: { message: string } | null }
const db = vi.hoisted(() => ({
  readResults: [] as ReadResult[],
  writes: [] as { row: Record<string, unknown>; options: Record<string, unknown> }[],
  writeError: null as { message: string } | null,
  filters: [] as [string, unknown][],
  cookies: new Map<string, string>(),
  usageResult: { data: null, error: null } as { data: { count: number } | null; error: { message: string } | null },
  donorCountResult: { count: 0, error: null } as { count: number | null; error: { message: string } | null },
}))

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => {
      if (table === "subscription_usage") {
        const chain = {
          select: () => chain,
          eq: () => chain,
          gte: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => db.usageResult,
          single: async () => {
            throw new Error("use maybeSingle: single() treats a missing row as an error")
          },
        }
        return chain
      }
      if (table === "donors") {
        return { select: () => ({ eq: async () => db.donorCountResult }) }
      }
      if (table !== "subscriptions") throw new Error(`unexpected table ${table}`)
      return {
        select: () => ({
          eq: (column: string, value: unknown) => (db.filters.push([column, value]), {
            maybeSingle: async () => db.readResults.shift() ?? { data: null, error: null },
            single: async () => {
              throw new Error("use maybeSingle: single() treats a missing row as an error")
            },
          }),
        }),
        upsert: async (row: Record<string, unknown>, options: Record<string, unknown>) => {
          db.writes.push({ row, options })
          return { error: db.writeError }
        },
      }
    },
  }),
}))

const logged = vi.spyOn(console, "error").mockImplementation(() => {})

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (db.cookies.has(name) ? { value: db.cookies.get(name) } : undefined),
    delete: (name: string) => db.cookies.delete(name),
  }),
}))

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

describe("getOrgSubscription", () => {
  const paidRow = {
    plan_id: "enterprise",
    trial_tier: null,
    status: "active",
    trial_ends_at: null,
    current_period_end: "2027-06-01T00:00:00.000Z",
    cancel_at_period_end: false,
  }

  beforeEach(() => {
    db.readResults = []
    db.writes = []
    db.writeError = null
    db.filters = []
    db.cookies.clear()
    logged.mockClear()
  })

  it("returns an existing row untouched and writes nothing", async () => {
    db.readResults = [{ data: paidRow, error: null }]
    const sub = await getOrgSubscription("org-1")
    expect(sub).toEqual({
      planId: "enterprise",
      trialTier: null,
      status: "active",
      trialEndsAt: null,
      currentPeriodEnd: "2027-06-01T00:00:00.000Z",
      cancelAtPeriodEnd: false,
    })
    expect(db.writes).toHaveLength(0)
    expect(db.filters).toEqual([["org_id", "org-1"]])
  })

  it("throws on a failed read and never writes a trial over the row", async () => {
    db.readResults = [{ data: null, error: { message: "canceling statement due to statement timeout" } }]
    await expect(getOrgSubscription("org-1")).rejects.toThrow("Could not read the subscription.")
    expect(db.writes).toHaveLength(0)
  })

  it("logs the database's words but keeps them out of the thrown message", async () => {
    db.readResults = [{ data: null, error: { message: "canceling statement due to statement timeout" } }]
    const thrown = await getOrgSubscription("org-1").catch((e: Error) => e)
    expect(thrown).toBeInstanceOf(Error)
    expect((thrown as Error).message).not.toMatch(/statement timeout/)
    expect(logged.mock.calls.flat().join(" ")).toMatch(/statement timeout/)
  })

  it("writes the default trial once when the row is truly missing, without overwriting", async () => {
    const stored = { ...paidRow, plan_id: "trial", status: "trialing", trial_ends_at: "2026-12-22T00:00:00.000Z", current_period_end: null }
    db.readResults = [{ data: null, error: null }, { data: stored, error: null }]
    const sub = await getOrgSubscription("org-new")
    expect(db.writes).toHaveLength(1)
    expect(db.writes[0].row).toMatchObject({ org_id: "org-new", plan_id: "trial", status: "trialing" })
    const days = (Date.parse(String(db.writes[0].row.trial_ends_at)) - Date.now()) / 86_400_000
    expect(Math.round(days)).toBe(TRIAL_DURATION_DAYS)
    expect(db.filters).toEqual([["org_id", "org-new"], ["org_id", "org-new"]])
    // An existing row (a race, or a read that wrongly came back empty) is left as it is.
    expect(db.writes[0].options).toMatchObject({ onConflict: "org_id", ignoreDuplicates: true })
    expect(sub.planId).toBe("trial")
    expect(sub.status).toBe("trialing")
  })

  it("returns the row that is stored, not the default, when another request wrote first", async () => {
    db.readResults = [{ data: null, error: null }, { data: paidRow, error: null }]
    const sub = await getOrgSubscription("org-1")
    expect(sub.planId).toBe("enterprise")
    expect(sub.status).toBe("active")
  })

  it("honours the size picked at signup when it writes the trial", async () => {
    db.cookies.set("pending_trial_tier", "growth")
    db.readResults = [
      { data: null, error: null },
      { data: { ...paidRow, plan_id: "trial", trial_tier: "growth", status: "trialing" }, error: null },
    ]
    const sub = await getOrgSubscription("org-new")
    expect(db.writes[0].row).toMatchObject({ trial_tier: "growth" })
    expect(sub.trialTier).toBe("growth")
    expect(db.cookies.has("pending_trial_tier")).toBe(false)
  })

  it("throws when the trial cannot be written", async () => {
    db.readResults = [{ data: null, error: null }]
    db.writeError = { message: "connection reset" }
    await expect(getOrgSubscription("org-new")).rejects.toThrow("Could not start the trial.")
  })

  it("throws when the row cannot be read back after writing", async () => {
    db.readResults = [{ data: null, error: null }, { data: null, error: { message: "timeout" } }]
    await expect(getOrgSubscription("org-new")).rejects.toThrow("Could not read the subscription.")
  })
})

describe("limit checks when a read fails", () => {
  const trialRow = {
    plan_id: "trial",
    trial_tier: null,
    status: "trialing",
    trial_ends_at: "2026-12-22T00:00:00.000Z",
    current_period_end: null,
    cancel_at_period_end: false,
  }

  beforeEach(() => {
    db.readResults = [{ data: trialRow, error: null }]
    db.writes = []
    db.writeError = null
    db.filters = []
    db.usageResult = { data: null, error: null }
    db.donorCountResult = { count: 0, error: null }
  })

  it("counts no usage row as nothing used", async () => {
    await expect(isLimitExceeded("org-1", "chat_messages")).resolves.toBe(false)
  })

  it("blocks once this month's usage reaches the cap", async () => {
    db.usageResult = { data: { count: 300 }, error: null }
    await expect(isLimitExceeded("org-1", "chat_messages")).resolves.toBe(true)
  })

  it("throws on a failed usage read instead of reading it as zero", async () => {
    db.usageResult = { data: null, error: { message: "statement timeout" } }
    await expect(isLimitExceeded("org-1", "ai_insights")).rejects.toThrow("Could not read ai_insights usage.")
    db.readResults = [{ data: trialRow, error: null }]
    await expect(getUsage("org-1", "chat_messages")).rejects.toThrow("Could not read chat_messages usage.")
  })

  it("throws on a failed donor count instead of reading it as zero", async () => {
    db.donorCountResult = { count: null, error: { message: "connection reset" } }
    await expect(isLimitExceeded("org-1", "donors")).rejects.toThrow("Could not count donors.")
  })

  it("blocks adding donors at the plan's cap", async () => {
    db.donorCountResult = { count: 1_000, error: null }
    await expect(isLimitExceeded("org-1", "donors")).resolves.toBe(true)
  })
})
