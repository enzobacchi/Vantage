import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PENDING_QB_ORG_COOKIE, claimPendingQuickBooksOrg } from "@/lib/pending-qb-org";

export const runtime = "nodejs";

/**
 * After "Sign in with QuickBooks" when the user wasn't logged in, they land on login
 * and sign in with email (or sign up). Called after that to claim the pending organisation
 * named in the cookie, then clear the cookie. For a brand-new sign-up the claim also names the
 * organisation, starts the trial and sends the welcome (lib/pending-qb-org.ts).
 */
export async function POST() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: sessionError,
  } = await supabase.auth.getUser();

  if (sessionError || !user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sealed = (await cookies()).get(PENDING_QB_ORG_COOKIE)?.value;
  if (!sealed) {
    return NextResponse.json({ linked: false });
  }

  const claim = await claimPendingQuickBooksOrg(createAdminClient(), user, sealed);
  if (claim.outcome === "failed") {
    return NextResponse.json({ error: "Failed to link QuickBooks organization." }, { status: 500 });
  }

  const res = NextResponse.json({ linked: claim.outcome === "linked" });
  // An expiry date, not maxAge: 0. Next re-writes the response's cookies when the request also
  // changed some through cookies() (the claim clears the trial-size cookie), and drops a zero maxAge.
  res.cookies.set(PENDING_QB_ORG_COOKIE, "", { path: "/", expires: new Date(0) });
  return res;
}
