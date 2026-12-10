import { NextRequest, NextResponse } from "next/server"
import { planForPrice } from "@/lib/billing/price-map"
import { getStripe } from "@/lib/stripe"
import { createAdminClient } from "@/lib/supabase/admin"
import { notifySystemAlert } from "@/lib/notifications"
import {
  getSubPeriodDates,
  mapStripeStatus,
  sanitizePlanId,
  subscriptionRowFromStripe,
} from "@/lib/stripe-subscription-sync"
import Stripe from "stripe"
import { thankAfterCheckout } from "@/lib/trial-emails/service"

/**
 * POST /api/stripe/webhook
 * Handles Stripe webhook events for subscription lifecycle.
 * Must be excluded from body parsing — needs raw body for signature verification.
 */
export async function POST(req: NextRequest) {
  const stripe = getStripe()
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim()
  if (!webhookSecret) {
    return NextResponse.json({ error: "Webhook secret not configured" }, { status: 500 })
  }

  const body = await req.text()
  const sig = req.headers.get("stripe-signature")
  if (!sig) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 })
  }

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, sig, webhookSecret)
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 })
  }

  const admin = createAdminClient()

  // Idempotency claim: the first delivery of an event wins; Stripe retries
  // and duplicate deliveries become no-ops. If processing below throws, the
  // claim is released so Stripe's retry can reprocess.
  const { error: claimError } = await admin.from("stripe_webhook_events").insert({
    event_id: event.id,
    event_type: event.type,
    stripe_subscription_id: extractSubscriptionId(event),
    event_created: new Date(event.created * 1000).toISOString(),
  })
  if (claimError) {
    if (claimError.code === "23505") {
      return NextResponse.json({ received: true, duplicate: true })
    }
    if (claimError.code === "42P01") {
      // Table not provisioned yet (migration pending) — process without
      // idempotency protection rather than dropping billing events.
      console.warn(
        "[Stripe webhook] stripe_webhook_events table missing — run migration 20260702000001. Processing without dedup."
      )
    } else {
      console.error("[Stripe webhook] event claim failed:", claimError.message)
      return NextResponse.json({ error: "Event store unavailable" }, { status: 500 })
    }
  }

  try {
    await handleEvent(event, admin)
  } catch (e) {
    console.error(`[Stripe webhook] processing failed for ${event.id} (${event.type}):`, e)
    await admin.from("stripe_webhook_events").delete().eq("event_id", event.id)
    return NextResponse.json({ error: "Processing failed" }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}

/** The self-serve plan a subscription's (single) price stands for, from the STRIPE_PRICE_* values. */
function planFromSubscription(sub: Stripe.Subscription) {
  return planForPrice(sub.items?.data?.[0]?.price?.id)?.plan
}

/** Pull the Stripe subscription id out of the event payload, if any. */
function extractSubscriptionId(event: Stripe.Event): string | null {
  const obj = event.data.object as unknown as Record<string, unknown>
  if (event.type.startsWith("customer.subscription.")) {
    return typeof obj.id === "string" ? obj.id : null
  }
  if (event.type.startsWith("checkout.session.")) {
    return typeof obj.subscription === "string" ? obj.subscription : null
  }
  return null
}

/**
 * How this subscription stands to the org's row:
 * - "own": the row names it, or names none yet (a new plan whose checkout
 *   event is still on its way).
 * - "relink": the row names another subscription that has ended, so this one
 *   is the org's plan now (a re-subscribe whose checkout event was lost).
 * - "foreign": the row names another subscription that is still running. A
 *   second subscription carrying the same org id (a double checkout) must
 *   never overwrite the row, and its cancellation must never end the org's
 *   real plan.
 */
async function subscriptionStanding(
  admin: ReturnType<typeof createAdminClient>,
  orgId: string,
  subId: string
): Promise<"own" | "relink" | "foreign"> {
  const { data } = await admin
    .from("subscriptions")
    .select("stripe_subscription_id, status")
    .eq("org_id", orgId)
    .maybeSingle()
  const row = data as { stripe_subscription_id: string | null; status: string | null } | null
  const linked = row?.stripe_subscription_id ?? null
  if (!linked || linked === subId) return "own"
  return row?.status === "canceled" ? "relink" : "foreign"
}

/**
 * True when a newer subscription lifecycle event for the same subscription
 * was already processed — the delayed event must not overwrite newer state
 * (e.g. an `updated` arriving after `deleted` would resurrect a canceled sub).
 */
async function isStaleSubscriptionEvent(
  admin: ReturnType<typeof createAdminClient>,
  event: Stripe.Event,
  stripeSubId: string
): Promise<boolean> {
  const { data } = await admin
    .from("stripe_webhook_events")
    .select("event_id")
    .eq("stripe_subscription_id", stripeSubId)
    .in("event_type", ["customer.subscription.updated", "customer.subscription.deleted"])
    .neq("event_id", event.id)
    .gt("event_created", new Date(event.created * 1000).toISOString())
    .limit(1)
  return (data?.length ?? 0) > 0
}

async function handleEvent(event: Stripe.Event, admin: ReturnType<typeof createAdminClient>) {
  const stripe = getStripe()

  switch (event.type) {
    // Checkout completed — create or update subscription record.
    // For in-app checkout, org_id is in metadata. For Payment Link purchases
    // (website), org_id is missing — the link-stripe-checkout endpoint handles
    // those when the user creates their account, so we skip gracefully.
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session
      const orgId = session.metadata?.org_id
      const stripeSubId = typeof session.subscription === "string" ? session.subscription : null

      // No org_id means this is a Payment Link purchase — skip, the signup
      // flow will handle linking via /api/auth/link-stripe-checkout
      if (!orgId || !stripeSubId) break

      // Expand items to get period dates (Stripe API 2026-02-25)
      // `items` (with period dates, API 2026-02-25) is included by default.
      const stripeSub = await stripe.subscriptions.retrieve(stripeSubId)
      const planId = planFromSubscription(stripeSub) ?? sanitizePlanId(session.metadata?.plan_id)
      if (!planId) break

      await admin
        .from("subscriptions")
        .upsert(subscriptionRowFromStripe(orgId, planId, stripeSub), { onConflict: "org_id" })
      // Once per organisation, whether this or the billing page's confirm records it first.
      await thankAfterCheckout(orgId)
      break
    }

    // Subscription updated (renewal, plan change, cancellation).
    // If org_id is missing in metadata, try to find the org by stripe_subscription_id
    // as a fallback (covers edge cases where metadata wasn't stamped yet).
    case "customer.subscription.updated": {
      const sub = event.data.object as Stripe.Subscription
      if (await isStaleSubscriptionEvent(admin, event, sub.id)) break
      let orgId = sub.metadata?.org_id
      // The price says which plan this is, wherever it was changed; the
      // metadata is only a fallback for a price we don't recognise.
      const planId = planFromSubscription(sub) ?? sanitizePlanId(sub.metadata?.plan_id)

      // Fallback: look up org by stripe_subscription_id
      if (!orgId) {
        const { data: existing } = await admin
          .from("subscriptions")
          .select("org_id")
          .eq("stripe_subscription_id", sub.id)
          .single()
        orgId = existing?.org_id
      }
      if (!orgId) break
      const standing = await subscriptionStanding(admin, orgId, sub.id)
      if (standing === "foreign") {
        console.warn(`[stripe/webhook] ignored ${event.type} for ${sub.id}: org ${orgId} is linked to another running subscription`)
        break
      }

      const { periodStart, periodEnd } = getSubPeriodDates(sub)

      await admin
        .from("subscriptions")
        .update({
          ...(standing === "relink" && { stripe_subscription_id: sub.id }),
          ...(planId && { plan_id: planId }),
          status: mapStripeStatus(sub.status),
          current_period_start: periodStart,
          current_period_end: periodEnd,
          cancel_at_period_end: sub.cancel_at_period_end,
          trial_ends_at: sub.trial_end
            ? new Date(sub.trial_end * 1000).toISOString()
            : null,
          updated_at: new Date().toISOString(),
        })
        .eq("org_id", orgId)
      break
    }

    // Subscription canceled/deleted
    case "customer.subscription.deleted": {
      const sub = event.data.object as Stripe.Subscription
      if (await isStaleSubscriptionEvent(admin, event, sub.id)) break
      let orgId = sub.metadata?.org_id

      // Fallback: look up org by stripe_subscription_id
      if (!orgId) {
        const { data: existing } = await admin
          .from("subscriptions")
          .select("org_id")
          .eq("stripe_subscription_id", sub.id)
          .single()
        orgId = existing?.org_id
      }
      if (!orgId) break
      // Only the linked subscription ends the org's plan; "relink" here is a
      // second ended subscription, and the row already says canceled.
      if ((await subscriptionStanding(admin, orgId, sub.id)) !== "own") {
        console.warn(`[stripe/webhook] ignored ${event.type} for ${sub.id}: org ${orgId} is linked to another subscription`)
        break
      }

      await admin
        .from("subscriptions")
        .update({
          status: "canceled",
          cancel_at_period_end: false,
          updated_at: new Date().toISOString(),
        })
        .eq("org_id", orgId)
      break
    }

    // Invoice payment failed
    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice
      // In Stripe v20+, subscription is under parent.subscription_details
      const subDetails = invoice.parent?.subscription_details
      const subId =
        typeof subDetails?.subscription === "string"
          ? subDetails.subscription
          : typeof subDetails?.subscription === "object"
            ? subDetails.subscription?.id
            : null
      if (!subId) break

      const { data: subRow } = await admin
        .from("subscriptions")
        .update({
          status: "past_due",
          updated_at: new Date().toISOString(),
        })
        .eq("stripe_subscription_id", subId)
        .select("org_id")
        .single()

      if (subRow?.org_id) {
        void notifySystemAlert(subRow.org_id, "Payment failed", "Your latest payment failed. Please update your payment method in billing settings to avoid service interruption.").catch(console.error)
      }
      break
    }
  }
}
