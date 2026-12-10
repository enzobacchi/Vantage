import Stripe from "stripe"

import { planForPrice, priceEnvKey, type SelfServePlan } from "@/lib/billing/price-map"
import { billingView, changeKind, renewsOn, type PlanChoice } from "@/lib/billing/rules"
import { getStripe } from "@/lib/stripe"
import { subscriptionRowFromStripe } from "@/lib/stripe-subscription-sync"
import { createAdminClient } from "@/lib/supabase/admin"
import type { SubscriptionPlan, SubscriptionStatus } from "@/types/database"

/**
 * Every Stripe call behind Settings → Billing (server only). Each function
 * takes the org id from the caller's session and reads the org's own Stripe
 * customer and subscription from the database; nothing here trusts an id or
 * an amount sent from the browser.
 */

type Admin = ReturnType<typeof createAdminClient>

export type BillingLink = {
  customerId: string | null
  subscriptionId: string | null
  planId: string | null
}

/** The org's Stripe customer and subscription ids, as stored. */
export async function loadBillingLink(orgId: string, admin: Admin = createAdminClient()): Promise<BillingLink> {
  const [{ data: org }, { data: sub }] = await Promise.all([
    admin.from("organizations").select("stripe_customer_id").eq("id", orgId).single(),
    admin.from("subscriptions").select("stripe_subscription_id, plan_id").eq("org_id", orgId).maybeSingle(),
  ])
  return {
    customerId: org?.stripe_customer_id ?? null,
    subscriptionId: sub?.stripe_subscription_id ?? null,
    planId: sub?.plan_id ?? null,
  }
}

export type CardSummary = { brand: string; last4: string; expMonth: number; expYear: number }

export type InvoiceSummary = {
  id: string
  number: string | null
  createdAt: string
  amountCents: number
  status: string | null
  hostedUrl: string | null
  pdfUrl: string | null
}

export type SubscriptionSummary = {
  plan: SelfServePlan | null
  interval: "monthly" | "annual" | null
  renewalCents: number | null
  status: Stripe.Subscription.Status
  cancelAtPeriodEnd: boolean
  currentPeriodEnd: string | null
}

export type BillingDetails = {
  subscription: SubscriptionSummary | null
  card: CardSummary | null
  /** Credit on the account (cents) that will come off the next bills. */
  creditCents: number
  invoices: InvoiceSummary[]
}

export class BillingError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string
  ) {
    super(message)
  }
}

function cardOf(pm: string | Stripe.PaymentMethod | null | undefined): CardSummary | null {
  if (!pm || typeof pm === "string" || !pm.card) return null
  return { brand: pm.card.brand, last4: pm.card.last4, expMonth: pm.card.exp_month, expYear: pm.card.exp_year }
}

/**
 * The live subscription that belongs to this org: the stored id, retrieved
 * from Stripe, and only if it is billed to the org's own customer.
 */
