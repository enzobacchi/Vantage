import { NextRequest, NextResponse } from "next/server"

import { billingCaller, billingErrorResponse } from "@/lib/billing/caller"
import { isSelfServePlan } from "@/lib/billing/price-map"
import { isValidProrationDate } from "@/lib/billing/rules"
import { applyChange, previewChange } from "@/lib/billing/service"
import { readJsonObject } from "@/lib/http"
import { parseBillingInterval } from "@/lib/subscription"

/**
 * POST /api/stripe/change  { plan, interval, confirm?, prorationDate? }
 * Owners and admins only. Without `confirm`: what switching the org's running
 * plan to `plan`/`interval` costs today and after (nothing changes). With
 * `confirm: true` and the `prorationDate` the preview returned: makes the
 * switch, charging any difference now. Amounts are always worked out by
 * Stripe here, never taken from the request.
 */
export async function POST(req: NextRequest) {
  const caller = await billingCaller({ manage: true })
  if (!caller.ok) return caller.response

  const parsed = await readJsonObject(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as { plan?: unknown; interval?: unknown; confirm?: unknown; prorationDate?: unknown }

  const interval = parseBillingInterval(body.interval)
  if (!isSelfServePlan(body.plan) || !interval) {
    return NextResponse.json({ error: "Pick Starter, Growth or Pro, monthly or yearly." }, { status: 400 })
  }
  const target = { plan: body.plan, interval }

  try {
    if (body.confirm !== true) {
      return NextResponse.json({ preview: await previewChange(caller.orgId, target) })
    }
    if (!isValidProrationDate(body.prorationDate, Math.floor(Date.now() / 1000))) {
      return NextResponse.json(
        { error: "That price has expired. Look at the change again to see today's price.", code: "preview_expired" },
        { status: 409 }
      )
    }
    await applyChange(caller.orgId, target, body.prorationDate)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "change")
  }
}
