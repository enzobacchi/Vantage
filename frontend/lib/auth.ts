import {
  createServerSupabaseClient,
  getUserFromBearerToken,
  getUserIdFromBearerToken,
} from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getOrgFeatures, resolveFeatures, type ResolvedFeatures } from "@/lib/org-features";
import {
  TRIAL_DURATION_DAYS,
  clearPendingTrialTier,
  parseTrialTier,
  readPendingTrialTier,
  type TrialTier,
} from "@/lib/subscription";
import { claimFirstOrganization } from "@/lib/first-organization";
import { cleanPhone } from "@/lib/signup-follow-up/phone";
import type { NewSignup } from "@/lib/signup-follow-up/send";

export type CurrentUserOrg = {
  userId: string;
  orgId: string;
};

export type CurrentUserOrgWithRole = CurrentUserOrg & {
  role: string;
};

/**
 * Everything a server call needs to know about its caller, from one lookup: who they are, which
 * organisation they are in (the same rule everywhere, see `pickBestMembership`), their role, the
 * organisation's name and logo (the frame shows them) and its feature switches.
 */
export type SessionContext = CurrentUserOrgWithRole & {
  orgName: string | null;
  orgLogoUrl: string | null;
  features: ResolvedFeatures;
};

type SignedIn = { userId: string; via: "cookie" | "bearer" };

/**
 * Who is calling, checked locally with `getClaims` (Enzo, 2026-12-07): the sign-in token's
 * signature and expiry against the project's published keys, which supabase-js caches across
 * requests, so there is no trip to Supabase Auth. An expired session is refreshed through the
 * cookies as before. Accepted trade-off: a session revoked on another device stays usable until
 * its token expires, up to 1 hour. Mobile clients send a Bearer token instead of cookies.
 */
async function getSignedIn(): Promise<SignedIn | null> {
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getClaims();
  const sub = error ? null : data?.claims?.sub;
  if (typeof sub === "string" && sub.length > 0) return { userId: sub, via: "cookie" };
  const bearerId = await getUserIdFromBearerToken();
  return bearerId ? { userId: bearerId, via: "bearer" } : null;
}

/** The full user record (name, email, signup details): only needed to create a first organisation. */
async function getFullUser(via: SignedIn["via"]) {
  if (via === "bearer") return getUserFromBearerToken();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.auth.getUser();
  return error ? null : data.user;
}

type Membership = Omit<SessionContext, "userId">;

/**
 * What a membership lookup found. `known: false` means the database could not be read, which is
 * NOT "no membership": a login is only ever given a first organisation on `known: true` with
 * none (on 2026-12-14 a moment's failed read gave an existing login a second, empty one).
 */
type MembershipRead = { known: true; membership: Membership | null } | { known: false };

/** The `features` column of `current_membership`: a JSON array of {feature_key, enabled}. */
export function featuresFromJson(raw: unknown): ResolvedFeatures {
  const rows = Array.isArray(raw)
    ? raw.filter(
        (r): r is { feature_key: string; enabled: boolean } =>
          typeof r === "object" &&
          r !== null &&
          typeof (r as { feature_key?: unknown }).feature_key === "string" &&
          typeof (r as { enabled?: unknown }).enabled === "boolean"
      )
    : [];
  return resolveFeatures(rows);
}

/**
 * Set once the database has said `current_membership` does not exist (the migration not applied
 * yet), so this server instance stops paying a failed trip on every call. Other errors are
 * retried each time.
 */
let membershipFunctionMissing = false;

/** PostgREST's answer for a function it cannot find (PGRST202), or Postgres's (42883). */
function isMissingFunction(error: { code?: string; message: string }): boolean {
  return error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message);
}

/**
 * The caller's membership in one database trip (`current_membership`, migration
 * 20261216000001_current_membership). If that function cannot be called (not applied yet, or an
 * error), the same answer from the separate queries it replaced. `known: false` when neither
 * could be read.
 */
