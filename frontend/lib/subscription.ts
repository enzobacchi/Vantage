import type { SubscriptionPlan, SubscriptionStatus } from "@/types/database"

/** Free trial length for new signups (QR-code lead flow, email signup, etc). */
export const TRIAL_DURATION_DAYS = 14

// ---------------------------------------------------------------------------
// Plan definitions — tiers designed for small-to-midsize nonprofits
// ---------------------------------------------------------------------------

export type PlanLimits = {
  maxDonors: number // 0 = unlimited
  maxAiInsightsPerMonth: number // 0 = unlimited
  maxChatMessagesPerMonth: number // 0 = unlimited
  monthlyPrice: number // USD, 0 = free
  annualPrice: number // USD for a whole year billed annually (ten months: two months free), 0 = n/a
  features: string[]
}

export type BillingInterval = "monthly" | "annual"

/**
 * Narrow an untrusted value (the website's `?interval=`, a login's saved
 * details) to a billing interval. The website says "annual"; "yearly" is
 * accepted too.
 */
export function parseBillingInterval(raw: unknown): BillingInterval | null {
  if (raw === "annual" || raw === "yearly") return "annual"
  if (raw === "monthly") return "monthly"
  return null
}

/**
 * Where the billing page's Monthly/Annual switch starts: the address's
 * `?interval=` first, then the choice saved at signup, then monthly.
 */
export function initialBillingInterval(fromAddress: unknown, saved: unknown): BillingInterval {
  return parseBillingInterval(fromAddress) ?? parseBillingInterval(saved) ?? "monthly"
}

/** Key on a login's details (Supabase user metadata) holding the interval picked on the website. */
export const SIGNUP_INTERVAL_KEY = "billing_interval"

/**
 * The billing page address used in emails: it opens on Yearly when the owner
 * chose Yearly on the website (`saved` is their `billing_interval` metadata).
 */
export function billingPageUrl(appUrl: string, saved: unknown): string {
  const base = `${appUrl}/settings?tab=billing`
  return parseBillingInterval(saved) === "annual" ? `${base}&interval=annual` : base
}

/**
 * Absolute ceiling on donors per org regardless of plan. Pro's nominal cap is
 * 10k; anything larger routes to Enterprise (contact sales) so we don't crash
 * the sync route at the Vercel 60s function limit.
 */
export const ABSOLUTE_DONOR_CEILING = 10_000

/**
 * The donor cap an org actually gets: its plan's cap, clipped to
 * ABSOLUTE_DONOR_CEILING. A plan cap of 0 (Enterprise) means "custom", which
 * today is the ceiling; raising it for one org needs a code change.
 */
export function effectiveDonorCap(planMaxDonors: number): number {
  return planMaxDonors === 0 ? ABSOLUTE_DONOR_CEILING : Math.min(planMaxDonors, ABSOLUTE_DONOR_CEILING)
}

/** How Enterprise's donor limit is described everywhere in the UI. */
export const ENTERPRISE_DONOR_LABEL = "10,000+ donors (custom limits)"

/** Valid trial tiers picked at signup (plan_id stays "trial"). */
export type TrialTier = "essentials" | "growth" | "pro"

/** Features included in every plan — no tier-gating. */
const SHARED_FEATURES = [
  "Unlimited team members",
  "QuickBooks sync",
  "CSV import/export",
  "Year-end giving statements, sent by email",
  "Donor map view",
  "Fundraising pipeline",
  "Interaction tracking",
  "AI donor insights",
  "AI chat assistant",
]

/** "Up to 1,000 donors" — the same words as the website's plan cards. */
export function donorLimitLabel(maxDonors: number): string {
  return maxDonors === 0 ? ENTERPRISE_DONOR_LABEL : `Up to ${maxDonors.toLocaleString("en-US")} donors`
}

/** "Scout, up to 300 messages a month" — the same words as the website's plan cards. */
export function scoutLimitLabel(maxChatMessagesPerMonth: number): string {
  return maxChatMessagesPerMonth === 0
    ? "Unlimited Scout messages"
    : `Scout, up to ${maxChatMessagesPerMonth.toLocaleString("en-US")} messages a month`
}

function insightsLabel(maxAiInsightsPerMonth: number): string {
  return maxAiInsightsPerMonth === 0 ? "Unlimited AI insights" : `${maxAiInsightsPerMonth} AI insights per month`
}

