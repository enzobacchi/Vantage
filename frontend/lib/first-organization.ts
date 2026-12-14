import { createHash } from "node:crypto";

import { startNewOrgFeatures } from "@/lib/org-features";
import type { createAdminClient } from "@/lib/supabase/admin";

/**
 * Making a login's first organisation exactly once.
 *
 * The first page load after sign-in asks several server calls in parallel which organisation the
 * caller is in (the dashboard frame, /api/stripe/status, the billing lookups). Each finds no
 * membership yet. If each made its own organisation, a new login would start in two or more
 * (production had 2 of 14 logins like that by 2026-12-08).
 *
 * So the first organisation's id is not random: it is worked out from the login's id. Every
 * parallel request tries to insert the same row and the `organizations` primary key lets exactly
 * one of them through. The others wait for that one to add the membership and answer with the
 * same organisation. No schema change is involved.
 *
 * The id also carries a try number. If the login once had a first organisation and is no longer
 * in it (it is still there, run by others, or left with no one), the next try's id is used: a
 * taken id whose organisation is older than `FRESH_MS` and does not have this login as a member
 * is never joined, only stepped past.
 *
 * Nothing is made on a guess. Before the first insert the login's memberships are read here, by
 * this module itself, whatever the caller believed: a read that fails makes nothing, and so does
 * a login that already belongs to an organisation (on 2026-12-14 a caller took a moment's failed
 * read for "no organisation" and an existing login was given a second, empty one).
 */

type Admin = ReturnType<typeof createAdminClient>;

/** Fixed for good: changing it changes every first-organisation id still to be made. */
const FIRST_ORG_NAMESPACE = "b6a4f0d2-5c1e-4c8a-9e57-3f2d8a1c9e64";

/** How many ids a login may step through before giving up. */
export const FIRST_ORG_TRIES = 5;
/**
 * A taken id whose organisation was made this recently belongs to a parallel request. Compared
 * with the app server's clock against the database's `created_at`, so it assumes the two are
 * within a few minutes of each other (they are NTP-synced on Vercel and Supabase).
 */
export const FRESH_MS = 5 * 60_000;
/**
 * How long a request waits for a parallel one to finish adding the membership. That normally
 * takes well under a second; the wait is long enough for a slow cold start and short of the
 * serverless time limit.
 */
export const WAIT_MS = 8_000;
/** How often one try's id may be found gone and tried again (its maker gave up and removed it). */
const SAME_ID_RETRIES = 3;
const POLL_MS = 100;

/** Postgres's unique-violation code, as PostgREST passes it on. */
const UNIQUE_VIOLATION = "23505";

/**
 * The id of a login's first organisation on try `attempt`: a name-based (version 5) UUID of the
 * login's id and the try number, so every request for the same login and try gets the same id.
 */
