"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { logAuditEvent } from "@/lib/audit"
import { getCurrentUserOrg } from "@/lib/auth"
import { isSetupError } from "@/lib/campaigns/errors"
import { MESSAGES, parseCampaignInput } from "@/lib/campaigns/input"
import {
  CampaignsSetupError,
  loadCampaignDays,
  loadCampaignLabel,
  loadCampaigns,
  loadPriorYearPage,
} from "@/lib/campaigns/service"
import { cardParts, pickLead } from "@/lib/campaigns/status"
import type {
  Campaign,
  CampaignsResult,
  DayTotal,
  PriorYearList,
  PriorYearPageResult,
  SaveCampaignResult,
  Section,
} from "@/lib/campaigns/types"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { getOrgFeatures, type ResolvedFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Campaigns screen. The organisation and user always come from
 * the session, never from the browser. The browser chooses only its time zone
 * (validated, else UTC), which campaign to open (validated as a UUID and only
 * ever looked up together with the session's organisation), a page offset,
 * and, when saving, the campaign's name, goal and dates (length-capped, then
 * checked by `parseCampaignInput`). Every read in lib/campaigns/service.ts
 * filters by the session's organisation. Every action refuses unless
 * `experience_v2` is on, and never throws to the browser.
 */

const LOG = "[campaigns-v2]"

type Admin = ReturnType<typeof createAdminClient>

type Refusal = "unauthorized" | "disabled"

/** The session's organisation and features, only when `experience_v2` is on. */
async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; admin: Admin; features: ResolvedFeatures } | { ok: false; reason: Refusal }
> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin, features }
}

const timeZoneSchema = z.string().max(100).optional()
const idSchema = z.string().uuid()

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): string {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return localDate(new Date(), timeZone)
}

// ── The screen ──────────────────────────────────────────────────────────────

export async function getCampaignsV2(input?: { timeZone?: string; campaignId?: string }): Promise<CampaignsResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, features } = ctx
    const today = todayIn(input?.timeZone)
    const meterOn = features.touchpoint_meter

    let campaigns: Campaign[]
    try {
      campaigns = await loadCampaigns(admin, orgId)
    } catch (e) {
      if (e instanceof CampaignsSetupError) {
        console.error(`${LOG} database change missing`, e)
        return { ok: false, reason: "setup" }
      }
      console.error(`${LOG} campaigns failed`, e)
      return { ok: false, reason: "error" }
    }

    const asked = idSchema.safeParse(input?.campaignId)
    // A campaign of another organisation is not in `campaigns`, so it selects nothing.
    const leadId = pickLead(campaigns, today, asked.success ? asked.data : null)
    const lead = leadId ? campaigns.find((c) => c.id === leadId) ?? null : null

    let days: Section<DayTotal[]> | null = null
    let priorYear: Section<PriorYearList> | null = null
    if (lead) {
      const parts = cardParts(lead, today)
      const startsOn = lead.startsOn
      const endsOn = lead.endsOn
      const wantPrior = parts.priorYear && startsOn !== null && endsOn !== null
      // allSettled never rejects, so one failing section cannot take down the other.
      const [daysResult, priorResult] = await Promise.allSettled([
        parts.needsDays ? loadCampaignDays(admin, orgId, lead.id) : Promise.resolve(null),
        wantPrior
          ? loadPriorYearPage(admin, orgId, { id: lead.id, startsOn, endsOn }, { offset: 0, meterOn })
          : Promise.resolve(null),
      ])
      if (parts.needsDays) {
        if (daysResult.status === "fulfilled" && daysResult.value !== null) {
          days = { ok: true, data: daysResult.value }
        } else {
          if (daysResult.status === "rejected") console.error(`${LOG} days failed`, daysResult.reason)
          days = { ok: false }
        }
      }
      if (wantPrior) {
        if (priorResult.status === "fulfilled" && priorResult.value !== null) {
          priorYear = { ok: true, data: priorResult.value }
        } else {
          if (priorResult.status === "rejected") console.error(`${LOG} last year failed`, priorResult.reason)
          priorYear = { ok: false }
        }
      }
    }

    return {
      ok: true,
      data: {
        today,
        campaigns,
        leadId,
        days,
        priorYear,
        features: { meter: meterOn, quickLog: features.quick_log },
      },
    }
  } catch (e) {
    console.error(`${LOG} screen failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── More of the last-year list ──────────────────────────────────────────────

const peopleSchema = z.object({
  campaignId: z.string().uuid(),
  offset: z.number().int().min(0).max(100000),
})

export async function getCampaignPeopleV2(input: {
  campaignId: string
  offset: number
  timeZone?: string
}): Promise<PriorYearPageResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const parsed = peopleSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "error" }
    const { admin, orgId, features } = ctx
    const today = todayIn(input?.timeZone)

    // Looked up by id AND the session's organisation before anything else is read.
    const label = await loadCampaignLabel(admin, orgId, parsed.data.campaignId)
    if (!label) return { ok: true, rows: [] }
    const { startsOn, endsOn } = label
    if (!cardParts(label, today).priorYear || startsOn === null || endsOn === null) return { ok: true, rows: [] }

    const list = await loadPriorYearPage(
      admin,
      orgId,
      { id: label.id, startsOn, endsOn },
      { offset: parsed.data.offset, meterOn: features.touchpoint_meter }
    )
    return { ok: true, rows: list.rows }
  } catch (e) {
    if (e instanceof CampaignsSetupError) {
      console.error(`${LOG} database change missing`, e)
      return { ok: false, reason: "setup" }
    }
    console.error(`${LOG} people failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Start or change a campaign ──────────────────────────────────────────────

const saveSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().max(500),
  goal: z.string().max(100),
  startsOn: z.string().max(40),
  endsOn: z.string().max(40),
})

