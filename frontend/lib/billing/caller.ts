import { NextResponse } from "next/server"

import { getCurrentUserOrgWithRole } from "@/lib/auth"
import { canManageBilling } from "@/lib/billing/rules"
import { BillingError } from "@/lib/billing/service"

/**
 * The signed-in caller for a billing route. With `manage`, only owners and
 * admins get through; everyone else gets 403.
 */
export async function billingCaller(
  opts: { manage: boolean }
): Promise<
  | { ok: true; userId: string; orgId: string; role: string; canManage: boolean }
  | { ok: false; response: NextResponse }
> {
  const ctx = await getCurrentUserOrgWithRole()
  if (!ctx) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Unauthorized", details: "Sign in and connect an organization." }, { status: 401 }),
    }
  }
  const canManage = canManageBilling(ctx.role)
  if (opts.manage && !canManage) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Only owners and admins can change billing.", code: "forbidden" }, { status: 403 }),
    }
  }
  return { ok: true, userId: ctx.userId, orgId: ctx.orgId, role: ctx.role, canManage }
}

/** A billing failure as a JSON answer: our own words when we have them, a safe sentence otherwise. */
export function billingErrorResponse(e: unknown, where: string): NextResponse {
  if (e instanceof BillingError) {
    return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
  }
  console.error(`[billing/${where}]`, e)
  return NextResponse.json(
    { error: "Something went wrong with billing. Please try again or email support@vantagedonorai.com." },
    { status: 502 }
  )
}
