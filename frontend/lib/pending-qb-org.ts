import type { User } from "@supabase/supabase-js";

import { decrypt } from "@/lib/encryption";
import { startNewOrgFeatures } from "@/lib/org-features";
import { cleanPhone } from "@/lib/signup-follow-up/phone";
import { sendSignupEmails } from "@/lib/signup-follow-up/welcome";
import {
  TRIAL_DURATION_DAYS,
  clearPendingTrialTier,
  parseTrialTier,
  readPendingTrialTier,
  type TrialTier,
} from "@/lib/subscription";
import type { createAdminClient } from "@/lib/supabase/admin";

/**
 * Claiming the organisation a signed-out "Sign in with QuickBooks" made.
 *
 * The QuickBooks callback, for someone not signed in, makes (or reuses) an organisation named
 * "Default Organization" holding the company's tokens, with no members, and leaves this cookie
 * naming it, sealed with AES-256-GCM so only the browser that finished the QuickBooks sign-in holds
 * a valid one. Once that browser is signed in, the organisation is claimed here: by
 * `POST /api/auth/link-pending-org` (sign-in and sign-up forms, `PendingOrgLinker`) and by
 * `/auth/callback` straight after email confirmation, before the dashboard can make the new login
 * a second organisation of its own.
 *
 * A login with no organisation yet is a new sign-up: its claim also does what
 * `claimFirstOrganization` does for any other first organisation. It renames the organisation to
 * the name typed at signup, starts the trial at the size picked, and sends the welcome and Enzo's
 * heads-up once. A login that already has an organisation only gets the membership, as before.
 */

export const PENDING_QB_ORG_COOKIE = "qb_pending_org_id";
/** The name the QuickBooks callback gives the organisation it makes; only that name is replaced. */
export const QB_PLACEHOLDER_ORG_NAME = "Default Organization";

type Admin = ReturnType<typeof createAdminClient>;
export type ClaimingUser = Pick<User, "id" | "email" | "created_at" | "user_metadata">;

export type PendingClaim =
  /** Linked: the login is now in the organisation. */
  | { outcome: "linked" }
  /** Nothing to claim (bad cookie, not a QuickBooks organisation, already claimed): drop the cookie. */
  | { outcome: "refused" }
  /** A database read or write failed: keep the cookie so a later request can try again. */
  | { outcome: "failed" };

/** Postgres's unique-violation code, as PostgREST passes it on. */
const UNIQUE_VIOLATION = "23505";

export async function claimPendingQuickBooksOrg(
  admin: Admin,
  user: ClaimingUser,
  sealedOrgId: string
): Promise<PendingClaim> {
  // Decrypting proves the cookie was issued by this server for this organisation: a forged or
  // guessed value fails the auth tag.
  let orgId: string;
  try {
    orgId = decrypt(sealedOrgId);
  } catch {
    return { outcome: "refused" };
  }

  // Beyond the unforgeable cookie: only an organisation that came from QuickBooks (has a realm)
  // and that nobody has claimed (no members). The first claimer becomes owner.
  const { data: org, error: orgError } = await admin
    .from("organizations")
    .select("id, name, qb_realm_id")
    .eq("id", orgId)
    .maybeSingle();
  if (orgError) {
    console.error("[pending-qb-org] organisation lookup failed", orgError.message);
    return { outcome: "failed" };
  }
  const pending = org as { id: string; name: string | null; qb_realm_id: string | null } | null;
  if (!pending?.qb_realm_id) return { outcome: "refused" };

  const { count: memberCount, error: countError } = await admin
    .from("organization_members")
    .select("user_id", { count: "exact", head: true })
    .eq("organization_id", orgId);
  if (countError) {
    console.error("[pending-qb-org] member count failed", countError.message);
    return { outcome: "failed" };
  }
  // Already claimed. Running this again after a claim of one's own lands here too, and does nothing.
  if ((memberCount ?? 0) > 0) return { outcome: "refused" };

  const { count: ownCount, error: ownError } = await admin
    .from("organization_members")
    .select("organization_id", { count: "exact", head: true })
    .eq("user_id", user.id);
  if (ownError) {
    console.error("[pending-qb-org] membership lookup failed", ownError.message);
    return { outcome: "failed" };
  }
  const newSignup = (ownCount ?? 0) === 0;

  const signup = newSignup ? await startNewSignup(admin, user, pending) : null;

  // Starts with the same features as any new organisation (see lib/first-organization.ts). Not fatal.
  const features = await startNewOrgFeatures({ orgId, actorUserId: user.id }, admin);
  if (!features.ok) {
    console.error("[pending-qb-org] could not switch on the new organisation's features", features.error);
  }

  // A plain insert, not an upsert: when several claims for the same login run at once, exactly one
  // adds the membership, and only that one sends the welcome.
  const { error: linkError } = await admin
    .from("organization_members")
    .insert({ user_id: user.id, organization_id: orgId, role: "owner" });
  if (linkError) {
    if (linkError.code === UNIQUE_VIOLATION) return { outcome: "linked" };
    console.error("[pending-qb-org] membership insert failed", linkError.message);
    return { outcome: "failed" };
  }

  if (signup) await sendSignupEmails(signup);
  return { outcome: "linked" };
}