export function firstOrganizationId(userId: string, attempt: number): string {
  const namespace = Buffer.from(FIRST_ORG_NAMESPACE.replace(/-/g, ""), "hex");
  const hash = createHash("sha1").update(namespace).update(`${userId}:${attempt}`).digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export type FirstOrganization = {
  orgId: string;
  orgName: string;
  /** True for the one request that made it; only that one starts the trial and sends the welcome. */
  created: boolean;
};

export type Clock = { now: () => number; sleep: (ms: number) => Promise<void> };
const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * The login's first organisation, made if no request has made it yet, with the login as owner.
 * Every caller that makes an organisation for a login with none must come through here.
 * Meant for a signed-in login that has no membership, and checked: null when the login's
 * memberships cannot be read or it already belongs to an organisation that is not its own first
 * one. Null too when it could not be made or found in time (logged); the caller answers as it
 * would for any failed lookup.
 */
export async function claimFirstOrganization(
  admin: Admin,
  userId: string,
  orgName: string,
  opts: {
    /**
     * Runs only in the request that made the organisation, before the membership is added: what
     * every other request must already see once it can see the membership (the trial).
     */
    beforeMembership?: (orgId: string) => Promise<void>;
    clock?: Clock;
  } = {}
): Promise<FirstOrganization | null> {
  const clock = opts.clock ?? realClock;

  const already = await alreadyIn(admin, userId, orgName);
  if (already !== "none") return already;

  let attempt = 0;
  let sameIdRetries = 0;
  while (attempt < FIRST_ORG_TRIES) {
    const orgId = firstOrganizationId(userId, attempt);
    const { error: insertError } = await admin.from("organizations").insert({ id: orgId, name: orgName });

    if (!insertError) {
      return (await finishMaking(admin, userId, orgId, opts.beforeMembership))
        ? { orgId, orgName, created: true }
        : null;
    }

    if (insertError.code !== UNIQUE_VIOLATION) {
      console.error("[first-organization] organisation insert failed", insertError.message);
      return null;
    }

    const taken = await settleTakenId(admin, userId, orgId, orgName, clock);
    if (taken === "step-past") {
      attempt += 1;
    } else if (taken === "try-again") {
      if (++sameIdRetries > SAME_ID_RETRIES) return null;
    } else {
      return taken;
    }
  }
  console.error("[first-organization] every first-organisation id is taken for", userId);
  return null;
}

/**
 * The check before anything is made. "none": the database says the login has no membership, so
 * its first organisation may be made. Its own first organisation, when it is already in it (a
 * parallel request finished first). Null, making nothing, when the memberships cannot be read or
 * the login belongs only to organisations that are not its own first one.
 */
async function alreadyIn(admin: Admin, userId: string, orgName: string): Promise<FirstOrganization | null | "none"> {
  const { data, error } = await admin.from("organization_members").select("organization_id").eq("user_id", userId);
  if (error || !Array.isArray(data)) {
    console.error("[first-organization] memberships could not be read, making nothing", error?.message ?? "no list");
    return null;
  }
  if (data.length === 0) return "none";

  const memberOf = new Set((data as Array<{ organization_id: string }>).map((m) => m.organization_id));
  for (let attempt = 0; attempt < FIRST_ORG_TRIES; attempt++) {
    const orgId = firstOrganizationId(userId, attempt);
    if (!memberOf.has(orgId)) continue;
    const { data: org, error: orgError } = await admin.from("organizations").select("name").eq("id", orgId).maybeSingle();
    if (orgError) {
      console.error("[first-organization] organisation read failed", orgError.message);
      return null;
    }
    return { orgId, orgName: (org as { name: string | null } | null)?.name ?? orgName, created: false };
  }
  console.error("[first-organization] the login already belongs to an organisation, making nothing", userId);
  return null;
}

/**
 * The request that inserted the organisation adds the trial, the features every new organisation
 * starts with (`onForNewOrgs` in lib/org-features) and the membership. If the trial or the membership
 * fails, it removes the organisation again (the trial goes with it), so the next request can
 * make it afresh under the same id instead of waiting on one that will never get a member.
 */
async function finishMaking(
  admin: Admin,
  userId: string,
  orgId: string,
  beforeMembership: ((orgId: string) => Promise<void>) | undefined
): Promise<boolean> {
  let failure: string | null = null;
  try {
    await beforeMembership?.(orgId);
    // Before the membership, so a request that finds the organisation through it also finds its
    // features. A failure leaves the organisation on the defaults rather than failing the sign-up.
    const features = await startNewOrgFeatures({ orgId, actorUserId: userId }, admin);
    if (!features.ok) {
      console.error("[first-organization] could not switch on the new organisation's features", orgId, features.error);
    }
    const { error: linkError } = await admin
      .from("organization_members")
      .upsert(
        { user_id: userId, organization_id: orgId, role: "owner" },
        { onConflict: "user_id,organization_id" }
      );
    if (linkError) failure = linkError.message;
  } catch (e) {
    failure = e instanceof Error ? e.message : String(e);
  }
  if (failure === null) return true;

  console.error("[first-organization] could not finish the organisation, removing it", failure);
  const { error: deleteError } = await admin.from("organizations").delete().eq("id", orgId);
  if (deleteError) {
    console.error("[first-organization] could not remove the unfinished organisation", orgId, deleteError.message);
  }
  return false;
}

/**
 * This try's id is taken. If the login is a member, that is its first organisation. If the
 * organisation is fresh, a parallel request made it and is adding the membership: wait for it.
 * If it is old, it is not this login's to join: step past it. If it is gone (its maker could
 * not finish and removed it), try the same id again, so every request still meets on one id.
 */
async function settleTakenId(
  admin: Admin,
  userId: string,
  orgId: string,
  orgName: string,
  clock: Clock
): Promise<FirstOrganization | null | "step-past" | "try-again"> {
  const deadline = clock.now() + WAIT_MS;
  for (;;) {
    const { data: member, error: memberError } = await admin
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", userId)
      .eq("organization_id", orgId)
      .maybeSingle();
    if (memberError) {
      console.error("[first-organization] membership read failed", memberError.message);
      return null;
    }

    const { data: org, error: orgError } = await admin
      .from("organizations")
      .select("name, created_at")
      .eq("id", orgId)
      .maybeSingle();
    if (orgError) {
      console.error("[first-organization] organisation read failed", orgError.message);
      return null;
    }

    const row = org as { name: string | null; created_at: string } | null;
    if (member) return { orgId, orgName: row?.name ?? orgName, created: false };
    if (!row) return "try-again";
    const age = clock.now() - Date.parse(row.created_at);
    // An unreadable date counts as old: stepping past is safe, waiting on it forever is not.
    if (!Number.isFinite(age) || age > FRESH_MS) return "step-past";
    if (clock.now() >= deadline) {
      console.error("[first-organization] a parallel request did not finish in time", orgId);
      return null;
    }
    await clock.sleep(POLL_MS);
  }
}
