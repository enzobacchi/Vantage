import { NextRequest, NextResponse } from "next/server"

import { billingCaller, billingErrorResponse } from "@/lib/billing/caller"
import { setCancelAtPeriodEnd } from "@/lib/billing/service"
import { readJsonObject } from "@/lib/http"

/**
 * POST /api/stripe/cancel  { action: "cancel" | "resume" }
 * Owners and admins only. "cancel" ends the plan when the paid period ends
 * (nothing is refunded, everything keeps working until then); "resume" undoes it.
 */
export async function POST(req: NextRequest) {
  const caller = await billingCaller({ manage: true })
  if (!caller.ok) return caller.response

  const parsed = await readJsonObject(req)
  if (!parsed.ok) return parsed.response
  const action = (parsed.body as { action?: unknown }).action
  if (action !== "cancel" && action !== "resume") {
    return NextResponse.json({ error: 'action must be "cancel" or "resume"' }, { status: 400 })
  }

  try {
    await setCancelAtPeriodEnd(caller.orgId, action === "cancel")
    return NextResponse.json({ ok: true })
  } catch (e) {
    return billingErrorResponse(e, "cancel")
  }
}