/**
 * A new sign-up's organisation, before the membership is added (so a request that finds the
 * organisation through the membership also finds the trial and the name): the trial at the size
 * picked, and the name typed at signup in place of the placeholder. Each step is idempotent, so
 * parallel claims may all run it. Returns what the welcome needs, or null when no welcome is due.
 */
async function startNewSignup(
  admin: Admin,
  user: ClaimingUser,
  org: { id: string; name: string | null }
) {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  // Prefer the size saved on the account (it survives confirming the email in another browser),
  // then the signup cookie.
  const trialTier = parseTrialTier(meta.trial_tier) ?? (await readPendingTrialTier());
  const trialEnd = new Date();
  trialEnd.setDate(trialEnd.getDate() + TRIAL_DURATION_DAYS);
  const trialEndsAt = trialEnd.toISOString();

  // Never over a subscription the organisation already has. With ignoreDuplicates the answer holds
  // only a row this call inserted.
  const { data: inserted, error: subError } = await admin
    .from("subscriptions")
    .upsert(
      { org_id: org.id, plan_id: "trial", trial_tier: trialTier, status: "trialing", trial_ends_at: trialEndsAt },
      { onConflict: "org_id", ignoreDuplicates: true }
    )
    .select("org_id");
  // What the welcome says about the trial: ours, or the one already there.
  let trial: { tier: TrialTier | null; endsAt: string } | null = { tier: trialTier, endsAt: trialEndsAt };
  if (subError) {
    // As for any first organisation: the signup goes on, and the first read of the plan starts a trial.
    console.error("[pending-qb-org] trial insert failed", subError.message);
  } else {
    if (trialTier) await clearPendingTrialTier();
    if ((inserted ?? []).length === 0) trial = await existingTrial(admin, org.id);
  }

  const typedName = typeof meta.org_name === "string" ? meta.org_name.trim() : "";
  let orgName = org.name;
  if (typedName && org.name === QB_PLACEHOLDER_ORG_NAME) {
    // Only while it still has the placeholder name, so a name someone chose is never replaced.
    const { error: renameError } = await admin
      .from("organizations")
      .update({ name: typedName })
      .eq("id", org.id)
      .eq("name", QB_PLACEHOLDER_ORG_NAME);
    if (renameError) console.error("[pending-qb-org] rename failed", renameError.message);
    else orgName = typedName;
  }

  // An organisation already on a paid plan gets no "your free trial" welcome.
  if (!trial) return null;
  return {
    email: user.email ?? null,
    fullName: typeof meta.full_name === "string" ? meta.full_name.trim() || null : null,
    phone: cleanPhone(meta.phone),
    orgName,
    trialTier: trial.tier,
    trialEndsAt: trial.endsAt,
    signedUpAt: user.created_at ? new Date(user.created_at) : new Date(),
  };
}

/**
 * The trial the organisation already has (a parallel claim wrote it first), or null when its
 * subscription is not a trial or cannot be read: then no welcome is sent.
 */
async function existingTrial(
  admin: Admin,
  orgId: string
): Promise<{ tier: TrialTier | null; endsAt: string } | null> {
  const { data, error } = await admin
    .from("subscriptions")
    .select("plan_id, trial_tier, trial_ends_at")
    .eq("org_id", orgId)
    .maybeSingle();
  if (error) {
    console.error("[pending-qb-org] subscription read failed", error.message);
    return null;
  }
  const row = data as { plan_id: string; trial_tier: string | null; trial_ends_at: string | null } | null;
  if (row?.plan_id !== "trial" || !row.trial_ends_at) return null;
  return { tier: parseTrialTier(row.trial_tier), endsAt: row.trial_ends_at };
}
