import type { BillingInterval } from "@/lib/subscription"

/** The plans a person can buy themselves. Enterprise and the trial are never bought here. */
export type SelfServePlan = "essentials" | "growth" | "pro"

export const SELF_SERVE_PLANS: readonly SelfServePlan[] = ["essentials", "growth", "pro"]

export function isSelfServePlan(raw: unknown): raw is SelfServePlan {
  return raw === "essentials" || raw === "growth" || raw === "pro"
}

const INTERVALS: readonly BillingInterval[] = ["monthly", "annual"]

/** The env key holding a price ID: STRIPE_PRICE_<PLAN>_<MONTHLY|ANNUAL> (as `getStripePriceId`). */
export function priceEnvKey(plan: SelfServePlan, interval: BillingInterval): string {
  return `STRIPE_PRICE_${plan.toUpperCase()}_${interval === "annual" ? "ANNUAL" : "MONTHLY"}`
}

/**
 * Which plan and interval a Stripe price ID stands for, read from the same
 * `STRIPE_PRICE_*` values checkout uses. The webhook trusts this over the
 * subscription's metadata, so a plan changed anywhere (in the app, or by hand
 * in Stripe) reaches the app. A price we don't sell returns null.
 */
export function planForPrice(
  priceId: string | null | undefined,
  env: Record<string, string | undefined> = process.env
): { plan: SelfServePlan; interval: BillingInterval } | null {
  if (!priceId) return null
  for (const plan of SELF_SERVE_PLANS) {
    for (const interval of INTERVALS) {
      const value = env[priceEnvKey(plan, interval)]?.trim()
      if (value && value === priceId) return { plan, interval }
    }
  }
  return null
}