async function liveSubscription(link: BillingLink, stripe: Stripe): Promise<Stripe.Subscription | null> {
  if (!link.subscriptionId || !link.customerId) return null
  try {
    const sub = await stripe.subscriptions.retrieve(link.subscriptionId, { expand: ["default_payment_method"] })
    const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id
    if (customer !== link.customerId) return null
    return sub
  } catch (e) {
    if (e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing") return null
    throw e
  }
}

function periodEndOf(sub: Stripe.Subscription): string | null {
  const item = sub.items.data[0]
  return item ? new Date(item.current_period_end * 1000).toISOString() : null
}

/** Plan, card, credit and invoices for the page. Enterprise orgs never get here (see the route). */
export async function getBillingDetails(orgId: string): Promise<BillingDetails> {
  const link = await loadBillingLink(orgId)
  if (!link.customerId) return { subscription: null, card: null, creditCents: 0, invoices: [] }
  const stripe = getStripe()

  let customer: Stripe.Customer | Stripe.DeletedCustomer
  try {
    customer = await stripe.customers.retrieve(link.customerId, {
      expand: ["invoice_settings.default_payment_method"],
    })
  } catch (e) {
    // A customer id that is not in this Stripe account (set up by hand): nothing to show.
    if (e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing") {
      return { subscription: null, card: null, creditCents: 0, invoices: [] }
    }
    throw e
  }
  if (customer.deleted) return { subscription: null, card: null, creditCents: 0, invoices: [] }

  const [sub, invoiceList] = await Promise.all([
    liveSubscription(link, stripe),
    stripe.invoices.list({ customer: link.customerId, limit: 12 }),
  ])

  let subscription: SubscriptionSummary | null = null
  if (sub && sub.status !== "canceled" && sub.status !== "incomplete_expired") {
    const item = sub.items.data[0]
    const choice = planForPrice(item?.price.id)
    subscription = {
      plan: choice?.plan ?? null,
      interval: choice?.interval ?? (item?.price.recurring?.interval === "year" ? "annual" : "monthly"),
      renewalCents: item?.price.unit_amount ?? null,
      status: sub.status,
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      currentPeriodEnd: periodEndOf(sub),
    }
  }

  return {
    subscription,
    card: cardOf(sub?.default_payment_method) ?? cardOf(customer.invoice_settings?.default_payment_method),
    // Stripe keeps credit as a negative balance.
    creditCents: customer.balance < 0 ? -customer.balance : 0,
    invoices: invoiceList.data
      .filter((inv) => inv.status !== "draft")
      .map((inv) => ({
        id: inv.id ?? "",
        number: inv.number ?? null,
        createdAt: new Date(inv.created * 1000).toISOString(),
        amountCents: inv.total,
        status: inv.status ?? null,
        hostedUrl: inv.hosted_invoice_url ?? null,
        pdfUrl: inv.invoice_pdf ?? null,
      })),
  }
}

function priceIdFor(target: PlanChoice): string {
  const id = process.env[priceEnvKey(target.plan, target.interval)]?.trim()
  if (!id) throw new BillingError("Billing isn't fully set up for this plan yet. Please contact support.", 500, "price_missing")
  return id
}

type ChangeContext = {
  stripe: Stripe
  sub: Stripe.Subscription
  item: Stripe.SubscriptionItem
  current: PlanChoice
  targetPriceId: string
}

/** Load and check everything a plan change needs; refuse anything that should not be changed here. */
async function changeContext(orgId: string, target: PlanChoice): Promise<ChangeContext> {
  const link = await loadBillingLink(orgId)
  if (link.planId === "enterprise") {
    throw new BillingError("Your plan is billed by invoice. Email support@vantagedonorai.com to change it.", 409, "enterprise")
  }
  const stripe = getStripe()
  const sub = await liveSubscription(link, stripe)
  if (!sub || !["active", "trialing"].includes(sub.status)) {
    throw new BillingError("There is no running plan to change. Pick a plan instead.", 409, "no_subscription")
  }
  if (sub.cancel_at_period_end) {
    throw new BillingError("Your plan is set to end. Keep your plan first, then switch.", 409, "cancel_scheduled")
  }
  if (sub.items.data.length !== 1) {
    throw new BillingError("This plan can't be changed here. Email support@vantagedonorai.com.", 409, "multi_item")
  }
  const item = sub.items.data[0]
  const current = planForPrice(item.price.id)
  if (!current) {
    throw new BillingError("This plan can't be changed here. Email support@vantagedonorai.com.", 409, "unknown_price")
  }
  if (changeKind(current, target) === "same") {
    throw new BillingError("You're already on this plan.", 409, "same_plan")
  }
  return { stripe, sub, item, current, targetPriceId: priceIdFor(target) }
}

export type ChangePreview = {
  amountDueCents: number
  creditCents: number
  /** Credit already on the account that pays part or all of today's charge. */
  creditUsedCents: number
  renewalCents: number
  renewsOn: string | null
  prorationDate: number
}

/** What switching to `target` costs today and after, without changing anything. */
export async function previewChange(orgId: string, target: PlanChoice): Promise<ChangePreview> {
  const { stripe, sub, item, current, targetPriceId } = await changeContext(orgId, target)
  const prorationDate = Math.floor(Date.now() / 1000)
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id
  const [preview, price] = await Promise.all([
    stripe.invoices.createPreview({
      customer,
      subscription: sub.id,
      subscription_details: {
        items: [{ id: item.id, price: targetPriceId }],
        proration_behavior: "always_invoice",
        proration_date: prorationDate,
      },
    }),
    stripe.prices.retrieve(targetPriceId),
  ])
  const renews = renewsOn({ current, target, currentPeriodEnd: periodEndOf(sub), now: new Date(prorationDate * 1000) })
  const amountDue = Math.max(0, preview.amount_due)
  return {
    amountDueCents: amountDue,
    creditUsedCents: preview.total > amountDue ? preview.total - amountDue : 0,
    // A change worth less than what is left becomes credit on the account.
    creditCents: preview.total < 0 ? -preview.total : 0,
    renewalCents: price.unit_amount ?? 0,
    renewsOn: renews ? renews.toISOString() : null,
    prorationDate,
  }
}

/**
 * Switch the org's one subscription to `target` now. Any difference is
 * invoiced at once and charged to the card on file; if the charge fails,
 * Stripe leaves the subscription as it was (`error_if_incomplete`). The
 * subscriptions row is written here too, so the page is right without
 * waiting for the webhook.
 */
export async function applyChange(orgId: string, target: PlanChoice, prorationDate: number): Promise<void> {
  const { stripe, sub, item, targetPriceId } = await changeContext(orgId, target)
  let updated: Stripe.Subscription
  try {
    updated = await stripe.subscriptions.update(sub.id, {
      items: [{ id: item.id, price: targetPriceId }],
      proration_behavior: "always_invoice",
      proration_date: prorationDate,
      payment_behavior: "error_if_incomplete",
      metadata: { ...sub.metadata, org_id: orgId, plan_id: target.plan },
    })
  } catch (e) {
    if (e instanceof Stripe.errors.StripeCardError) {
      throw new BillingError(
        "Your card was declined, so nothing changed. Update your card and try again.",
        402,
        "card_declined"
      )
    }
    // The plan renewed since the preview, so its date is before this period.
    if (e instanceof Stripe.errors.StripeInvalidRequestError && e.param === "proration_date") {
      throw new BillingError("That price has expired. Here is today's price.", 409, "preview_expired")
    }
    throw e
  }
  const admin = createAdminClient()
  const { error } = await admin
    .from("subscriptions")
    .upsert(subscriptionRowFromStripe(orgId, target.plan, updated), { onConflict: "org_id" })
  // Stripe has changed; the webhook will write the row if this did not.
  if (error) console.error(`[billing] switched ${updated.id} but could not save the row for org ${orgId}:`, error.message)
}

/** Set the plan to end at the close of this period, or undo that. */
export async function setCancelAtPeriodEnd(orgId: string, cancel: boolean): Promise<void> {
  const link = await loadBillingLink(orgId)
  if (link.planId === "enterprise") {
    throw new BillingError("Your plan is billed by invoice. Email support@vantagedonorai.com to change it.", 409, "enterprise")
  }
  const stripe = getStripe()
  const sub = await liveSubscription(link, stripe)
  if (!sub || !["active", "trialing", "past_due"].includes(sub.status)) {
    throw new BillingError("There is no running plan to change.", 409, "no_subscription")
  }
  const updated = await stripe.subscriptions.update(sub.id, { cancel_at_period_end: cancel })
  const plan = planForPrice(updated.items.data[0]?.price.id)?.plan
  const admin = createAdminClient()
  const { error } = plan
    ? await admin.from("subscriptions").upsert(subscriptionRowFromStripe(orgId, plan, updated), { onConflict: "org_id" })
    : await admin
        .from("subscriptions")
        .update({ cancel_at_period_end: updated.cancel_at_period_end, updated_at: new Date().toISOString() })
        .eq("org_id", orgId)
  if (error) console.error(`[billing] updated ${updated.id} but could not save the row for org ${orgId}:`, error.message)
}

/**
 * Refuse Checkout for an org that must not start a second plan: one set up by
 * hand (Enterprise, or a paid plan with no Stripe subscription), or one whose
 * customer already has a live subscription.
 */
export async function assertCanStartCheckout(orgId: string): Promise<void> {
  const admin = createAdminClient()
  const { data } = await admin
    .from("subscriptions")
    .select("plan_id, status, trial_ends_at, stripe_subscription_id")
    .eq("org_id", orgId)
    .maybeSingle()
  const row = data as { plan_id: SubscriptionPlan; status: SubscriptionStatus; trial_ends_at: string | null; stripe_subscription_id: string | null } | null
  if (
    row &&
    billingView(
      { planId: row.plan_id, status: row.status, trialEndsAt: row.trial_ends_at, hasStripeSubscription: !!row.stripe_subscription_id },
      new Date()
    ) === "managed"
  ) {
    throw new BillingError("Your plan is set up directly with us. Email support@vantagedonorai.com to change it.", 409, "managed")
  }
  if (await hasLiveSubscription(orgId)) {
    throw new BillingError("You already have a plan. Switch plans on the Billing page instead.", 409, "already_subscribed")
  }
}

/**
 * Expire the customer's unpaid Checkout pages, so only the newest can be paid:
 * two tabs of Checkout would otherwise make two subscriptions.
 */
export async function expireOpenCheckouts(customerId: string): Promise<void> {
  const stripe = getStripe()
  const open = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 20 })
  for (const session of open.data) {
    await stripe.checkout.sessions.expire(session.id).catch((e: unknown) => {
      // Paid or expired a moment ago: the webhook and the live-plan check cover a paid one.
      console.warn(`[billing] could not expire checkout ${session.id}:`, e instanceof Error ? e.message : e)
    })
  }
}

/**
 * True when the org's Stripe customer already has a subscription that is
 * running or owed. Checkout refuses then, so nobody is billed twice. Asks
 * Stripe by customer rather than trusting the stored id, which a slow
 * webhook may not have written yet.
 */
export async function hasLiveSubscription(orgId: string): Promise<boolean> {
  const link = await loadBillingLink(orgId)
  if (!link.customerId) return false
  try {
    const list = await getStripe().subscriptions.list({ customer: link.customerId, status: "all", limit: 20 })
    return list.data.some((s) => ["active", "trialing", "past_due", "unpaid", "incomplete", "paused"].includes(s.status))
  } catch (e) {
    if (e instanceof Stripe.errors.StripeInvalidRequestError && e.code === "resource_missing") return false
    throw e
  }
}