type DbError = { code?: string; message: string }

/** What a database refusal means for the person saving. */
function refusal(error: DbError): SaveCampaignResult {
  if (isSetupError(error)) return { ok: false, reason: "setup" }
  if (error.code === "23505") return { ok: false, reason: "duplicate" }
  if (error.code === "23514") {
    if (error.message.includes("org_donation_options_goal_positive")) {
      return { ok: false, reason: "invalid", errors: { goal: MESSAGES.goalInvalid } }
    }
    if (error.message.includes("org_donation_options_dates_ordered")) {
      return { ok: false, reason: "invalid", errors: { endsOn: MESSAGES.endBeforeStart } }
    }
  }
  console.error(`${LOG} save refused`, error)
  return { ok: false, reason: "error" }
}

export async function saveCampaignV2(input: unknown): Promise<SaveCampaignResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const shape = saveSchema.safeParse(input)
    if (!shape.success) return { ok: false, reason: "error" }
    const { id, name: rawName, goal: rawGoal, startsOn: rawStart, endsOn: rawEnd } = shape.data

    const parsed = parseCampaignInput({ name: rawName, goal: rawGoal, startsOn: rawStart, endsOn: rawEnd })
    if (!parsed.ok) return { ok: false, reason: "invalid", errors: parsed.errors }
    const { name, goal, startsOn, endsOn } = parsed.values
    const { admin, orgId, userId } = ctx

    let saved: { id: string; name: string }
    let before: { name: string; goal: number | null; startsOn: string | null; endsOn: string | null } | null = null

    if (id === undefined) {
      const { data: maxOrder, error: orderError } = await admin
        .from("org_donation_options")
        .select("sort_order")
        .eq("org_id", orgId)
        .eq("type", "campaign")
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (orderError) return refusal(orderError)
      const sortOrder = ((maxOrder as { sort_order?: number } | null)?.sort_order ?? -1) + 1

      const { data, error } = await admin
        .from("org_donation_options")
        .insert({
          org_id: orgId,
          type: "campaign",
          name,
          sort_order: sortOrder,
          goal_amount: goal,
          starts_on: startsOn,
          ends_on: endsOn,
        })
        .select("id, name")
        .single()
      if (error) return refusal(error)
      saved = data as { id: string; name: string }
    } else {
      // Looked up by id AND the session's organisation before the write.
      const label = await loadCampaignLabel(admin, orgId, id)
      if (!label) return { ok: false, reason: "not_found" }
      before = { name: label.name, goal: label.goal, startsOn: label.startsOn, endsOn: label.endsOn }

      const { data, error } = await admin
        .from("org_donation_options")
        .update({
          name,
          goal_amount: goal,
          starts_on: startsOn,
          ends_on: endsOn,
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("org_id", orgId)
        .eq("type", "campaign")
        .select("id, name")
        .maybeSingle()
      if (error) return refusal(error)
      if (!data) return { ok: false, reason: "not_found" }
      saved = data as { id: string; name: string }
    }

    const created = id === undefined
    revalidatePath("/settings")
    revalidatePath("/dashboard/donations/entry")
    revalidatePath("/dashboard/campaigns")

    await logAuditEvent({
      orgId,
      userId,
      action: created ? "campaign.created" : "campaign.updated",
      entityType: "campaign",
      entityId: saved.id,
      summary: created ? `Started campaign "${saved.name}"` : `Changed campaign "${saved.name}"`,
      details: { before, after: { name, goal, startsOn, endsOn } },
    })

    return { ok: true, id: saved.id, name: saved.name, created }
  } catch (e) {
    if (e instanceof CampaignsSetupError) {
      console.error(`${LOG} database change missing`, e)
      return { ok: false, reason: "setup" }
    }
    console.error(`${LOG} save failed`, e)
    return { ok: false, reason: "error" }
  }
}
