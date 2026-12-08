"use server"

import { z } from "zod"

import type { Section } from "@/app/actions/home"
import { createOpportunity, deleteOpportunity, updateOpportunity } from "@/app/actions/pipeline"
import { listOrgAssignees } from "@/lib/org-assignees"
import { logAuditEvent } from "@/lib/audit"
import { getCurrentUserOrgWithRole } from "@/lib/auth"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { ASK_STATUSES, fiscalYearWindow, isOpenStatus, statusChange, statusForStage } from "@/lib/major-gifts/asks"
import { DEFAULT_RULES } from "@/lib/major-gifts/rules"
import {
  loadAsks,
  loadFiscalStartMonth,
  loadPeople,
  loadRules,
  loadWeekCounts,
  saveRulesRow,
} from "@/lib/major-gifts/service"
import {
  AMOUNT_MEASURES,
  type AmountMeasure,
  type AskRow,
  type AskStage,
  type AskStatus,
  type FiscalYearWindow,
  type MajorGiftRules,
  type OwnerOption,
  type PersonRow,
} from "@/lib/major-gifts/types"
import { loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { resolveTouchpointKinds, type TouchpointKind } from "@/lib/meter/rules"
import type { MeterMode } from "@/lib/meter-toggle/rules"
import { loadMeterMode, meterChoiceReady } from "@/lib/meter-toggle/service"
import { getOrgFeatures, type ResolvedFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Major gifts. The organisation, user and role always come from
 * the session, never from the browser. The browser chooses only its time zone
 * (validated, else UTC), the rules (validated; saved only by an owner or
 * admin, with the before and after written to the audit log) and, for asks,
 * which donor or ask to act on (UUIDs) and the ask's fields (validated,
 * trimmed, length- and range-capped). Every read in lib/major-gifts/service.ts
 * filters by the session's organisation; an ask is looked up by id AND that
 * organisation before it is changed or deleted. Asks are written only through
 * the existing v1 pipeline actions (app/actions/pipeline.ts), which scope by
 * the same organisation and check the donor belongs to it. Every action
 * refuses unless `experience_v2` is on for the organisation, never throws to
 * the browser, and the page load never writes (meters are read through
 * `donor_meter_fills`, never a call that creates a meter row).
 */

const LOG = "[major-gifts-v2]"

type Admin = ReturnType<typeof createAdminClient>

type Refusal = "unauthorized" | "disabled"

/** The session's organisation, role and features, only when `experience_v2` is on. */
async function v2Context(): Promise<
  | { ok: true; orgId: string; userId: string; role: string; admin: Admin; features: ResolvedFeatures }
  | { ok: false; reason: Refusal }
> {
  const org = await getCurrentUserOrgWithRole()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, role: org.role, admin, features }
}

const canEdit = (role: string): boolean => role === "owner" || role === "admin"

const timeZoneSchema = z.string().max(100).optional()

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

function settled<T>(name: string, result: PromiseSettledResult<T>): Section<T> {
  if (result.status === "fulfilled") return { ok: true, data: result.value }
  console.error(`${LOG} ${name} failed`, result.reason)
  return { ok: false }
}

// ── The page ────────────────────────────────────────────────────────────────

export interface MajorGiftsV2Data {
  today: string
  timeZone: string
  viewerId: string
  /** Owner or admin. */
  canEditRules: boolean
  fiscalYear: FiscalYearWindow
  features: { meter: boolean; quickLog: boolean }
  /** Who has a meter (lib/meter-toggle); null when the meter is off or choosing is not set up. */
  meterChoice: { mode: MeterMode } | null
  rules: MajorGiftRules
  team: OwnerOption[]
  kinds: TouchpointKind[]
  people: Section<{ rows: PersonRow[]; amountRuleFailed: boolean }>
  asks: Section<AskRow[]>
  week: Section<Record<string, number>>
}

export type MajorGiftsV2Result =
  | { ok: true; data: MajorGiftsV2Data }
  | { ok: false; reason: "unauthorized" | "disabled" | "error" }

