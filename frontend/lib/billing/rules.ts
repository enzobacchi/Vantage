import type { SubscriptionPlan, SubscriptionStatus } from "@/types/database"
import { PLANS, type BillingInterval } from "@/lib/subscription"
import { isSelfServePlan, type SelfServePlan } from "@/lib/billing/price-map"

/**
 * The rules behind Settings → Billing, shared by the v1 and v2 pages and the
 * routes that change a plan. Pure: no Stripe, no database.
 */

/**
 * Which page a person sees.
 * - managed: a running plan set up by hand, not paid through Stripe here (Enterprise,
 *   billed by invoice, or a plan arranged directly). No prices, no Stripe buttons.
 * - trial: a free trial still running.
 * - locked: nothing paid is running (trial over, plan ended). The app opens only to Billing.
 * - subscribed: a live Stripe subscription, including one whose last payment failed.
 */
export type BillingView = "managed" | "trial" | "locked" | "subscribed"

export type BillingFacts = {
  planId: SubscriptionPlan
  status: SubscriptionStatus
  trialEndsAt: string | null
  /** The org's row names a Stripe subscription. */
  hasStripeSubscription: boolean
}

const LIVE: SubscriptionStatus[] = ["active", "trialing"]
const LIVE_OR_OWING: SubscriptionStatus[] = ["active", "trialing", "past_due", "unpaid"]

export function billingView(facts: BillingFacts, now: Date): BillingView {
  if (facts.planId === "enterprise") return LIVE.includes(facts.status) ? "managed" : "locked"
  // A subscription that owes money is still the one to fix: starting another would bill twice.
  if (facts.hasStripeSubscription && LIVE_OR_OWING.includes(facts.status)) return "subscribed"
  if (facts.planId === "trial" && facts.status === "trialing") {
    const ended = !!facts.trialEndsAt && new Date(facts.trialEndsAt).getTime() < now.getTime()
    return ended ? "locked" : "trial"
  }
  // A paid plan running with no Stripe subscription was set up by hand; the rest of
  // the app treats it as active, so this page must not say it has ended.
  if (facts.planId !== "trial" && LIVE.includes(facts.status)) return "managed"
  return "locked"
}

/** The last payment failed: the card needs updating. */
export function owesPayment(status: SubscriptionStatus): boolean {
  return status === "past_due" || status === "unpaid"
}

/** Owners and admins change billing; everyone else can look. */
export function canManageBilling(role: string | null | undefined): boolean {
  return role === "owner" || role === "admin"
}

const RANK: Record<SelfServePlan, number> = { essentials: 1, growth: 2, pro: 3 }

export type PlanChoice = { plan: SelfServePlan; interval: BillingInterval }

export type ChangeKind = "same" | "upgrade" | "downgrade" | "to_annual" | "to_monthly"

/** What moving from one plan and interval to another is, for the button's words. */
export function changeKind(current: PlanChoice, target: PlanChoice): ChangeKind {
  if (RANK[target.plan] > RANK[current.plan]) return "upgrade"
  if (RANK[target.plan] < RANK[current.plan]) return "downgrade"
  if (target.interval === current.interval) return "same"
  return target.interval === "annual" ? "to_annual" : "to_monthly"
}

/** What a plan row in the list offers. */
export type RowAction = "current" | "checkout" | "change" | "none"

export function rowAction(args: {
  view: BillingView
  canManage: boolean
  current: PlanChoice | null
  target: PlanChoice
  /** The plan is set to end: "Keep my plan" comes first, so switching waits. */
  cancelScheduled?: boolean
  /** The last payment failed: the card comes first, so switching waits. */
  owesPayment?: boolean
}): RowAction {
  const { view, canManage, current, target } = args
  const isCurrent =
    view === "subscribed" && !!current && current.plan === target.plan && current.interval === target.interval
  if (isCurrent) return "current"
  if (!canManage || view === "managed") return "none"
  if (view === "subscribed") return current && !args.cancelScheduled && !args.owesPayment ? "change" : "none"
  return "checkout"
}

/** The plan offered first while choosing: the size picked at signup, else the last plan, else Starter. */
export function suggestedPlan(planId: SubscriptionPlan, trialTier: SelfServePlan | null): SelfServePlan {
  if (trialTier) return trialTier
  return isSelfServePlan(planId) ? planId : "essentials"
}

/** A plan's price in whole dollars for one interval. */
export function planPrice(plan: SelfServePlan, interval: BillingInterval): number {
  return interval === "annual" ? PLANS[plan].annualPrice : PLANS[plan].monthlyPrice
}

/**
 * When the changed plan next renews. Switching between monthly and yearly
 * starts a new period today; otherwise the current period carries on.
 */
export function renewsOn(args: {
  current: PlanChoice
  target: PlanChoice
  currentPeriodEnd: string | null
  now: Date
}): Date | null {
  const { current, target, currentPeriodEnd, now } = args
  if (current.interval !== target.interval) {
    const next = new Date(now)
    if (target.interval === "annual") next.setUTCFullYear(next.getUTCFullYear() + 1)
    else next.setUTCMonth(next.getUTCMonth() + 1)
    return next
  }
  return currentPeriodEnd ? new Date(currentPeriodEnd) : null
}

/** How long a previewed price stays good to confirm (seconds). */
export const PREVIEW_VALID_SECONDS = 30 * 60

/**
 * A proration time sent back from the browser with a confirm. It must be the
 * one we handed out with a preview: whole seconds, not in the future, and
 * recent. Anything else is refused and the person previews again.
 */
export function isValidProrationDate(value: unknown, nowSeconds: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value <= nowSeconds + 5 &&
    value >= nowSeconds - PREVIEW_VALID_SECONDS
  )
}

export type UsageLevel = "unlimited" | "ok" | "near" | "full"

export function usageLevel(used: number, cap: number): UsageLevel {
  if (cap <= 0) return "unlimited"
  if (used >= cap) return "full"
  if (used / cap >= 0.8) return "near"
  return "ok"
}

/** Width of a usage bar, 0–100. */
export function usagePercent(used: number, cap: number): number {
  if (cap <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((used / cap) * 100)))
}