/** Builds a plan row; the feature lines come from the numbers so they cannot drift. */
function plan(
  name: string,
  description: string,
  limits: Omit<PlanLimits, "features">
): { name: string; description: string } & PlanLimits {
  return {
    name,
    description,
    ...limits,
    features: [
      donorLimitLabel(limits.maxDonors),
      insightsLabel(limits.maxAiInsightsPerMonth),
      scoutLimitLabel(limits.maxChatMessagesPerMonth),
      ...SHARED_FEATURES,
    ],
  }
}

// Prices and limits must match the website's plan table
// (Website/vantage_shadcn/components/landing-v2/plans.ts) in the same release.
export const PLANS: Record<SubscriptionPlan, { name: string; description: string } & PlanLimits> = {
  // A trial with no size picked (older rows) gets Starter's limits.
  trial: plan("Free Trial", `${TRIAL_DURATION_DAYS}-day trial with full access`, {
    maxDonors: 1_000,
    maxAiInsightsPerMonth: 30,
    maxChatMessagesPerMonth: 300,
    monthlyPrice: 0,
    annualPrice: 0,
  }),
  essentials: plan("Starter", "For small nonprofits & ministries", {
    maxDonors: 1_000,
    maxAiInsightsPerMonth: 30,
    maxChatMessagesPerMonth: 300,
    monthlyPrice: 59,
    annualPrice: 590,
  }),
  growth: plan("Growth", "For growing organizations", {
    maxDonors: 5_000,
    maxAiInsightsPerMonth: 100,
    maxChatMessagesPerMonth: 1_500,
    monthlyPrice: 149,
    annualPrice: 1_490,
  }),
  pro: plan("Pro", "For large ministries & nonprofits", {
    maxDonors: 10_000,
    maxAiInsightsPerMonth: 0,
    maxChatMessagesPerMonth: 3_000,
    monthlyPrice: 249,
    annualPrice: 2_490,
  }),
  // Custom terms billed by hand. maxDonors 0 = custom; effectively
  // ABSOLUTE_DONOR_CEILING (see effectiveDonorCap).
  enterprise: plan("Enterprise", "For large-scale organizations", {
    maxDonors: 0,
    maxAiInsightsPerMonth: 0,
    maxChatMessagesPerMonth: 0,
    monthlyPrice: 0,
    annualPrice: 0,
  }),
}

/**
 * Resolve the effective plan limits for an org. When `plan_id === "trial"`,
 * the trial_tier picked at signup determines the donor/AI caps (a Starter-size
 * trial is capped at 1,000 donors; a Pro-size trial at 10,000). Falls back to
 * the base "trial" plan (Starter's limits) if no tier was picked — older rows.
 *
 * Callers must use this instead of reading PLANS[planId] directly.
 */
export function resolveTrialLimits(
  planId: SubscriptionPlan,
  trialTier: TrialTier | null | undefined
): { name: string; description: string } & PlanLimits {
  if (planId === "trial" && trialTier && PLANS[trialTier]) {
    const tier = PLANS[trialTier]
    return {
      ...tier,
      name: `${tier.name} Trial`,
      description: `${TRIAL_DURATION_DAYS}-day trial with ${tier.name} limits`,
      monthlyPrice: 0,
      annualPrice: 0,
    }
  }
  return PLANS[planId]
}

// Stripe Price IDs — set these in env vars once created in Stripe dashboard.
// Format: STRIPE_PRICE_<PLAN>_<MONTHLY|ANNUAL>
export function getStripePriceId(
  plan: Exclude<SubscriptionPlan, "trial" | "enterprise">,
  interval: BillingInterval = "monthly"
): string {
  const envKey = `STRIPE_PRICE_${plan.toUpperCase()}_${interval === "annual" ? "ANNUAL" : "MONTHLY"}`
  const priceId = process.env[envKey]
  if (!priceId) {
    throw new Error(`Missing ${envKey} env var. Create the price in Stripe and set it.`)
  }
  return priceId
}

// ---------------------------------------------------------------------------
// Subscription status helpers
// ---------------------------------------------------------------------------

/** Statuses that grant access to the app. */
const ACTIVE_STATUSES: SubscriptionStatus[] = ["trialing", "active"]

/** Check if a subscription status allows app access. */
export function isActiveSubscription(status: SubscriptionStatus | null | undefined): boolean {
  if (!status) return false
  return ACTIVE_STATUSES.includes(status)
}

