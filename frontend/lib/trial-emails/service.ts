/**
 * The database and mail service behind run.ts. Server only (service-role client).
 * Every query is pinned to one subscription id or one organisation id.
 */

import { createAdminClient } from "@/lib/supabase/admin"
import { resendSender } from "@/lib/signup-follow-up/send"
import { SIGNUP_INTERVAL_KEY } from "@/lib/subscription"
import type { SubscriptionPlan } from "@/types/database"

import {
  STAGE_STAMP,
  thankNewCustomer,
  type DueTrial,
  type NoteEnv,
  type Owner,
  type StampColumn,
  type ThanksDeps,
  type TrialEmailDeps,
  type TrialStage,
} from "./run"

type Admin = ReturnType<typeof createAdminClient>

export function noteEnv(): NoteEnv {
  return {
    FOUNDER_EMAIL_FROM: process.env.FOUNDER_EMAIL_FROM,
    FOUNDER_BOOKING_URL: process.env.FOUNDER_BOOKING_URL,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  }
}

/** The organisation's first owner and their login's email, or null. */
export async function findOwner(admin: Admin, orgId: string): Promise<Owner | null> {
  const { data: member, error } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", orgId)
    .eq("role", "owner")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!member?.user_id) return null

  const { data: userRes, error: userError } = await admin.auth.admin.getUserById(member.user_id)
  if (userError) throw new Error(userError.message)
  const user = userRes?.user
  if (!user?.email) return null
  return {
    email: user.email,
    fullName: (user.user_metadata?.full_name as string | undefined)?.trim() || null,
    billingInterval: user.user_metadata?.[SIGNUP_INTERVAL_KEY],
  }
}

function stamp(column: StampColumn, value: string | null) {
  return { [column]: value } as Partial<Record<StampColumn, string | null>>
}

export function trialEmailDeps(apiKey: string, now = new Date()): TrialEmailDeps {
  const admin = createAdminClient()
  return {
    now,
    env: noteEnv(),
    send: resendSender(apiKey),
    findOwner: (orgId) => findOwner(admin, orgId),
    findDue: async (stage: TrialStage, window): Promise<DueTrial[]> => {
      const { data, error } = await admin
        .from("subscriptions")
        .select("id, org_id, trial_ends_at")
        .eq("status", "trialing")
        // Free trials only: a Stripe trial already has a card on file.
        .eq("plan_id", "trial")
        .is(STAGE_STAMP[stage], null)
        .gt("trial_ends_at", window.after)
        .lte("trial_ends_at", window.until)
      if (error) throw new Error(error.message)
      return (data ?? [])
        .filter((row) => row.trial_ends_at)
        .map((row) => ({ id: row.id, orgId: row.org_id, trialEndsAt: row.trial_ends_at as string }))
    },
    // Sets the stamp only while it is empty, so two runs can never both claim one email.
    claim: async (id, column) => {
      const { data, error } = await admin
        .from("subscriptions")
        .update(stamp(column, new Date().toISOString()))
        .eq("id", id)
        // Still a free trial: one that paid since the lookup gets no trial email.
        .eq("plan_id", "trial")
        .eq("status", "trialing")
        .is(column, null)
        .select("id")
      if (error) throw new Error(error.message)
      return (data?.length ?? 0) > 0
    },
    release: async (id, column) => {
      const { error } = await admin.from("subscriptions").update(stamp(column, null)).eq("id", id)
      if (error) throw new Error(error.message)
    },
  }
}

export function thanksDeps(apiKey: string): ThanksDeps {
  const admin = createAdminClient()
  return {
    env: noteEnv(),
    send: resendSender(apiKey),
    findOwner: (orgId) => findOwner(admin, orgId),
    // Only a paid, active row, and only while its stamp is empty.
    claimThanks: async (orgId) => {
      const { data, error } = await admin
        .from("subscriptions")
        .update({ paid_thanks_sent_at: new Date().toISOString() })
        .eq("org_id", orgId)
        .neq("plan_id", "trial")
        .eq("status", "active")
        .is("paid_thanks_sent_at", null)
        .select("plan_id")
      if (error) throw new Error(error.message)
      return (data?.[0]?.plan_id as SubscriptionPlan | undefined) ?? null
    },
    releaseThanks: async (orgId) => {
      const { error } = await admin.from("subscriptions").update({ paid_thanks_sent_at: null }).eq("org_id", orgId)
      if (error) throw new Error(error.message)
    },
  }
}

/** After a checkout is recorded: thank the new customer once. Never throws. */
export async function thankAfterCheckout(orgId: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return
  try {
    await thankNewCustomer(orgId, thanksDeps(apiKey))
  } catch (e) {
    console.error("[trial-emails] thank-you:", e instanceof Error ? e.message : e)
  }
}
