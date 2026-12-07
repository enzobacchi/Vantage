import { loadTouchpointKinds, type TouchpointAdmin } from "@/lib/meter/log-touchpoint"

import { listedRows, type PointsRow, type StoredKind, type WritePlan } from "./points"

/**
 * Reading and changing an organisation's points per touchpoint. Server-only.
 *
 * Every function takes the organisation from the caller, which must have
 * taken it from the signed-in session; every statement is filtered by it.
 * Unlike `loadTouchpointKinds` (which falls back to the defaults so logging
 * never fails), these throw on any error: the window must show a failure
 * rather than defaults the organisation may have changed.
 */

/** The organisation's stored override rows. Throws on error. */
export async function loadStoredKinds(admin: TouchpointAdmin, orgId: string): Promise<StoredKind[]> {
  const { data, error } = await admin
    .from("org_touchpoint_kinds")
    .select("key, label, base_type, points, sort_order, archived")
    .eq("org_id", orgId)
  if (error) throw new Error(error.message)
  return ((data ?? []) as StoredKind[]).map((r) => ({
    key: r.key,
    label: r.label,
    base_type: r.base_type,
    points: r.points,
    sort_order: r.sort_order ?? 0,
    archived: r.archived ?? false,
  }))
}

/** The window's rows. Reads the stored rows first so a failed read throws instead of showing defaults. */
export async function loadPointsRows(admin: TouchpointAdmin, orgId: string): Promise<PointsRow[]> {
  await loadStoredKinds(admin, orgId)
  return listedRows(await loadTouchpointKinds(admin, orgId))
}

/** Writes a plan. Upserts keep each row's sort order and archived flag. Throws on error. */
export async function applyPointsPlan(admin: TouchpointAdmin, orgId: string, plan: WritePlan): Promise<void> {
  if (plan.upserts.length > 0) {
    const now = new Date().toISOString()
    const rows = plan.upserts.map((u) => ({
      org_id: orgId,
      key: u.key,
      label: u.label,
      base_type: u.base_type,
      points: u.points,
      updated_at: now,
    }))
    const { error } = await admin.from("org_touchpoint_kinds").upsert(rows, { onConflict: "org_id,key" })
    if (error) throw new Error(error.message)
  }
  if (plan.deletes.length > 0) {
    const { error } = await admin
      .from("org_touchpoint_kinds")
      .delete()
      .eq("org_id", orgId)
      .in("key", plan.deletes)
    if (error) throw new Error(error.message)
  }
}