async function loadMembership(userId: string): Promise<MembershipRead> {
  const admin = createAdminClient();
  if (!membershipFunctionMissing) {
    const { data, error } = await admin.rpc("current_membership", { p_user_id: userId });
    // Only a list is an answer: an empty one means no membership, anything else is a failed read.
    if (!error && Array.isArray(data)) return { known: true, membership: membershipFromRow(data) };
    if (error && isMissingFunction(error)) membershipFunctionMissing = true;
    console.warn(
      "[auth] current_membership unavailable, using separate queries:",
      error?.message ?? "the answer was not a list"
    );
  }
  return loadMembershipSeparately(admin, userId);
}

/** The row `current_membership` returns, or null when the user has no membership. */
function membershipFromRow(data: unknown): Membership | null {
  const row = (data as Array<{
    org_id: string;
    role: string | null;
    org_name: string | null;
    org_logo_url: string | null;
    features: unknown;
  }> | null)?.[0];
  if (!row) return null;
  return {
    orgId: row.org_id,
    role: row.role ?? "member",
    orgName: row.org_name,
    orgLogoUrl: row.org_logo_url,
    features: featuresFromJson(row.features),
  };
}

/** The same answer from the separate queries `current_membership` replaced. */
async function loadMembershipSeparately(
  admin: ReturnType<typeof createAdminClient>,
  userId: string
): Promise<MembershipRead> {
  const read = await readBestMembership(userId);
  if (!read.ok) return { known: false };
  const membership = read.membership;
  if (!membership) return { known: true, membership: null };
  const [features, { data: org }] = await Promise.all([
    getOrgFeatures(membership.organization_id, admin),
    admin.from("organizations").select("name, logo_url").eq("id", membership.organization_id).maybeSingle(),
  ]);
  return {
    known: true,
    membership: {
      orgId: membership.organization_id,
      role: membership.role,
      orgName: (org as { name: string | null } | null)?.name ?? null,
      orgLogoUrl: (org as { logo_url: string | null } | null)?.logo_url ?? null,
      features,
    },
  };
}

/**
 * The one lookup behind every org-scoped server call: the caller, their organisation, role, name,
 * logo and feature switches, in one database trip after a local sign-in check. Returns null when
 * nobody is signed in.
 *
 * A signed-in user with no organisation yet gets one created (as `getCurrentUserOrg` always did),
 * unless `createOrg: false`, which answers null instead (as `getCurrentUserOrgWithRole` did).
 * "No organisation" must have been read from the database: when the lookup fails it is tried once
 * more, and if it fails again the answer is null and nothing is created.
 *
 * Not wrapped in React `cache`: sharing one answer between a layout and its page made them
 * finish together and broke hydration on /dashboard/mailings (speed release 1).
 */
export async function getSessionContext(
  opts: { createOrg?: boolean } = {}
): Promise<SessionContext | null> {
  const signedIn = await getSignedIn();
  if (!signedIn) return null;

  let read = await loadMembership(signedIn.userId);
  if (!read.known) read = await loadMembership(signedIn.userId);
  if (!read.known) {
    console.error("[auth] membership could not be read; answering as for a failed lookup", signedIn.userId);
    return null;
  }
  if (read.membership) return { userId: signedIn.userId, ...read.membership };
  if (opts.createOrg === false) return null;

  const created = await createFirstOrganization(signedIn);
  if (!created) return null;
  return {
    userId: signedIn.userId,
    orgId: created.orgId,
    role: "owner",
    orgName: created.orgName,
    orgLogoUrl: null,
    // Read, not assumed: a new organisation starts with switches on (`startNewOrgFeatures`), and
    // the request that makes it must already show what every later request will.
    features: await getOrgFeatures(created.orgId),
  };
}

