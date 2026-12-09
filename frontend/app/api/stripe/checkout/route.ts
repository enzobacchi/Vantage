import { NextRequest, NextResponse } from "next/server"
import { billingCaller } from "@/lib/billing/caller"
import { assertCanStartCheckout, BillingError, expireOpenCheckouts } from "@/lib/billing/service"
import { readJsonObject } from "@/lib/http"
import { getStripe, getOrCreateStripeCustomer } from "@/lib/stripe"
import { getStripePriceId, type BillingInterval } from "@/lib/subscription"
import { createAdminClient } from "@/lib/supabase/admin"
import type { SubscriptionPlan } from "@/types/database"

const VALID_PLANS: SubscriptionPlan[] = ["essentials", "growth", "pro"]
const VALID_INTERVALS: BillingInterval[] = ["monthly", "annual"]

/**
 * POST /api/stripe/checkout
 * Creates a Stripe Checkout session to start a paid plan (from a trial or after
 * a plan ended). Owners and admins only. An org that already has a running or
 * owed subscription is refused with 409: it changes plan through
 * /api/stripe/change, because a second Checkout would bill it twice. So is a
 * plan set up by hand. Older unpaid Checkout pages are expired first, so two
 * tabs cannot both be paid.
 */
export async function POST(req: NextRequest) {
  const auth = await billingCaller({ manage: true })
  if (!auth.ok) return auth.response

  const parsed = await readJsonObject(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as { plan?: string; interval?: string }
  const plan = body.plan as SubscriptionPlan | undefined
  const interval = (body.interval ?? "monthly") as BillingInterval

  if (!plan || !VALID_PLANS.includes(plan)) {
    return NextResponse.json(
      { error: "Invalid plan. Must be one of: essentials, growth, pro" },
      { status: 400 }
    )
  }
  if (!VALID_INTERVALS.includes(interval)) {
    return NextResponse.json(
      { error: "Invalid interval. Must be one of: monthly, annual" },
      { status: 400 }
    )
  }

  try {
    await assertCanStartCheckout(auth.orgId)

    const admin = createAdminClient()

    // Get org name and user email for Stripe customer
    const { data: org } = await admin
      .from("organizations")
      .select("name")
      .eq("id", auth.orgId)
      .single()

    const { data: userData } = await admin.auth.admin.getUserById(auth.userId)
    const email = userData?.user?.email ?? ""

    const customerId = await getOrCreateStripeCustomer(
      auth.orgId,
      org?.name ?? "Organization",
      email
    )

    await expireOpenCheckouts(customerId)

    const stripe = getStripe()
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000"
    const priceId = getStripePriceId(
      plan as Exclude<SubscriptionPlan, "trial" | "enterprise">,
      interval
    )

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${appUrl}/settings?tab=billing&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${appUrl}/settings?tab=billing`,
      subscription_data: {
        metadata: { org_id: auth.orgId, plan_id: plan },
      },
      metadata: { org_id: auth.orgId, plan_id: plan },
    })

    return NextResponse.json({ url: session.url })
  } catch (err) {
    if (err instanceof BillingError) {
      return NextResponse.json({ error: err.message, code: err.code }, { status: err.status })
    }
    console.error("[stripe/checkout] Error creating checkout session:", err)
    const message = err instanceof Error ? err.message : "Unknown error"
    if (message.startsWith("Missing STRIPE_PRICE_")) {
      return NextResponse.json(
        {
          error:
            "Billing isn't fully configured for this plan yet. Please contact support.",
          code: "price_missing",
        },
        { status: 500 }
      )
    }
    // Stripe's own wording stays in the server log.
    return NextResponse.json({ error: "Could not start checkout. Please try again." }, { status: 500 })
  }
}
