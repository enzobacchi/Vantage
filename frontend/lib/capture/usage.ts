import type { createAdminClient } from "@/lib/supabase/admin"

/**
 * Counts one Capture read against the organisation's usage, in the same
 * calendar-month period as `incrementUsage` in lib/subscription.ts, through
 * the atomic `increment_usage` RPC. Server-only. Never throws: a failed count
 * must not lose the person's read.
 */

type Admin = ReturnType<typeof createAdminClient>

export const CAPTURE_READ_METRIC = "capture_reads"

export async function countCaptureRead(admin: Admin, orgId: string): Promise<void> {
  try {
    const now = new Date()
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    const { error } = await admin.rpc("increment_usage", {
      p_org_id: orgId,
      p_metric: CAPTURE_READ_METRIC,
      p_period_start: periodStart.toISOString(),
      p_period_end: periodEnd.toISOString(),
    })
    if (error) console.error("[capture-v2] usage count failed:", error.message)
  } catch (e) {
    console.error("[capture-v2] usage count failed:", e instanceof Error ? e.message : "unknown")
  }
}
