import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { hasMeter, parseMeterMode, type MeterMode } from "./rules"

/**
 * Reading and changing who has a meter. Server-only.
 *
 * Every function takes the organisation from the caller, which must have
 * taken it from the signed-in session; every query and database function is
 * filtered by it. If the migration (20261215000000_meter_choice) is missing,
 * reads answer "everyone" and writes report `setup`, so nothing else breaks.
 */

type Admin = ReturnType<typeof createAdminClient>
type DbError = { code?: string; message: string }

const MISSING = new Set(["42P01", "PGRST205", "42883", "PGRST202", "42703", "PGRST204"])

export function isMissingSetup(error: unknown): boolean {
  return !!error && typeof error === "object" && MISSING.has((error as DbError).code ?? "")
}

export class MeterSetupMissing extends Error {
  constructor() {
    super("Choosing who has a meter is not set up yet.")
  }
}

/** The organisation's mode; "everyone" when there is no row or no table. */
export async function loadMeterMode(admin: Admin, orgId: string): Promise<MeterMode> {
  const { data, error } = await admin.from("org_meter_settings").select("mode").eq("org_id", orgId).maybeSingle()
  if (error) {
    if (isMissingSetup(error)) return "everyone"
    throw new Error(error.message)
  }
  return parseMeterMode((data as { mode?: unknown } | null)?.mode)
}

/** Whether choosing is available at all (the migration is applied). */
export async function meterChoiceReady(admin: Admin): Promise<boolean> {
  const { error } = await admin.from("org_meter_settings").select("org_id").limit(1)
  if (!error) return true
  if (isMissingSetup(error)) return false
  throw new Error(error.message)
}

export type DonorSwitch = {
  tracked: boolean | null
  changedAt: string | null
  changedBy: string | null
}

/** One donor's switch (the donor's org is checked by the caller and again here). */
export async function loadDonorSwitch(admin: Admin, orgId: string, donorId: string): Promise<DonorSwitch> {
  const { data, error } = await admin
    .from("donor_meters")
    .select("tracked, tracked_changed_at, tracked_by")
    .eq("donor_id", donorId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (error) {
    if (isMissingSetup(error)) return { tracked: null, changedAt: null, changedBy: null }
    throw new Error(error.message)
  }
  const row = data as { tracked: boolean | null; tracked_changed_at: string | null; tracked_by: string | null } | null
  return {
    tracked: row?.tracked ?? null,
    changedAt: row?.tracked_changed_at ?? null,
    changedBy: row?.tracked_by ?? null,
  }
}

/** Whether one donor has a meter under the organisation's mode. */
export async function donorHasMeter(admin: Admin, orgId: string, donorId: string): Promise<boolean> {
  const mode = await loadMeterMode(admin, orgId)
  if (mode === "everyone") return true
  const { tracked } = await loadDonorSwitch(admin, orgId, donorId)
  return hasMeter(mode, tracked)
}

/**
 * Donors whose switch is on. `null` in "everyone" mode (everyone has one),
 * so callers can skip the read.
 */
export async function listTrackedIds(admin: Admin, orgId: string, mode?: MeterMode): Promise<Set<string> | null> {
  const resolved = mode ?? (await loadMeterMode(admin, orgId))
  if (resolved === "everyone") return null
  const rows = await fetchAllRows<{ donor_id: string }>((from, to) =>
    admin
      .from("donor_meters")
      .select("donor_id")
      .eq("org_id", orgId)
      .eq("tracked", true)
      .order("donor_id")
      .range(from, to)
  )
  return new Set(rows.map((r) => r.donor_id))
}

/** How many donors would have a meter under `mode`; writes nothing. */
export async function previewMeterMode(admin: Admin, orgId: string, mode: MeterMode): Promise<number> {
  const { data, error } = await admin.rpc("set_meter_mode", {
    p_org_id: orgId,
    p_mode: mode,
    p_user_id: null,
    p_dry_run: true,
  })
  if (error) {
    if (isMissingSetup(error)) throw new MeterSetupMissing()
    throw new Error(error.message)
  }
  return Number(data) || 0
}

/** Saves the mode (switching on people already being worked when moving to "chosen"). */
export async function saveMeterMode(admin: Admin, orgId: string, userId: string, mode: MeterMode): Promise<number> {
  const { data, error } = await admin.rpc("set_meter_mode", {
    p_org_id: orgId,
    p_mode: mode,
    p_user_id: userId,
    p_dry_run: false,
  })
  if (error) {
    if (isMissingSetup(error)) throw new MeterSetupMissing()
    throw new Error(error.message)
  }
  return Number(data) || 0
}

/** Switches donors on or off; returns the ids whose switch changed. Only the organisation's donors are touched. */
export async function setDonorsTracked(
  admin: Admin,
  orgId: string,
  userId: string,
  donorIds: readonly string[],
  tracked: boolean
): Promise<string[]> {
  if (donorIds.length === 0) return []
  const { data, error } = await admin.rpc("set_donor_meters_tracked", {
    p_org_id: orgId,
    p_donor_ids: [...donorIds],
    p_tracked: tracked,
    p_user_id: userId,
  })
  if (error) {
    if (isMissingSetup(error)) throw new MeterSetupMissing()
    throw new Error(error.message)
  }
  return ((data as Array<{ donor_id: string }> | null) ?? []).map((r) => r.donor_id)
}
