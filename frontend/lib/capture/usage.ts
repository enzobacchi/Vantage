import type { createAdminClient } from "@/lib/supabase/admin"

/**
 * Counts one Capture use (a read, or a recording turned into words) against
 * the organisation's usage, in the same calendar-month period as
 * `incrementUsage` in lib/subscription.ts, through the atomic
 * `increment_usage` RPC. Server-only. Never throws: a failed count must not
 * lose the person's work. Counted, not capped.
 */

type Admin = ReturnType<typeof createAdminClient>

export const CAPTURE_READ_METRIC = "capture_reads"
export const CAPTURE_VOICE_METRIC = "capture_voice"

export async function countCaptureRead(admin: Admin, orgId: string): Promise<void> {
  await countCaptureUse(admin, orgId, CAPTURE_READ_METRIC)
}

export async function countCaptureUse(
  admin: Admin,
  orgId: string,
  metric: typeof CAPTURE_READ_METRIC | typeof CAPTURE_VOICE_METRIC
): Promise<void> {
  try {
    const now = new Date()
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const periodEnd = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    const { error } = await admin.rpc("increment_usage", {
      p_org_id: orgId,
      p_metric: metric,
      p_period_start: periodStart.toISOString(),
      p_period_end: periodEnd.toISOString(),
    })
    if (error) console.error("[capture-v2] usage count failed:", error.message)
  } catch (e) {
    console.error("[capture-v2] usage count failed:", e instanceof Error ? e.message : "unknown")
  }
}