export async function getMajorGiftsV2(input: { timeZone?: string }): Promise<MajorGiftsV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, features } = ctx
    const { timeZone, today } = todayIn(input?.timeZone)
    const meterOn = features.touchpoint_meter

    // Settings first; each falls back on its own.
    const [rulesResult, monthResult, teamResult, kindsResult] = await Promise.allSettled([
      loadRules(admin, orgId),
      loadFiscalStartMonth(admin, orgId),
      listOrgAssignees(orgId),
      loadTouchpointKinds(admin, orgId),
    ])
    if (rulesResult.status === "rejected") console.error(`${LOG} rules failed`, rulesResult.reason)
    if (monthResult.status === "rejected") console.error(`${LOG} fiscal month failed`, monthResult.reason)
    if (teamResult.status === "rejected") console.error(`${LOG} team failed`, teamResult.reason)
    if (kindsResult.status === "rejected") console.error(`${LOG} kinds failed`, kindsResult.reason)

    const rules = rulesResult.status === "fulfilled" ? rulesResult.value : DEFAULT_RULES
    const fiscalYear = fiscalYearWindow(today, monthResult.status === "fulfilled" ? monthResult.value : 1)
    const team: OwnerOption[] =
      teamResult.status === "fulfilled" ? teamResult.value.map((m) => ({ userId: m.user_id, name: m.name })) : []
    const kinds = kindsResult.status === "fulfilled" ? kindsResult.value : resolveTouchpointKinds([])
    const people: Record<string, string> = Object.fromEntries(team.map((m) => [m.userId, m.name]))

    const asksP = loadAsks(admin, orgId, { fiscalYear, timeZone })
    const weekP = loadWeekCounts(admin, orgId, { today, timeZone, people })
    const peopleP =
      rulesResult.status === "rejected"
        ? Promise.reject(rulesResult.reason)
        : asksP
            .then(
              (asks) => {
                // Asks are newest first, so each donor's newest open ask wins.
                const open: Record<string, string> = {}
                for (const a of asks) if (isOpenStatus(a.status) && !(a.donorId in open)) open[a.donorId] = a.id
                return open
              },
              // Asks are reported on their own; people still load, with no open asks.
              (): Record<string, string> => ({})
            )
            .then((openAskByDonor) =>
              loadPeople(admin, orgId, { rules, meterOn, today, timeZone, kinds, openAskByDonor })
            )

    // allSettled never rejects, so one failing section cannot take down the others.
    const [asks, peopleResult, week] = await Promise.allSettled([asksP, peopleP, weekP])

    let meterChoice: { mode: MeterMode } | null = null
    if (meterOn) {
      try {
        if (await meterChoiceReady(admin)) meterChoice = { mode: await loadMeterMode(admin, orgId) }
      } catch (e) {
        console.error(`${LOG} meter choice failed`, e)
      }
    }

    return {
      ok: true,
      data: {
        today,
        timeZone,
        viewerId: ctx.userId,
        canEditRules: canEdit(ctx.role),
        fiscalYear,
        features: { meter: meterOn, quickLog: features.quick_log },
        meterChoice,
        rules,
        team,
        kinds,
        people: settled("people", peopleResult),
        asks: settled("asks", asks),
        week: settled("week", week),
      },
    }
  } catch (e) {
    console.error(`${LOG} page failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Who's on this list ──────────────────────────────────────────────────────

export type SaveMajorGiftRulesV2Result =
  | { ok: true; rules: MajorGiftRules }
  | { ok: false; reason: "unauthorized" | "disabled" | "forbidden" | "invalid" | "error" }

const amountSchema = z.number().finite().gt(0).lte(1_000_000_000)

const rulesSchema = z
  .object({
    includeWorking: z.boolean(),
    includeAssigned: z.boolean(),
    includeAmount: z.boolean(),
    amount: amountSchema.nullable(),
    amountMeasure: z.custom<AmountMeasure>(
      (v) => typeof v === "string" && (AMOUNT_MEASURES as readonly string[]).includes(v)
    ),
  })
  .refine((r) => !r.includeAmount || r.amount !== null)

const MEASURE_WORDS: Record<AmountMeasure, string> = {
  fiscal_year: "in one fiscal year",
  lifetime: "in their lifetime",
  single_gift: "in a single gift",
}

function rulesSummary(r: MajorGiftRules): string {
  const on: string[] = []
  if (r.includeWorking) on.push("people you're working")
  if (r.includeAssigned) on.push("people someone looks after")
  if (r.includeAmount && r.amount !== null) on.push(`givers of ${r.amount} or more ${MEASURE_WORDS[r.amountMeasure]}`)
  return on.length > 0 ? `Major gifts list now includes ${on.join(", ")}` : "Major gifts list rules all switched off"
}

export async function saveMajorGiftRulesV2(input: MajorGiftRules): Promise<SaveMajorGiftRulesV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    if (!canEdit(ctx.role)) return { ok: false, reason: "forbidden" }
    const parsed = rulesSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const after: MajorGiftRules = {
      includeWorking: parsed.data.includeWorking,
      includeAssigned: parsed.data.includeAssigned,
      includeAmount: parsed.data.includeAmount,
      amount: parsed.data.amount,
      amountMeasure: parsed.data.amountMeasure,
    }

    const before = await loadRules(ctx.admin, ctx.orgId)
    await saveRulesRow(ctx.admin, ctx.orgId, ctx.userId, after)
    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "major_gift_rules.updated",
      entityType: "organization",
      entityId: ctx.orgId,
      summary: rulesSummary(after),
      details: { before, after },
    })
    return { ok: true, rules: after }
  } catch (e) {
    console.error(`${LOG} save rules failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Asks ────────────────────────────────────────────────────────────────────

type AskFailure = { ok: false; reason: "unauthorized" | "disabled" | "invalid" | "not_found" | "error" }

const STAGES = ["planning", "asked", "promised", "received", "declined"] as const satisfies readonly AskStage[]

/** "YYYY-MM-DD" that is a real calendar day. */
const daySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`)
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
  })

const askFields = {
  title: z
    .string()
    .max(200)
    .transform((s) => s.trim()),
  amount: z.number().finite().gte(0).lte(1_000_000_000),
  stage: z.enum(STAGES),
  expectedDate: daySchema.nullable(),
}

const addAskSchema = z.object({ donorId: z.string().uuid(), ...askFields })
const updateAskSchema = z.object({ id: z.string().uuid(), ...askFields })
const deleteAskSchema = z.object({ id: z.string().uuid() })

/** The existing pipeline actions report failures as text. */
function pipelineFailure(error: string): AskFailure {
  if (error === "Unauthorized") return { ok: false, reason: "unauthorized" }
  if (error === "Donor not found") return { ok: false, reason: "not_found" }
  console.error(`${LOG} pipeline action failed`, error)
  return { ok: false, reason: "error" }
}

const isAskStatus = (v: unknown): v is AskStatus =>
  typeof v === "string" && (ASK_STATUSES as readonly string[]).includes(v)

/**
 * The ask, by id AND the session's organisation, on the ask itself and on its
 * donor (as the page's read does); null when it is not this organisation's.
 */
async function findAsk(admin: Admin, orgId: string, id: string): Promise<{ donorId: string; status: AskStatus } | null> {
  const { data, error } = await admin
    .from("opportunities")
    .select("id, donor_id, status, donors!inner(org_id)")
    .eq("id", id)
    .eq("organization_id", orgId)
    .eq("donors.org_id", orgId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!data) return null
  const row = data as { donor_id: string; status: unknown }
  if (!isAskStatus(row.status)) throw new Error(`Unknown ask status: ${String(row.status)}`)
  return { donorId: row.donor_id, status: row.status }
}

export type AddAskV2Result = { ok: true; id: string; donorId: string; status: AskStatus } | AskFailure

export async function addAskV2(input: {
  donorId: string
  title: string
  amount: number
  stage: AskStage
  expectedDate: string | null
}): Promise<AddAskV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const parsed = addAskSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const a = parsed.data
    const status = statusForStage(a.stage)

    const result = await createOpportunity({
      donor_id: a.donorId,
      title: a.title,
      amount: a.amount,
      status,
      expected_date: a.expectedDate,
    })
    if (!result.ok) return pipelineFailure(result.error)
    return { ok: true, id: result.id, donorId: a.donorId, status }
  } catch (e) {
    console.error(`${LOG} add ask failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type UpdateAskV2Result = { ok: true; donorId: string; from: AskStatus; to: AskStatus } | AskFailure

export async function updateAskV2(input: {
  id: string
  title: string
  amount: number
  stage: AskStage
  expectedDate: string | null
}): Promise<UpdateAskV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const parsed = updateAskSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const a = parsed.data

    const current = await findAsk(ctx.admin, ctx.orgId, a.id)
    if (!current) return { ok: false, reason: "not_found" }
    // Only a different stage changes the status, so a qualified ask left in Planning stays qualified.
    const change = statusChange(current.status, a.stage)

    const result = await updateOpportunity(a.id, {
      title: a.title,
      amount: a.amount,
      expected_date: a.expectedDate,
      ...(change !== null ? { status: change } : {}),
    })
    if (!result.ok) return pipelineFailure(result.error)
    return { ok: true, donorId: current.donorId, from: current.status, to: change ?? current.status }
  } catch (e) {
    console.error(`${LOG} update ask failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type DeleteAskV2Result = { ok: true } | AskFailure

export async function deleteAskV2(input: { id: string }): Promise<DeleteAskV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const parsed = deleteAskSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }

    // The existing action reports success when nothing matched, so check first.
    const current = await findAsk(ctx.admin, ctx.orgId, parsed.data.id)
    if (!current) return { ok: false, reason: "not_found" }

    const result = await deleteOpportunity(parsed.data.id)
    if (!result.ok) return pipelineFailure(result.error)
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} delete ask failed`, e)
    return { ok: false, reason: "error" }
  }
}
