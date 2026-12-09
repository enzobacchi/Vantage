import { NextResponse } from "next/server"
import { requireUserOrg } from "@/lib/auth"
import {
  SIGNUP_INTERVAL_KEY,
  effectiveDonorCap,
  getOrgSubscription,
  type OrgSubscription,
  parseBillingInterval,
  resolveTrialLimits,
} from "@/lib/subscription"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * GET /api/stripe/status
 * Returns the current org's subscription status and plan details.
 */
export async function GET() {
  const auth = await requireUserOrg()
  if (!auth.ok) return auth.response

  let sub: OrgSubscription
  try {
    sub = await getOrgSubscription(auth.orgId)
  } catch (error) {
    console.error("[stripe/status] subscription read failed", error)
    return NextResponse.json({ error: "Could not load billing information" }, { status: 503 })
  }
  const plan = resolveTrialLimits(sub.planId, sub.trialTier)

  // Get current usage counts
  const admin = createAdminClient()
  const now = new Date()
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()

  const [donorCount, aiUsage, chatUsage, preferredInterval] = await Promise.all([
    admin
      .from("donors")
      .select("id", { count: "exact", head: true })
      .eq("org_id", auth.orgId)
      .then((r) => r.count ?? 0),
    admin
      .from("subscription_usage")
      .select("count")
      .eq("org_id", auth.orgId)
      .eq("metric", "ai_insights")
      .gte("period_start", periodStart)
      .single()
      .then((r) => r.data?.count ?? 0),
    admin
      .from("subscription_usage")
      .select("count")
      .eq("org_id", auth.orgId)
      .eq("metric", "chat_messages")
      .gte("period_start", periodStart)
      .single()
      .then((r) => r.data?.count ?? 0),
    // Monthly or yearly as this person picked on the website at signup, so
    // the billing page opens on it. Only a nicety: any failure reads as none.
    admin.auth.admin
      .getUserById(auth.userId)
      .then((r) => parseBillingInterval(r.data?.user?.user_metadata?.[SIGNUP_INTERVAL_KEY]))
      .catch(() => null),
  ])

  // Check if org has a Stripe customer (can access portal)
  const { data: org } = await admin
    .from("organizations")
    .select("stripe_customer_id")
    .eq("id", auth.orgId)
    .single()

  return NextResponse.json({
    subscription: {
      planId: sub.planId,
      trialTier: sub.trialTier,
      planName: plan.name,
      status: sub.status,
      trialEndsAt: sub.trialEndsAt,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    },
    limits: {
      // The cap actually enforced (Enterprise included), not the nominal 0.
      maxDonors: effectiveDonorCap(plan.maxDonors),
      maxAiInsightsPerMonth: plan.maxAiInsightsPerMonth,
      maxChatMessagesPerMonth: plan.maxChatMessagesPerMonth,
    },
    usage: {
      donors: donorCount,
      aiInsights: aiUsage,
      chatMessages: chatUsage,
    },
    plan: {
      name: plan.name,
      description: plan.description,
      monthlyPrice: plan.monthlyPrice,
      features: plan.features,
    },
    hasStripeCustomer: !!org?.stripe_customer_id,
    preferredInterval,
  })
}
