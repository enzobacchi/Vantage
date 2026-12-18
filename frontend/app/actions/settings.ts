"use server"

import { createAdminClient } from "@/lib/supabase/admin"
import { getCurrentUserOrg, getCurrentUserOrgWithRole } from "@/lib/auth"
import { logAuditEvent } from "@/lib/audit"
import { deleteOrganizationData, removeOrphanedLogins } from "@/lib/org-teardown"
import { writeOrganization, type OrganizationUpdate } from "@/lib/organization-write"

export type OrganizationProfile = {
  name: string | null
  website_url: string | null
  logo_url: string | null
  tax_id: string | null
  legal_501c3_wording: string | null
  fiscal_year_start_month: number
}

export async function getOrganization(): Promise<OrganizationProfile | null> {
  const org = await getCurrentUserOrg()
  if (!org) return null

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("organizations")
    .select("name,website_url,logo_url,tax_id,legal_501c3_wording,fiscal_year_start_month")
    .eq("id", org.orgId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as OrganizationProfile & { fiscal_year_start_month: number | null }
  return { ...row, fiscal_year_start_month: row.fiscal_year_start_month ?? 1 }
}

export async function getOrganizationRole(): Promise<string | null> {
  const org = await getCurrentUserOrgWithRole()
  return org?.role ?? null
}

/**
 * Saves the organisation's details, owner only. Only the fields passed are written, so a screen
 * that does not show one never erases it (the website address, which neither Settings page shows
 * any more). v2's stricter checks are in `saveOrganizationV2` (`app/actions/settings-v2.ts`).
 */
export async function updateOrganization(form: OrganizationUpdate): Promise<void> {
  const org = await getCurrentUserOrgWithRole()
  if (!org) throw new Error("Unauthorized")
  if (org.role !== "owner") throw new Error("Only the organization owner can update these settings.")
  const error = await writeOrganization(org.orgId, form)
  if (error) throw new Error(error)
}

/**
 * Permanently deletes the current organization and ALL associated data, owner
 * only. Cancels any live Stripe subscription first (nothing is deleted if that
 * fails), then removes the logins of members left without an organization.
 * See lib/org-teardown.ts. Returns `{ error }` rather than throwing: Next.js
 * hides thrown server-action messages in production.
 */
export async function deleteOrganization(): Promise<{ error?: string; warning?: string }> {
  const org = await getCurrentUserOrgWithRole()
  if (!org) return { error: "Unauthorized" }
  if (org.role !== "owner") return { error: "Only the organization owner can delete the organization." }

  const admin = createAdminClient()

  // Collect members before the org row (and its memberships) is gone.
  const { data: members, error: membersError } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", org.orgId)
  if (membersError) return { error: "Could not delete the organization. Please try again." }

  try {
    await deleteOrganizationData(admin, org.orgId)
  } catch (err) {
    console.error("[settings] org delete failed:", org.orgId, err instanceof Error ? err.message : err)
    const billing = err instanceof Error && /subscription/i.test(err.message)
    return {
      error: billing
        ? "We couldn't cancel your subscription, so nothing was deleted. Please contact support@vantagedonorai.com."
        : "Could not delete the organization. Nothing further was removed; please try again or contact support@vantagedonorai.com.",
    }
  }

  // Logins left with no organization go too; otherwise the next sign-in
  // would silently create a fresh empty org with a new trial.
  const { failed } = await removeOrphanedLogins(
    admin,
    (members ?? []).map((m: { user_id: string }) => m.user_id)
  )
  if (failed.length > 0) {
    console.error("[settings] org deleted but some logins remain:", org.orgId, failed)
    return {
      warning: `${failed.length} team login${failed.length === 1 ? "" : "s"} couldn't be removed. Email support@vantagedonorai.com and we'll finish it.`,
    }
  }
  return {}
}

export async function updateProfile(form: {
  first_name: string
  last_name: string
  avatar_url: string
}): Promise<void> {
  const org = await getCurrentUserOrg()
  if (!org) throw new Error("Unauthorized")

  const fullName = [form.first_name.trim(), form.last_name.trim()].filter(Boolean).join(" ").trim()
  const supabase = createAdminClient()
  const { error } = await supabase.auth.admin.updateUserById(org.userId, {
    user_metadata: {
      full_name: fullName || undefined,
      first_name: form.first_name.trim() || undefined,
      last_name: form.last_name.trim() || undefined,
      avatar_url: form.avatar_url.trim() || undefined,
    },
  })

  if (error) throw new Error(error.message)
}

/** QuickBooks write-back opt-in (Settings → Integrations). */
export async function getQBWritebackEnabled(): Promise<boolean> {
  const org = await getCurrentUserOrg()
  if (!org) return false
  const supabase = createAdminClient()
  const { data } = await supabase
    .from("organizations")
    .select("qb_writeback_enabled")
    .eq("id", org.orgId)
    .maybeSingle()
  return !!data?.qb_writeback_enabled
}

export async function setQBWritebackEnabled(enabled: boolean): Promise<void> {
  const ctx = await getCurrentUserOrgWithRole()
  if (!ctx) throw new Error("Unauthorized")
  if (ctx.role !== "owner" && ctx.role !== "admin") {
    throw new Error("Only owners and admins can change QuickBooks settings.")
  }
  const supabase = createAdminClient()
  const { error } = await supabase
    .from("organizations")
    .update({ qb_writeback_enabled: enabled })
    .eq("id", ctx.orgId)
  if (error) throw new Error(error.message)
}

/**
 * Address fixes go to QuickBooks (Connections, v2). null when the switch is not set up yet
 * (migration missing), so the screen leaves the row out.
 */
export async function getQBAddressWritebackEnabled(): Promise<boolean | null> {
  const org = await getCurrentUserOrg()
  if (!org) return null
  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("organizations")
    .select("qb_address_writeback_enabled")
    .eq("id", org.orgId)
    .maybeSingle()
  if (error || !data) return null
  return data.qb_address_writeback_enabled === true
}

export async function setQBAddressWritebackEnabled(enabled: boolean): Promise<void> {
  const ctx = await getCurrentUserOrgWithRole()
  if (!ctx) throw new Error("Unauthorized")
  if (ctx.role !== "owner" && ctx.role !== "admin") {
    throw new Error("Only owners and admins can change QuickBooks settings.")
  }
  const supabase = createAdminClient()
  const { error } = await supabase
    .from("organizations")
    .update({ qb_address_writeback_enabled: enabled })
    .eq("id", ctx.orgId)
  if (error) throw new Error("Couldn't change this setting. Try again.")
  await logAuditEvent({
    orgId: ctx.orgId,
    userId: ctx.userId,
    action: enabled ? "quickbooks.address_writeback_on" : "quickbooks.address_writeback_off",
    entityType: "organization",
    entityId: ctx.orgId,
    summary: enabled ? "Turned on sending address fixes to QuickBooks" : "Turned off sending address fixes to QuickBooks",
  })
}
