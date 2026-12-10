import { NextResponse } from "next/server"

import { billingCaller, billingErrorResponse } from "@/lib/billing/caller"
import { getBillingDetails } from "@/lib/billing/service"
import { getOrgSubscription } from "@/lib/subscription"

/**
 * GET /api/stripe/details
 * The org's plan as Stripe has it, its card, account credit and last twelve
 * invoices, for Settings → Billing. Any member may read it. An org billed by
 * invoice (Enterprise) gets nothing: its customer id may not exist in Stripe.
 */
export async function GET() {
  const caller = await billingCaller({ manage: false })
  if (!caller.ok) return caller.response

  try {
    // Throws when the row can't be read; the catch answers without database text.
    const sub = await getOrgSubscription(caller.orgId)
    if (sub.planId === "enterprise") {
      return NextResponse.json({ subscription: null, card: null, creditCents: 0, invoices: [] })
    }
    return NextResponse.json(await getBillingDetails(caller.orgId))
  } catch (e) {
    return billingErrorResponse(e, "details")
  }
}
