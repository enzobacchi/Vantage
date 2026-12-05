import { NextResponse } from "next/server"

import { isToken } from "@/lib/mailings/links"
import { addOptOut, findByToken } from "@/lib/mailings/service"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * PUBLIC, no session: the one-click unsubscribe target that mail programs
 * call from the List-Unsubscribe header (RFC 8058):
 *
 *   POST /api/mailings/unsubscribe?t=<token>   (form body "List-Unsubscribe=One-Click")
 *
 * The 43-character random token is the only credential. The answer is the
 * same 200 whether or not the token exists, so it cannot be used to test
 * tokens, and it never contains an address or a name. A GET (some mail
 * programs open the header link in a browser) is sent to the unsubscribe page.
 *
 * NOTE: `frontend/proxy.ts` must list `/api/mailings/unsubscribe` as exempt
 * from the origin check (mail programs send no Origin) and from the paywall,
 * and `/unsubscribe` as a public page. That edit is made separately.
 */

export const dynamic = "force-dynamic"

const MINUTE_MS = 60 * 1000

function clientAddress(request: Request): string {
  const first = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  return first || "unknown"
}

const ok = () => NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } })

export async function POST(request: Request) {
  // Generous on purpose: mail providers send these from a few shared addresses, and a refused
  // unsubscribe is worse than a busy minute. The token, not this limit, is what protects people.
  const limit = await checkRateLimit(`mailings-v2:unsubscribe:${clientAddress(request)}`, 300, MINUTE_MS)
  if (limit.limited) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": "60" } })
  }

  const t = new URL(request.url).searchParams.get("t") ?? ""
  if (t === "test") return ok()
  if (!isToken(t)) return NextResponse.json({ error: "Invalid link." }, { status: 400 })

  try {
    const admin = createAdminClient()
    const found = await findByToken(admin, t)
    if (found) {
      await addOptOut(admin, {
        orgId: found.orgId,
        emailKey: found.emailKey,
        reason: "unsubscribed",
        mailingId: found.mailingId,
      })
    }
    return ok()
  } catch (e) {
    console.error("[mailings-v2] one-click unsubscribe failed", e)
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 })
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const t = url.searchParams.get("t") ?? ""
  const target = t === "test" || isToken(t) ? `/unsubscribe/${t}` : "/unsubscribe/invalid"
  return NextResponse.redirect(new URL(target, url.origin), 303)
}
