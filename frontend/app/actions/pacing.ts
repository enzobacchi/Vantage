"use server"

import { getCurrentUserOrg } from "@/lib/auth"
import { isFeatureEnabled } from "@/lib/org-features"
import { loadGivingPacing, type GivingPacing } from "@/lib/pacing/service"
import { createAdminClient } from "@/lib/supabase/admin"

export type GivingPacingResult =
  | { enabled: false }
  | { enabled: true; ok: true; pacing: GivingPacing }
  | { enabled: true; ok: false; error: string }

/**
 * Giving pacing for Home. The organisation comes from the signed-in user, and
 * the action refuses unless `giving_pacing` is switched on for it.
 */
export async function getGivingPacing(): Promise<GivingPacingResult> {
  const org = await getCurrentUserOrg()
  if (!org) return { enabled: false }
  const admin = createAdminClient()
  if (!(await isFeatureEnabled(org.orgId, "giving_pacing", admin))) return { enabled: false }

  try {
    return { enabled: true, ok: true, pacing: await loadGivingPacing(admin, org.orgId) }
  } catch (e) {
    console.error("[pacing] failed:", e instanceof Error ? e.message : e)
    return { enabled: true, ok: false, error: "Could not load giving pacing." }
  }
}
