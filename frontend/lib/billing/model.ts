import { PLANS, type BillingInterval } from "@/lib/subscription"
import { SELF_SERVE_PLANS, type SelfServePlan } from "@/lib/billing/price-map"
import {
  changeKind,
  owesPayment,
  planPrice,
  rowAction,
  suggestedPlan,
  usageLevel,
  usagePercent,
  type BillingView,
  type ChangeKind,
  type PlanChoice,
  type RowAction,
  type UsageLevel,
} from "@/lib/billing/rules"
import { managedNote, statusLabel, summarySentence, type SummaryFacts } from "@/lib/billing/words"
import type { SubscriptionPlan, SubscriptionStatus } from "@/types/database"

/**
 * One description of the Billing page, worked out from the status and the
 * Stripe details. Both the v1 and the v2 page draw this, so they can never
 * disagree about what a person may do. Pure.
 */

export type ModelInput = {
  status: {
    subscription: {
      planId: SubscriptionPlan
      planName: string
      status: string
      trialEndsAt: string | null
      currentPeriodEnd: string | null
      cancelAtPeriodEnd: boolean
    }
    limits: { maxDonors: number; maxChatMessagesPerMonth: number }
    usage: { donors: number; chatMessages: number }
    billing: { view: BillingView; canManage: boolean; trialTier: SelfServePlan | null }
  }
  /** Null while the Stripe details load or when they failed. */
  stripe: {
    plan: SelfServePlan | null
    interval: BillingInterval | null
    renewalCents: number | null
    cancelAtPeriodEnd: boolean
    currentPeriodEnd: string | null
  } | null
  interval: BillingInterval
  now: Date
  timeZone?: string
}

export type PlanRow = {
  plan: SelfServePlan
  name: string
  description: string
  limits: string
  price: number
  interval: BillingInterval
  action: RowAction
  /** Set when `action` is "change". */
  kind: Exclude<ChangeKind, "same"> | null
  /** The plan offered first while choosing (gets the page's one filled button). */
  suggested: boolean
}

export type Usage = { used: number; cap: number; level: UsageLevel; percent: number }

export type BillingModel = {
  view: BillingView
  canManage: boolean
  planName: string
  summary: string
  statusLabel: string
  /** For a managed plan, the line shown in place of prices and buttons. */
  note: string | null
  owesPayment: boolean
  cancelScheduled: boolean
  currentPeriodEnd: string | null
  current: PlanChoice | null
  rows: PlanRow[]
  people: Usage
  scout: Usage
  /** Whether to show the plan list, the payment and invoice sections and the cancel button. */
  shows: { plans: boolean; payment: boolean; invoices: boolean; cancel: boolean }
}

export function limitsLine(plan: SelfServePlan): string {
  const p = PLANS[plan]
  return `${p.maxDonors.toLocaleString("en-US")} people · ${p.maxChatMessagesPerMonth.toLocaleString("en-US")} Scout messages a month`
}

export function billingModel(input: ModelInput): BillingModel {
  const { status, stripe, interval, now, timeZone } = input
  const sub = status.subscription
  const view = status.billing.view
  const canManage = status.billing.canManage
  const owes = owesPayment(sub.status as SubscriptionStatus)
  const cancelScheduled = stripe?.cancelAtPeriodEnd ?? sub.cancelAtPeriodEnd
  const currentPeriodEnd = stripe?.currentPeriodEnd ?? sub.currentPeriodEnd
  const current: PlanChoice | null =
    view === "subscribed" && stripe?.plan && stripe.interval ? { plan: stripe.plan, interval: stripe.interval } : null
  const suggested = view === "trial" || view === "locked" ? suggestedPlan(sub.planId, status.billing.trialTier) : null

  const facts: SummaryFacts = {
    view,
    planName: sub.planName,
    interval: current?.interval ?? null,
    renewalCents: stripe?.renewalCents ?? null,
    currentPeriodEnd,
    cancelAtPeriodEnd: cancelScheduled,
    owesPayment: owes,
    trialEndsAt: sub.trialEndsAt,
    trialSizeName: status.billing.trialTier ? PLANS[status.billing.trialTier].name : null,
    invoiced: sub.planId === "enterprise",
    now,
    timeZone,
  }

  const rows: PlanRow[] = SELF_SERVE_PLANS.map((plan) => {
    const target = { plan, interval }
    const action = rowAction({ view, canManage, current, target, cancelScheduled, owesPayment: owes })
    const kind = action === "change" && current ? changeKind(current, target) : null
    return {
      plan,
      name: PLANS[plan].name,
      description: PLANS[plan].description,
      limits: limitsLine(plan),
      price: planPrice(plan, interval),
      interval,
      action,
      kind: kind === "same" ? null : kind,
      suggested: plan === suggested && canManage,
    }
  })

  const usage = (used: number, cap: number): Usage => ({
    used,
    cap,
    level: usageLevel(used, cap),
    percent: usagePercent(used, cap),
  })

  const selfServe = view !== "managed"
  return {
    view,
    canManage,
    planName: sub.planName,
    summary: summarySentence(facts),
    statusLabel: statusLabel(facts),
    note: view === "managed" ? managedNote(facts.invoiced) : null,
    owesPayment: owes,
    cancelScheduled,
    currentPeriodEnd,
    current,
    rows,
    people: usage(status.usage.donors, status.limits.maxDonors),
    scout: usage(status.usage.chatMessages, status.limits.maxChatMessagesPerMonth),
    shows: {
      plans: selfServe,
      payment: view === "subscribed",
      invoices: selfServe,
      cancel: view === "subscribed" && canManage && !cancelScheduled && !owes,
    },
  }
}
