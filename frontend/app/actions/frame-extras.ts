"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { logAuditEvent } from "@/lib/audit"
import { getCurrentUserOrgWithRole } from "@/lib/auth"
import {
  INVALID_POINTS,
  auditSummary,
  changesFrom,
  parsePoints,
  writePlan,
  type PointsRow,
} from "@/lib/frame-extras/points"
import { applyPointsPlan, loadPointsRows, loadStoredKinds } from "@/lib/frame-extras/points-service"
import { loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { getOrgFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Points per touchpoint (Experience v2 frame extras).
 *
 * The organisation, user and role always come from the session, never from
 * the browser. The browser sends only a map of kind key to points; every key
 * must be one this organisation lists and every value a whole number from 0
 * to 100, and "before" is always re-read here. Both actions refuse unless
 * `experience_v2` and `touchpoint_meter` are on, and never throw to the
 * browser. Any member may read; owners and admins may change, and each
 * change is written to the audit log. New points apply to touchpoints logged
 * from now on.
 */

const LOG = "[frame-extras]"

const MAX_ENTRIES = 50

type Failure = {
  ok: false
  reason: "unauthorized" | "disabled" | "forbidden" | "invalid" | "error"
  error: string
}

const MESSAGES: Record<Failure["reason"], string> = {
  unauthorized: "Please sign in again.",
  disabled: "Meters are not available for this organisation.",
  forbidden: "Only an owner or admin can change points.",
  invalid: INVALID_POINTS,
  error: "That didn't work. Try again.",
}

const fail = (reason: Failure["reason"]): Failure => ({ ok: false, reason, error: MESSAGES[reason] })

const canEdit = (role: string): boolean => role === "owner" || role === "admin"

async function context() {
  const org = await getCurrentUserOrgWithRole()
  if (!org) return fail("unauthorized")
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2 || !features.touchpoint_meter) return fail("disabled")
  return { ok: true as const, orgId: org.orgId, userId: org.userId, role: org.role, admin }
}

const inputSchema = z.object({
  points: z
    .record(z.string(), z.unknown())
    .refine((p) => Object.keys(p).length <= MAX_ENTRIES),
})

// ── Read ────────────────────────────────────────────────────────────────────

export async function getTouchpointPointsV2(): Promise<
  { ok: true; rows: PointsRow[]; canEdit: boolean } | Failure
> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const rows = await loadPointsRows(ctx.admin, ctx.orgId)
    return { ok: true, rows, canEdit: canEdit(ctx.role) }
  } catch (e) {
    console.error(`${LOG} points read failed`, e)
    return fail("error")
  }
}

// ── Write ───────────────────────────────────────────────────────────────────

export async function saveTouchpointPointsV2(
  raw: unknown
): Promise<{ ok: true; rows: PointsRow[]; changed: number } | Failure> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!canEdit(ctx.role)) return fail("forbidden")

    const input = inputSchema.safeParse(raw)
    if (!input.success) return fail("invalid")

    const rows = await loadPointsRows(ctx.admin, ctx.orgId)
    const listed = new Set(rows.map((r) => r.key))
    const next: Record<string, number> = {}
    for (const [key, value] of Object.entries(input.data.points)) {
      if (!listed.has(key)) return fail("invalid")
      const points = parsePoints(value)
      if (points === null) return fail("invalid")
      next[key] = points
    }

    const changes = changesFrom(rows, next)
    if (changes.length === 0) return { ok: true, rows, changed: 0 }

    const [stored, kinds] = await Promise.all([
      loadStoredKinds(ctx.admin, ctx.orgId),
      loadTouchpointKinds(ctx.admin, ctx.orgId),
    ])
    await applyPointsPlan(ctx.admin, ctx.orgId, writePlan(changes, stored, kinds))

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "touchpoint_points.changed",
      entityType: "organization",
      entityId: ctx.orgId,
      summary: auditSummary(changes),
      details: { changes: changes.map(({ key, before, after }) => ({ key, before, after })) },
    })
    revalidatePath("/dashboard", "layout")
    return { ok: true, rows: await loadPointsRows(ctx.admin, ctx.orgId), changed: changes.length }
  } catch (e) {
    console.error(`${LOG} points save failed`, e)
    return fail("error")
  }
}
