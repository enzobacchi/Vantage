import { createServerClient } from "@supabase/ssr"
import { type NextRequest, NextResponse } from "next/server"

import {
  GATE_COOKIE_NAME,
  GATE_COOKIE_TTL_MS,
  gateCookieSecret,
  readGateCookie,
  signGateCookie,
} from "@/lib/gate-cookie"

// Routes that do NOT require an active subscription
const PUBLIC_PATHS = ["/login", "/signup", "/auth", "/terms", "/privacy", "/settings", "/docs", "/unsubscribe"]

const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"])

// Webhook/cron endpoints that receive external calls (not subject to CSRF)
const CSRF_EXEMPT = [
  "/api/stripe/webhook",
  "/api/cron/sync",
  "/api/cron/digest",
  "/api/mailings/unsubscribe", // one-click unsubscribe from a mail program: no Origin header; the token is the proof
]

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"))
}

function isAllowedOrigin(origin: string | null, requestUrl: URL): boolean {
  if (!origin) return false
  if (origin === requestUrl.origin) return true
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (appUrl) {
    try {
      if (origin === new URL(appUrl).origin) return true
    } catch { /* invalid URL */ }
  }
  if (process.env.NODE_ENV === "development") {
    try {
      const h = new URL(origin).hostname
      if (h === "localhost" || h === "127.0.0.1") return true
    } catch { return false }
  }
  return false
}

/**
 * Development only: when NEXT_PUBLIC_SUPABASE_URL points at a local Supabase
 * stack (`supabase start`), the browser must be allowed to reach it. Returns
 * nothing in production or for any non-local address.
 */
function localSupabaseOrigins(): string {
  if (process.env.NODE_ENV !== "development") return ""
  try {
    const url = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
    if (url.hostname !== "127.0.0.1" && url.hostname !== "localhost") return ""
    return ` ${url.origin} ws://${url.host}`
  } catch {
    return ""
  }
}

/** Apply security headers to every response. */
function applySecurityHeaders(response: NextResponse): void {
  response.headers.set("X-Frame-Options", "DENY")
  response.headers.set("X-Content-Type-Options", "nosniff")
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
  response.headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=(self)")
  if (process.env.NODE_ENV === "production") {
    response.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
  }
  response.headers.set(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://va.vercel-scripts.com https://api.mapbox.com",
      "worker-src 'self' blob:",
      "child-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://api.mapbox.com",
      "img-src 'self' data: blob: https: http:",
      "font-src 'self' data:",
      `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.mapbox.com https://events.mapbox.com https://api.openai.com https://api.anthropic.com https://api.resend.com https://va.vercel-scripts.com${localSupabaseOrigins()}`,
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ")
  )
}

// API route prefixes that must keep working even when a subscription is
// inactive — so the user can still pay/manage billing, reconnect integrations,
// and so webhooks/cron keep flowing.
const BILLING_EXEMPT_API = [
  "/api/stripe/", // checkout, portal, status, webhook
  "/api/cron/", // scheduled jobs (authenticated via CRON_SECRET)
  "/api/quickbooks/", // OAuth connect + callback
  "/api/auth/", // auth callbacks
  "/api/export", // CSV data export — a locked/canceled org must still get its data out (Terms §10)
  "/api/account/export", // emailed full export (mobile + web)
  "/api/mailings/unsubscribe", // a donor's unsubscribe must work whatever the organisation's plan
]

/**
 * Mirror of lib/auth.ts pickBestMembership: prefer a multi-member (real shared)
 * org over a solo auto-created placeholder, so plan gating scopes to the same
 * org the rest of the app uses. Returns null when the user has no membership.
 * Used only when the one-trip gateSubscription below cannot be called; the rule
 * here, there and in lib/auth.ts must stay the same.
 */
async function pickGatingOrgId(
  admin: ReturnType<typeof createServerClient>,
  userId: string
): Promise<string | null> {
  const { data: members } = await admin
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: true }) // same-instant tie: the membership id decides, in all three copies

  if (!members || members.length === 0) return null

  const orgIds = members.map((m: { organization_id: string }) => m.organization_id)
  const { data: allMembers } = await admin
    .from("organization_members")
    .select("organization_id")
    .in("organization_id", orgIds)

  const countByOrg = new Map<string, number>()
  for (const row of allMembers ?? []) {
    countByOrg.set(row.organization_id, (countByOrg.get(row.organization_id) ?? 0) + 1)
  }

  // Prefer a multi-member org (in recency order), else fall back to most recent.
  for (const m of members) {
    if ((countByOrg.get(m.organization_id) ?? 0) > 1) return m.organization_id
  }
  return members[0].organization_id
}

type GateSubscription = { status: string; trial_ends_at: string | null }
type GateRow = { org_id: string; status: string | null; trial_ends_at: string | null }

/**
 * The organisation plan gating applies to and its subscription, in one round trip: the
 * database function `gate_org_subscription` (migration 20261216000000_request_gate), which
 * chooses the organisation by the same rule as pickGatingOrgId above and lib/auth.ts
 * pickBestMembership. A row with no status means the organisation has no subscription row;
 * `null` means the user has no membership. `undefined` means the function could not be
 * called (not on this database yet, or the request failed): the caller then asks the old
 * way, so the gate never depends on the function being there.
 */
async function gateSubscription(
  admin: ReturnType<typeof createServerClient>,
  userId: string
): Promise<GateRow | null | undefined> {
  const { data, error } = await admin.rpc("gate_org_subscription", { p_user_id: userId })
  if (error || !Array.isArray(data)) return undefined
  return (data[0] as GateRow | undefined) ?? null
}

