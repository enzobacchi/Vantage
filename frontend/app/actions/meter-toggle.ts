"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { logAuditEvent } from "@/lib/audit"
import { getCurrentUserOrgWithRole } from "@/lib/auth"
import { MAX_BULK, type MeterMode } from "@/lib/meter-toggle/rules"
import {
  MeterSetupMissing,
  loadMeterMode,
  meterChoiceReady,
  previewMeterMode,
  saveMeterMode,
  setDonorsTracked,
} from "@/lib/meter-toggle/service"
import { getOrgFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Choosing who has a touchpoint meter (Experience v2 slice 17).
 *
 * The organisation, user and role always come from the session, never from
 * the browser. The browser chooses only the mode (one of two words) and, for
 * the per-person switch, which donors (UUIDs, at most 50) and on or off. The
 * database functions touch only donors of the session's organisation. Every
 * action refuses unless both `experience_v2` and `touchpoint_meter` are on,
 * never throws to the browser, and writes the audit log after each change.
 * The mode is changed by owners and admins only; any team member may switch
 * a person's meter on or off.
 */

const LOG = "[meter-toggle]"

type Refusal = "unauthorized" | "disabled" | "setup"

type Failure = { ok: false; reason: Refusal | "forbidden" | "invalid" | "error"; error: string }

const MESSAGES: Record<Failure["reason"], string> = {
  unauthorized: "Please sign in again.",
  disabled: "Meters are not available for this organisation.",
  setup: "Choosing who has a meter is not set up yet.",
  forbidden: "Only an owner or admin can change who has a meter.",
  invalid: "That couldn't be read. Refresh and try again.",
  error: "That didn't save. Try again.",
}

const fail = (reason: Failure["reason"]): Failure => ({ ok: false, reason, error: MESSAGES[reason] })

const canEditMode = (role: string): boolean => role === "owner" || role === "admin"

async function context() {
  const org = await getCurrentUserOrgWithRole()
  if (!org) return fail("unauthorized")
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2 || !features.touchpoint_meter) return fail("disabled")
  return { ok: true as const, orgId: org.orgId, userId: org.userId, role: org.role, admin }
}

const modeSchema = z.enum(["everyone", "chosen"])
const idsSchema = z.array(z.string().uuid()).min(1).max(MAX_BULK)

// ── Read ────────────────────────────────────────────────────────────────────

export type MeterChoice = {
  /** False when the migration is missing: no switches, no window. */
  available: boolean
  mode: MeterMode
  canEditMode: boolean
}

export async function getMeterChoiceV2(): Promise<{ ok: true; choice: MeterChoice } | Failure> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const available = await meterChoiceReady(ctx.admin)
    const mode = available ? await loadMeterMode(ctx.admin, ctx.orgId) : "everyone"
    return { ok: true, choice: { available, mode, canEditMode: canEditMode(ctx.role) } }
  } catch (e) {
    console.error(`${LOG} choice failed`, e)
    return fail("error")
  }
}

/** How many people would have a meter under `mode`. Writes nothing; any member may ask. */
export async function previewMeterModeV2(rawMode: unknown): Promise<{ ok: true; count: number } | Failure> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const mode = modeSchema.safeParse(rawMode)
    if (!mode.success) return fail("invalid")
    return { ok: true, count: await previewMeterMode(ctx.admin, ctx.orgId, mode.data) }
  } catch (e) {
    if (e instanceof MeterSetupMissing) return fail("setup")
    console.error(`${LOG} preview failed`, e)
    return fail("error")
  }
}

// ── Write ───────────────────────────────────────────────────────────────────

export async function setMeterModeV2(rawMode: unknown): Promise<{ ok: true; mode: MeterMode; count: number } | Failure> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!canEditMode(ctx.role)) return fail("forbidden")
    const mode = modeSchema.safeParse(rawMode)
    if (!mode.success) return fail("invalid")

    const before = await loadMeterMode(ctx.admin, ctx.orgId)
    const count = await saveMeterMode(ctx.admin, ctx.orgId, ctx.userId, mode.data)

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "meter.mode_changed",
      entityType: "organization",
      entityId: ctx.orgId,
      summary:
        mode.data === "chosen" ? "Meters: only people we switch on" : "Meters: everyone",
      details: { before, after: mode.data, withMeter: count },
    })
    revalidatePath("/dashboard", "layout")
    return { ok: true, mode: mode.data, count }
  } catch (e) {
    if (e instanceof MeterSetupMissing) return fail("setup")
    console.error(`${LOG} save mode failed`, e)
    return fail("error")
  }
}

/** Switches one or more people's meters on or off. Any team member. */
export async function setDonorMetersV2(input: {
  donorIds: unknown
  on: unknown
}): Promise<{ ok: true; changed: number } | Failure> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const ids = idsSchema.safeParse(input?.donorIds)
    const on = z.boolean().safeParse(input?.on)
    if (!ids.success || !on.success) return fail("invalid")

    const unique = [...new Set(ids.data)]
    const changed = await setDonorsTracked(ctx.admin, ctx.orgId, ctx.userId, unique, on.data)

    if (changed.length > 0) {
      await logAuditEvent({
        orgId: ctx.orgId,
        userId: ctx.userId,
        action: on.data ? "meter.tracked_on" : "meter.tracked_off",
        entityType: "donor",
        entityId: changed.length === 1 ? changed[0] : undefined,
        summary: `Meter ${on.data ? "on" : "off"} for ${changed.length === 1 ? "1 person" : `${changed.length} people`}`,
        details: { donorIds: changed },
      })
    }
    for (const id of changed) revalidatePath(`/dashboard/donors/${id}`)
    return { ok: true, changed: changed.length }
  } catch (e) {
    if (e instanceof MeterSetupMissing) return fail("setup")
    console.error(`${LOG} switch failed`, e)
    return fail("error")
  }
}
