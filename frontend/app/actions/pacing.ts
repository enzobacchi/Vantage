"use server"

import { getSessionContext } from "@/lib/auth"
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
  const org = await getSessionContext()
  if (!org) return { enabled: false }
  const admin = createAdminClient()
  if (!org.features.giving_pacing) return { enabled: false }

  try {
    return { enabled: true, ok: true, pacing: await loadGivingPacing(admin, org.orgId) }
  } catch (e) {
    console.error("[pacing] failed:", e instanceof Error ? e.message : e)
    return { enabled: true, ok: false, error: "Could not load giving pacing." }
  }
}
