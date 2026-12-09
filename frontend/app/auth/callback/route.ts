import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { PENDING_QB_ORG_COOKIE, claimPendingQuickBooksOrg } from "@/lib/pending-qb-org";
import { safeNext } from "@/lib/safe-next";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const AUTH_NEXT_COOKIE = "auth_next_redirect";
const STRIPE_CHECKOUT_COOKIE = "stripe_checkout_session_id";

/**
 * Handles redirects from Supabase after email confirmation or OAuth.
 * Exchange the code for a session, then redirect to /dashboard (or ?next=).
 * Falls back to auth_next_redirect cookie when ?next= is lost (e.g. invite flow).
 * If a stripe_checkout_session_id cookie exists (Payment Link flow), it is
 * forwarded as a query param so the dashboard can complete the linking.
 * If a QuickBooks organisation is waiting to be claimed (a signed-out "Sign in with QuickBooks"
 * followed by an email sign-up), it is claimed here, before the redirect: otherwise the
 * dashboard's first load would make the new login an organisation of its own and the claim
 * would add a second one.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const nextParam = url.searchParams.get("next");
  const cookieHeader = request.headers.get("cookie") ?? "";
  const cookieNext = cookieHeader.match(new RegExp(`${AUTH_NEXT_COOKIE}=([^;]+)`))?.[1];
  const cookieCheckout = cookieHeader.match(new RegExp(`${STRIPE_CHECKOUT_COOKIE}=([^;]+)`))?.[1];
  const next = safeNext(nextParam ?? (cookieNext ? decodeURIComponent(cookieNext) : null));

  let clearPendingOrg = false;
  if (code) {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.error("Auth callback exchange error:", error.message);
      // For password recovery, redirect to reset page with error so user can retry
      if (next === "/reset-password") {
        return NextResponse.redirect(new URL("/reset-password?error=expired", url.origin));
      }
      return NextResponse.redirect(new URL("/login?error=callback", url.origin));
    }

    const sealedOrgId = (await cookies()).get(PENDING_QB_ORG_COOKIE)?.value;
    if (sealedOrgId && data.user) {
      const admin = createAdminClient();
      let claim = await claimPendingQuickBooksOrg(admin, data.user, sealedOrgId);
      if (claim.outcome === "failed") claim = await claimPendingQuickBooksOrg(admin, data.user, sealedOrgId);
      if (claim.outcome === "failed") {
        // Dropped even so: the dashboard is about to make this login its own organisation, and a
        // later claim would add the QuickBooks one as a second. QuickBooks can be connected again
        // from Settings.
        console.error("[auth/callback] could not claim the QuickBooks organisation; dropping it");
      }
      clearPendingOrg = true;
    }
  }

  // Build the redirect URL — append checkout_session_id if present (Payment Link flow)
  const redirectUrl = new URL(next, url.origin);
  if (cookieCheckout) {
    redirectUrl.searchParams.set("checkout_session_id", decodeURIComponent(cookieCheckout));
  }

  const res = NextResponse.redirect(redirectUrl);
  // Clear cookies after use. With an expiry date, not maxAge: 0: the code exchange (and the claim)
  // change cookies through cookies(), after which Next re-writes these and drops a zero maxAge,
  // leaving each cookie in place with an empty value.
  const GONE = { path: "/", expires: new Date(0) };
  if (cookieNext) {
    res.cookies.set(AUTH_NEXT_COOKIE, "", GONE);
  }
  if (cookieCheckout) {
    res.cookies.set(STRIPE_CHECKOUT_COOKIE, "", GONE);
  }
  if (clearPendingOrg) {
    res.cookies.set(PENDING_QB_ORG_COOKIE, "", GONE);
  }
  return res;
}
