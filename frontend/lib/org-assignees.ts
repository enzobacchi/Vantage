import { createAdminClient } from "@/lib/supabase/admin"
import { resolveMemberProfiles, type MemberProfile, type MemberRow } from "@/lib/org-member-profiles"

/**
 * The people in one organisation, for a caller that has ALREADY established who is signed
 * in. `orgId` must come from that session (`getCurrentUserOrg()` and friends), never from
 * the browser: nothing here checks it. Server-only (service-role client).
 *
 * Screen loaders use these instead of the `getOrgAssignees()` / `getOrganizationMembers()`
 * server actions, which look the signed-in user up again before reading the same rows.
 */

export type OrgAssignee = {
  user_id: string
  name: string
  email: string
}

export async function listOrgMembers(orgId: string): Promise<MemberProfile[]> {
  try {
    return await listOrgMembersOrThrow(orgId)
  } catch {
    return []
  }
}

/**
 * As `listOrgMembers`, but a failed read throws instead of looking like an empty team, for a
 * screen that would otherwise show nobody (or "someone who has left") when the read failed.
 */
export async function listOrgMembersOrThrow(orgId: string): Promise<MemberProfile[]> {
  const supabase = createAdminClient()
  const { data: rows, error } = await supabase
    .from("organization_members")
    .select("id, user_id, role, created_at")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false })

  if (error) throw error
  if (!rows?.length) return []

  return resolveMemberProfiles(rows as MemberRow[], async (userId) => {
    const { data } = await supabase.auth.admin.getUserById(userId)
    return data?.user
  })
}

/** Minimal list for "looks after them" pickers and filters: ids, names and emails. */
export async function listOrgAssignees(orgId: string): Promise<OrgAssignee[]> {
  const members = await listOrgMembers(orgId)
  return members.map((m) => ({ user_id: m.user_id, name: m.name, email: m.email }))
}