/**
 * Shared helper: picks the best org membership for a user.
 * Prefers multi-member orgs (real shared orgs) over solo auto-created placeholders.
 * Returns the chosen membership with org ID and role, or null if no memberships exist.
 *
 * Also used by the QuickBooks OAuth callback so token binding resolves the same
 * org as every other org-scoped path — they must never diverge. The rule has four copies:
 * this one, proxy.ts pickGatingOrgId, and the database functions gate_org_subscription and
 * current_membership (getSessionContext's one-trip lookup, which falls back to this).
 */
export async function pickBestMembership(
  userId: string
): Promise<{ organization_id: string; role: string } | null> {
  const read = await readBestMembership(userId);
  return read.ok ? read.membership : null;
}

/**
 * `pickBestMembership` for a caller that will make something when there is no membership: it
 * tells a failed read (`ok: false`) apart from a login that has none (`membership: null`).
 */
export async function readBestMembership(
  userId: string
): Promise<{ ok: true; membership: { organization_id: string; role: string } | null } | { ok: false }> {
  const admin = createAdminClient();
  const { data: members, error: memberError } = await admin
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    // Two memberships created at the same instant: the membership id decides, as in
    // proxy.ts pickGatingOrgId and the database function gate_org_subscription.
    .order("id", { ascending: true });

  if (memberError || !members) {
    console.error("[auth] membership read failed", memberError?.message ?? "no rows returned");
    return { ok: false };
  }
  if (members.length === 0) return { ok: true, membership: null };

  const orgIds = members.map((m) => m.organization_id);

  // Single query to get all members for candidate orgs, then count in JS
  const { data: allMembers, error: countError } = await admin
    .from("organization_members")
    .select("organization_id")
    .in("organization_id", orgIds);
  // Without the counts the shared-organisation preference cannot be applied: a failed read, not
  // "every one is a solo organisation".
  if (countError || !allMembers) {
    console.error("[auth] member count read failed", countError?.message ?? "no rows returned");
    return { ok: false };
  }

  const countByOrg = new Map<string, number>();
  for (const row of allMembers) {
    const oid = row.organization_id;
    countByOrg.set(oid, (countByOrg.get(oid) ?? 0) + 1);
  }

  // Prefer a multi-member org (in recency order)
  for (const m of members) {
    if ((countByOrg.get(m.organization_id) ?? 0) > 1) {
      return { ok: true, membership: { organization_id: m.organization_id, role: m.role ?? "member" } };
    }
  }

  // Fall back to most recent membership if all are solo orgs
  return { ok: true, membership: { organization_id: members[0].organization_id, role: members[0].role ?? "member" } };
}

/**
 * Returns the current user's ID and their organization ID.
 * Use in API routes and server code to scope data. Returns null if not logged in.
 * If the user has no organization yet, a default org is created and the user is added
 * so the dashboard and other org-scoped APIs can load.
 */
export async function getCurrentUserOrg(): Promise<CurrentUserOrg | null> {
  const ctx = await getSessionContext();
  return ctx ? { userId: ctx.userId, orgId: ctx.orgId } : null;
}

/**
 * A signed-in user with no organisation (e.g. email signup): create their org, add them as
 * owner and start the trial, so the dashboard loads. Named from the org_name they entered at
 * signup; a generic name for legacy/blank signups.
 */