/** Check if a trial has expired. */
export function isTrialExpired(trialEndsAt: string | null | undefined): boolean {
  if (!trialEndsAt) return false
  return new Date(trialEndsAt) < new Date()
}

// ---------------------------------------------------------------------------
// Org subscription loader (for server-side checks)
// ---------------------------------------------------------------------------

export type OrgSubscription = {
  planId: SubscriptionPlan
  trialTier: TrialTier | null
  status: SubscriptionStatus
  trialEndsAt: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
}

/** Short-lived cookie that carries the trial tier picked at signup. */
export const PENDING_TRIAL_TIER_COOKIE = "pending_trial_tier"

/** Narrow an untrusted value (cookie, user metadata) to a trial tier. */
export function parseTrialTier(raw: unknown): TrialTier | null {
  return raw === "essentials" || raw === "growth" || raw === "pro" ? raw : null
}

export async function readPendingTrialTier(): Promise<TrialTier | null> {
  try {
    const { cookies } = await import("next/headers")
    const jar = await cookies()
    return parseTrialTier(jar.get(PENDING_TRIAL_TIER_COOKIE)?.value)
  } catch {
    // cookies() throws outside a request scope (cron, jobs) — safe to ignore.
    return null
  }
}

export async function clearPendingTrialTier(): Promise<void> {
  try {
    const { cookies } = await import("next/headers")
    const jar = await cookies()
    jar.delete(PENDING_TRIAL_TIER_COOKIE)
  } catch {
    // no-op outside request scope, and in Server Components (read-only
    // cookies) — the cookie then just expires on its own (1h max-age).
  }
}

/**
 * Log a failed read or write with the database's own words, then throw a plain
 * message. Some callers pass an error's message on to the browser (the
 * QuickBooks sync answers with it), so database text stays in the server log.
 */
function failRead(what: string, orgId: string, error: { message: string }): never {
  console.error(`[subscription] ${what} (org ${orgId}):`, error.message)
  throw new Error(`${what}.`)
}

const SUBSCRIPTION_COLUMNS =
  "plan_id, trial_tier, status, trial_ends_at, current_period_end, cancel_at_period_end"

type SubscriptionRow = {
  plan_id: string
  trial_tier: string | null
  status: string
  trial_ends_at: string | null
  current_period_end: string | null
  cancel_at_period_end: boolean
}

function toOrgSubscription(sub: SubscriptionRow): OrgSubscription {
  return {
    planId: sub.plan_id as SubscriptionPlan,
    trialTier: (sub.trial_tier as TrialTier | null) ?? null,
    status: sub.status as SubscriptionStatus,
    trialEndsAt: sub.trial_ends_at,
    currentPeriodEnd: sub.current_period_end,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
  }
}

/**
 * Get the current subscription for an org. If the org truly has no row, a
 * default trial is written (honouring the size picked at signup) and the row as
 * stored is returned.
 *
 * Throws when the row cannot be read or written. It never writes after a failed
 * read, and the trial insert does nothing when a row already exists, so a
 * paying or hand-set organisation (enterprise/active) can never be dropped to a
 * trial by a database hiccup or a race. Callers let the error fail the request
 * rather than fall back to trial limits.
 */
export async function getOrgSubscription(orgId: string): Promise<OrgSubscription> {
  const { createAdminClient } = await import("@/lib/supabase/admin")
  const admin = createAdminClient()

  const readRow = async (): Promise<SubscriptionRow | null> => {
    const { data, error } = await admin
      .from("subscriptions")
      .select(SUBSCRIPTION_COLUMNS)
      .eq("org_id", orgId)
      .maybeSingle()
    if (error) failRead("Could not read the subscription", orgId, error)
    return data
  }

  const existing = await readRow()
  if (existing) return toOrgSubscription(existing)

  // No subscription — create a default trial, honoring the tier cookie if
  // the user picked one during signup. ignoreDuplicates makes this an insert
  // that does nothing on conflict, never an overwrite.
  const pickedTier = await readPendingTrialTier()
  const trialEnd = new Date()
  trialEnd.setDate(trialEnd.getDate() + TRIAL_DURATION_DAYS)

  const { error: writeError } = await admin.from("subscriptions").upsert(
    {
      org_id: orgId,
      plan_id: "trial",
      trial_tier: pickedTier,
      status: "trialing",
      trial_ends_at: trialEnd.toISOString(),
    },
    { onConflict: "org_id", ignoreDuplicates: true }
  )
  if (writeError) failRead("Could not start the trial", orgId, writeError)

  if (pickedTier) await clearPendingTrialTier()

  // Read back: if another request wrote first, its row is the one that counts.
  const stored = await readRow()
  if (!stored) throw new Error("The trial subscription could not be read back.")
  return toOrgSubscription(stored)
}

