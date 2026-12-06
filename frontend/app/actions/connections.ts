"use server"

import type { Section } from "@/app/actions/home"
import { getCurrentUserOrg } from "@/lib/auth"
import { loadArrivals, loadGroupEmail, type ConnectionsV2Result } from "@/lib/connections/service"
import { addDays, localDate, safeTimeZone, startOfLocalDayUtc } from "@/lib/home/week"
import { getOrgFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Connections. The organisation and user always come from the
 * session; the browser chooses only its time zone (validated, else UTC) and
 * passes no ids. Refuses unless `experience_v2` is on for the organisation.
 * QuickBooks and Gmail are read by the screen from their existing status routes.
 */

function section<T>(name: string, result: PromiseSettledResult<T>): Section<T> {
  if (result.status === "fulfilled") return { ok: true, data: result.value }
  console.error(`[connections-v2] ${name} failed`, result.reason)
  return { ok: false }
}

/** The signed-in user's email; null if unknown. */
async function loadUserEmail(admin: ReturnType<typeof createAdminClient>, userId: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error || !data?.user) return null
  return data.user.email ?? null
}

export async function getConnectionsV2(input: { timeZone?: string }): Promise<ConnectionsV2Result> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }

  const timeZone = safeTimeZone(input?.timeZone)
  const now = new Date()
  const today = localDate(now, timeZone)
  // The window: today and the six days before it, in the browser's time zone.
  const since = startOfLocalDayUtc(addDays(today, -6), timeZone)
  const { orgId } = org

  // allSettled never rejects, so one failing section cannot take down the others.
  const [arrivals, groupEmail, userEmail] = await Promise.allSettled([
    loadArrivals(admin, orgId, since),
    loadGroupEmail(admin, orgId),
    loadUserEmail(admin, org.userId),
  ])

  if (userEmail.status === "rejected") console.error("[connections-v2] userEmail failed", userEmail.reason)

  return {
    ok: true,
    data: {
      now: now.toISOString(),
      today,
      timeZone,
      userEmail: userEmail.status === "fulfilled" ? userEmail.value : null,
      arrivals: section("arrivals", arrivals),
      groupEmail: section("groupEmail", groupEmail),
    },
  }
}