async function createFirstOrganization(
  signedIn: SignedIn
): Promise<{ orgId: string; orgName: string } | null> {
  const user = await getFullUser(signedIn.via);
  if (!user?.id || user.id !== signedIn.userId) {
    return null;
  }

  const orgName =
    (user.user_metadata?.org_name as string | undefined)?.trim() || "My Organization";
  // The donor-count size picked at signup (Small/Medium/Large) sets the
  // trial's caps. Prefer the copy saved on the account — it survives email
  // confirmation in another browser — and fall back to the signup cookie.
  const trialTier =
    parseTrialTier(user.user_metadata?.trial_tier) ?? (await readPendingTrialTier());
  const trialEnd = new Date();
  trialEnd.setDate(trialEnd.getDate() + TRIAL_DURATION_DAYS);
  const trialEndsAt = trialEnd.toISOString();

  // Several first-load calls arrive here at once; only one of them makes the organisation and the
  // rest get the same one (see lib/first-organization.ts). The trial is written before the
  // membership, so a call that finds the organisation through the membership also finds the
  // trial (and getOrgSubscription never writes a default one over the size picked at signup).
  const claim = await claimFirstOrganization(createAdminClient(), user.id, orgName, {
    beforeMembership: (orgId) => startTrialSubscription({ orgId, trialTier, trialEndsAt }),
  });
  if (!claim) {
    return null;
  }
  if (claim.created) {
    await welcomeNewSignup({
      email: user.email ?? null,
      fullName: (user.user_metadata?.full_name as string | undefined)?.trim() || null,
      phone: cleanPhone(user.user_metadata?.phone),
      orgName: claim.orgName,
      trialTier,
      trialEndsAt,
      signedUpAt: user.created_at ? new Date(user.created_at) : new Date(),
    });
  }
  return { orgId: claim.orgId, orgName: claim.orgName };
}

/**
 * A fresh organisation's trial subscription. Idempotent via the unique org_id index on
 * subscriptions. Only the request that made the first organisation calls it.
 */
async function startTrialSubscription(opts: {
  orgId: string
  trialTier: TrialTier | null
  trialEndsAt: string
}): Promise<void> {
  const admin = createAdminClient();
  const { error: subError } = await admin
    .from("subscriptions")
    .upsert(
      {
        org_id: opts.orgId,
        plan_id: "trial",
        trial_tier: opts.trialTier,
        status: "trialing",
        trial_ends_at: opts.trialEndsAt,
      },
      { onConflict: "org_id" }
    );

  if (subError) {
    console.error("[auth/startFreeTrial] subscription insert failed", subError.message);
    // Don't block org creation on subscription write failure.
  } else if (opts.trialTier) {
    await clearPendingTrialTier();
  }
}

/**
 * Enzo's welcome to a new signup and his heads-up about them (lib/signup-follow-up); sent once,
 * by the request that made the organisation. Loaded only then, so other requests skip Resend.
 */
async function welcomeNewSignup(signup: NewSignup): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return;
  try {
    const { welcomeNewSignup: send, resendSender } = await import("@/lib/signup-follow-up/send");
    await send(signup, {
      send: resendSender(apiKey),
      env: {
        FOUNDER_EMAIL_FROM: process.env.FOUNDER_EMAIL_FROM,
        FOUNDER_BOOKING_URL: process.env.FOUNDER_BOOKING_URL,
        FEEDBACK_EMAIL_TO: process.env.FEEDBACK_EMAIL_TO,
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      },
    });
  } catch (e) {
    console.error("[auth/startFreeTrial] signup emails failed", e instanceof Error ? e.message : e);
  }
}

/**
 * Like getCurrentUserOrg but also returns the current user's role in that org.
 * Uses the same org-selection logic (prefers multi-member orgs).
 * Use for team/invite actions that require owner or admin.
 */
export async function getCurrentUserOrgWithRole(): Promise<CurrentUserOrgWithRole | null> {
  const ctx = await getSessionContext({ createOrg: false });
  return ctx ? { userId: ctx.userId, orgId: ctx.orgId, role: ctx.role } : null;
}

/**
 * Same as getCurrentUserOrg but returns 401 JSON response if not authenticated or no org.
 * Use in API routes: return await requireUserOrg() to exit early with 401.
 */
export async function requireUserOrg(): Promise<
  | { ok: true; userId: string; orgId: string }
  | { ok: false; response: Response }
> {
  const result = await getCurrentUserOrg();
  if (result) {
    return { ok: true, userId: result.userId, orgId: result.orgId };
  }
  return {
    ok: false,
    response: new Response(
      JSON.stringify({ error: "Unauthorized", details: "Sign in and connect an organization." }),
      { status: 401, headers: { "Content-Type": "application/json" } }
    ),
  };
}