/**
 * Next.js 16 proxy (replaces deprecated middleware).
 * 1. CSRF protection — validates Origin on state-changing API requests.
 * 2. Security headers — CSP, HSTS, X-Frame-Options, etc.
 * 3. Refreshes the Supabase auth session on every request.
 * 4. Plan gating — blocks the app (page redirect + 402 on data APIs) when the
 *    trial has expired or the subscription is inactive; billing/auth stay open.
 *
 * On Vercel this runs near the visitor, not in the region next to the database, so every
 * trip to Supabase from here crosses the country. Two choices keep it to none on most
 * requests (Enzo, 2026-12-07): the sign-in token is checked here with `getClaims` against the
 * project's public signing keys, cached by the library, instead of asking Supabase Auth (a
 * session revoked on another device keeps working until its token expires, at most an hour);
 * and a "this person may use the app" answer is remembered for five minutes in a signed cookie
 * (lib/gate-cookie.ts). Pages, actions and routes still check sign-in and organisation
 * themselves through lib/auth.ts.
 */
export async function proxy(request: NextRequest) {
  const { method, nextUrl } = request
  const { pathname } = nextUrl

  // --- www → apex redirect for the marketing domain ---
  // The business card URL is www.vantagedonorai.com; the marketing site
  // lives at the apex. 308 keeps POST method semantics just in case.
  const host = request.headers.get("host")
  if (host === "www.vantagedonorai.com") {
    const target = `https://vantagedonorai.com${pathname}${nextUrl.search}`
    return NextResponse.redirect(target, 308)
  }

  // --- CSRF Protection for API mutation routes ---
  if (MUTATION_METHODS.has(method) && pathname.startsWith("/api/")) {
    if (!CSRF_EXEMPT.some((p) => pathname.startsWith(p))) {
      const origin = request.headers.get("origin")
      if (!isAllowedOrigin(origin, nextUrl)) {
        const res = NextResponse.json({ error: "Forbidden: invalid origin" }, { status: 403 })
        applySecurityHeaders(res)
        return res
      }
    }
  }

  let response = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          response = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refreshes an expired session (writing the new cookies through setAll above), then checks
  // the token's signature locally. No session, or a token that fails the check: no user.
  const { data: claimsData } = await supabase.auth.getClaims()
  const sub = claimsData?.claims?.sub
  const userId = typeof sub === "string" && sub.length > 0 ? sub : null

  // --- Plan gating (skip in development) ---
  const isDev = process.env.NODE_ENV === "development"
  const isApiRoute = pathname.startsWith("/api/")

  const isGateablePage =
    !isApiRoute &&
    !isPublicPath(pathname) &&
    !pathname.startsWith("/_next/") &&
    !pathname.includes(".")

  // Gate data APIs too (defense-in-depth for direct web calls), except the
  // billing/auth/webhook/cron endpoints the user still needs while locked out.
  const isGateableApi =
    isApiRoute && !BILLING_EXEMPT_API.some((p) => pathname.startsWith(p))

  const secret = gateCookieSecret()
  const now = Date.now()
  const remembered =
    !isDev &&
    userId !== null &&
    (isGateablePage || isGateableApi) &&
    (await readGateCookie(request.cookies.get(GATE_COOKIE_NAME)?.value, userId, now, secret))

  if (!isDev && userId && (isGateablePage || isGateableApi) && !remembered) {
    // Use service role to check subscription (bypasses RLS)
    const admin = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        cookies: {
          getAll() { return [] },
          setAll() {},
        },
      }
    )

    // One round trip (gate_org_subscription). If the function cannot be called, ask the
    // way this gate always has: three queries, same organisation rule, same answer.
    let subscription: GateSubscription | null = null
    const gate = await gateSubscription(admin, userId)
    if (gate === undefined) {
      const orgId = await pickGatingOrgId(admin, userId)
      if (orgId) {
        const { data } = await admin
          .from("subscriptions")
          .select("status, trial_ends_at")
          .eq("org_id", orgId)
          .single()
        subscription = data
      }
    } else if (gate?.status) {
      subscription = { status: gate.status, trial_ends_at: gate.trial_ends_at }
    }

    let shouldBlock = false
    if (subscription) {
      // Expired trial
      if (subscription.status === "trialing" && subscription.trial_ends_at) {
        shouldBlock = new Date(subscription.trial_ends_at) < new Date()
      }

      // Inactive subscription (canceled, past_due, unpaid)
      if (subscription.status !== "active" && subscription.status !== "trialing") {
        shouldBlock = true
      }

      if (shouldBlock) {
        if (isApiRoute) {
          const res = NextResponse.json(
            {
              error: "subscription_required",
              message:
                "Your trial has ended. Choose a plan in Settings → Billing to continue.",
            },
            { status: 402 }
          )
          applySecurityHeaders(res)
          return res
        }
        const billingUrl = new URL("/settings?tab=billing", request.url)
        return NextResponse.redirect(billingUrl)
      }
    }

    // Let through on a subscription actually read and judged: remember it for five minutes.
    // Never remembered: a blocked answer, and no answer at all (no subscription row, no
    // membership, or a failed read), which lets this one request through as before.
    if (subscription && !shouldBlock && secret) {
      response.cookies.set(GATE_COOKIE_NAME, await signGateCookie(userId, now, secret), {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: Math.floor(GATE_COOKIE_TTL_MS / 1000),
      })
    }
  }

  applySecurityHeaders(response)
  return response
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
}