export type MeteredMetric = "ai_insights" | "email_sends" | "chat_messages"
export type LimitMetric = "donors" | "ai_insights" | "chat_messages"

/**
 * Check if an org has exceeded a plan limit.
 * Returns true if the limit is exceeded (action should be blocked).
 */
export async function isLimitExceeded(
  orgId: string,
  metric: LimitMetric
): Promise<boolean> {
  const sub = await getOrgSubscription(orgId)
  const plan = resolveTrialLimits(sub.planId, sub.trialTier)

  const { createAdminClient } = await import("@/lib/supabase/admin")
  const admin = createAdminClient()

  switch (metric) {
    case "donors": {
      // Hard absolute ceiling: even Pro trials cap at ABSOLUTE_DONOR_CEILING to
      // keep the sync route inside the Vercel 60s function limit. Orgs above
      // this talk to sales (Enterprise).
      const cap = effectiveDonorCap(plan.maxDonors)
      const { count, error } = await admin
        .from("donors")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId)
      // A failed count must not read as zero donors (that would let any add through).
      if (error) failRead("Could not count donors", orgId, error)
      return (count ?? 0) >= cap
    }
    case "ai_insights": {
      if (plan.maxAiInsightsPerMonth === 0) return false
      const used = await readMonthlyUsage(orgId, "ai_insights")
      return used >= plan.maxAiInsightsPerMonth
    }
    case "chat_messages": {
      if (plan.maxChatMessagesPerMonth === 0) return false
      const used = await readMonthlyUsage(orgId, "chat_messages")
      return used >= plan.maxChatMessagesPerMonth
    }
    default:
      return false
  }
}

/**
 * This month's count for a metric. No row means nothing used yet; a failed read
 * throws rather than reading as zero, so a database hiccup cannot lift a cap.
 */
async function readMonthlyUsage(orgId: string, metric: MeteredMetric): Promise<number> {
  const { createAdminClient } = await import("@/lib/supabase/admin")
  const admin = createAdminClient()
  const now = new Date()
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
  const { data: usage, error } = await admin
    .from("subscription_usage")
    .select("count")
    .eq("org_id", orgId)
    .eq("metric", metric)
    .gte("period_start", periodStart)
    .order("period_start", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) failRead(`Could not read ${metric} usage`, orgId, error)
  return usage?.count ?? 0
}

/**
 * Read current-month usage + the plan cap for UI display. `limit === 0` means
 * unlimited on that plan.
 */
export async function getUsage(
  orgId: string,
  metric: MeteredMetric
): Promise<{ used: number; limit: number; remaining: number; resetsAt: string }> {
  const sub = await getOrgSubscription(orgId)
  const plan = resolveTrialLimits(sub.planId, sub.trialTier)
  const used = await readMonthlyUsage(orgId, metric)
  const limit =
    metric === "ai_insights"
      ? plan.maxAiInsightsPerMonth
      : metric === "chat_messages"
        ? plan.maxChatMessagesPerMonth
        : 0
  const remaining = limit === 0 ? Infinity : Math.max(0, limit - used)
  const now = new Date()
  const resetsAt = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString()
  return { used, limit, remaining: remaining === Infinity ? 0 : remaining, resetsAt }
}

/**
 * Increment a usage counter for the current billing period.
 */
export async function incrementUsage(orgId: string, metric: MeteredMetric): Promise<void> {
  const { createAdminClient } = await import("@/lib/supabase/admin")
  const admin = createAdminClient()

  const now = new Date()
  const periodStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1)

  // Atomic insert-or-increment (see migration 20260704000000_atomic_usage_increment).
  // The previous read-then-update raced under concurrency: two requests both read
  // count=N and both wrote N+1, losing increments and letting orgs exceed limits.
  const { error } = await admin.rpc("increment_usage", {
    p_org_id: orgId,
    p_metric: metric,
    p_period_start: periodStart.toISOString(),
    p_period_end: periodEnd.toISOString(),
  })
  if (error) {
    console.error("[subscription] increment_usage failed:", error.message)
  }
}
