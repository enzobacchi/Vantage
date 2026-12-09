"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { bulkUpdateDonations, createDonation, createOrgDonationOption, retryQBPush } from "@/app/actions/donations"
import { getSessionContext } from "@/lib/auth"
import { isGiftDate, MAX_GIFT_AMOUNT, NOTE_MAX } from "@/lib/giving/add-gift"
import { resolvePeriod } from "@/lib/giving/period"
import { parseQuery, resolveQuery } from "@/lib/giving/query"
import {
  findGifts,
  findOption,
  hasAnyGift,
  loadGiftsPage,
  loadGivingShell,
  loadMonthlyGivers,
  loadNewDonors,
  loadOrgBasics,
  loadTotalsByFund,
  loadTotalsByMethod,
  loadTrendsPacing,
} from "@/lib/giving/service"
import {
  SETTABLE_METHODS,
  type GiftsPage,
  type GivingOption,
  type GivingShell,
  type Section,
  type SettableMethod,
  type TrendsData,
  type TrendsYear,
} from "@/lib/giving/types"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Giving screen. The organisation and user always come from the
 * session, never from the browser. The browser chooses only its time zone
 * (validated, else UTC), the "Show me" query (parsed field by field by
 * `parseQuery`), the page, the Trends year, and for the writes which gifts to
 * act on (validated as UUIDs, at most 50 per call, de-duplicated) and what to
 * change. Every read in lib/giving/service.ts filters by the session's
 * organisation, and every write first confirms its gifts (and any fund,
 * campaign or category) belong to that organisation. Every action refuses
 * unless `experience_v2` is on for the organisation and never throws to the
 * browser. Changing options or method, clearing the thanked mark and retrying
 * QuickBooks go through the existing actions in app/actions/donations.ts; the
 * thanked mark and its undo are guarded writes of their own, as on Home, so a
 * teammate's mark is never overwritten or removed.
 */

const LOG = "[giving-v2]"

type Admin = ReturnType<typeof createAdminClient>

type Refusal = "unauthorized" | "disabled"

/** The session's organisation, only when `experience_v2` is on. */
async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; admin: Admin } | { ok: false; reason: Refusal }
> {
  const org = await getSessionContext()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = org.features
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin }
}

const timeZoneSchema = z.string().max(100).optional()
const idsSchema = z.array(z.string().uuid()).min(1).max(50)
const pageSchema = z.number().int().min(0)
const yearSchema = z.union([z.literal("this"), z.number().int().min(1900).max(2200)])

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

/** Validated, de-duplicated ids, or null. */
function parseIds(raw: unknown): string[] | null {
  const parsed = idsSchema.safeParse(raw)
  return parsed.success ? [...new Set(parsed.data)] : null
}

function section<T>(name: string, result: PromiseSettledResult<T>): Section<T> {
  if (result.status === "fulfilled") return { ok: true, data: result.value }
  console.error(`${LOG} ${name} failed`, result.reason)
  return { ok: false }
}

/** Like `section`, but a loader that returned null (its database function is not installed) gives null. */
function optionalSection<T>(name: string, result: PromiseSettledResult<T | null>): Section<T> | null {
  if (result.status === "fulfilled") return result.value === null ? null : { ok: true, data: result.value }
  console.error(`${LOG} ${name} failed`, result.reason)
  return { ok: false }
}

// ── Shell ───────────────────────────────────────────────────────────────────

export type GivingShellV2Result = { ok: true; data: GivingShell } | { ok: false; reason: Refusal | "error" }

export async function getGivingShellV2(input: { timeZone?: string }): Promise<GivingShellV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { today } = todayIn(input?.timeZone)
    const data = await loadGivingShell(ctx.admin, ctx.orgId, { today, userId: ctx.userId })
    return { ok: true, data }
  } catch (e) {
    console.error(`${LOG} shell failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── All gifts ───────────────────────────────────────────────────────────────

export type GiftsPageV2Result = { ok: true; data: GiftsPage } | { ok: false; reason: Refusal | "error" }

export async function getGiftsPageV2(input: {
  query: unknown
  page?: number
  timeZone?: string
}): Promise<GiftsPageV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    const { today } = todayIn(input?.timeZone)
    const pageParsed = pageSchema.safeParse(input?.page)
    const page = pageParsed.success ? pageParsed.data : 0
    const { fiscalYearStartMonth } = await loadOrgBasics(admin, orgId)
    const resolved = resolveQuery(parseQuery(input?.query), { today, fiscalYearStartMonth })
    const data = await loadGiftsPage(admin, orgId, resolved, page)
    return { ok: true, data }
  } catch (e) {
    console.error(`${LOG} gifts page failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Trends ──────────────────────────────────────────────────────────────────

export type GivingTrendsV2Result = { ok: true; data: TrendsData } | { ok: false; reason: Refusal | "error" }

export async function getGivingTrendsV2(input: { year?: unknown; timeZone?: string }): Promise<GivingTrendsV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    const { today } = todayIn(input?.timeZone)
    const yearParsed = yearSchema.safeParse(input?.year)
    const year: TrendsYear = yearParsed.success ? yearParsed.data : "this"
    const { fiscalYearStartMonth } = await loadOrgBasics(admin, orgId)
    const period = resolvePeriod(year, today, fiscalYearStartMonth)

    // allSettled never rejects, so one failing section cannot take down the others.
    const [hasGifts, pacing, newDonors, monthlyGivers, byMethod, byFund] = await Promise.allSettled([
      hasAnyGift(admin, orgId),
      loadTrendsPacing(admin, orgId, period, fiscalYearStartMonth),
      loadNewDonors(admin, orgId, period),
      loadMonthlyGivers(admin, orgId, period),
      loadTotalsByMethod(admin, orgId, period),
      loadTotalsByFund(admin, orgId, period),
    ])

    // On a failed check, assume there are gifts so the sections show their own errors.
    if (hasGifts.status === "rejected") console.error(`${LOG} hasGifts failed`, hasGifts.reason)

    return {
      ok: true,
      data: {
        period,
        hasGifts: hasGifts.status === "fulfilled" ? hasGifts.value : true,
        pacing: section("pacing", pacing),
        newDonors: optionalSection("newDonors", newDonors),
        monthlyGivers: optionalSection("monthlyGivers", monthlyGivers),
        byMethod: optionalSection("byMethod", byMethod),
        byFund: optionalSection("byFund", byFund),
      },
    }
  } catch (e) {
    console.error(`${LOG} trends failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Writes ──────────────────────────────────────────────────────────────────

export type GiftChange =
  | { field: "fund" | "campaign" | "category"; optionId: string | null }
  | { field: "method"; method: SettableMethod }

const changeSchema = z.discriminatedUnion("field", [
  z.object({ field: z.literal("fund"), optionId: z.string().uuid().nullable() }),
  z.object({ field: z.literal("campaign"), optionId: z.string().uuid().nullable() }),
  z.object({ field: z.literal("category"), optionId: z.string().uuid().nullable() }),
  z.object({ field: z.literal("method"), method: z.enum(SETTABLE_METHODS) }),
])

export type ChangeGiftsV2Result =
  | { ok: true; changed: number; asked: number }
  | { ok: false; reason: Refusal | "invalid" | "option_missing" | "error" }

export async function changeGiftsV2(input: { ids: string[]; change: GiftChange }): Promise<ChangeGiftsV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    const ids = parseIds(input?.ids)
    const change = changeSchema.safeParse(input?.change)
    if (!ids || !change.success) return { ok: false, reason: "invalid" }
    const c = change.data

    // bulkUpdateDonations turns an option id from elsewhere into null, which
    // would wipe the gifts' value; refuse it here instead.
    if (c.field !== "method" && c.optionId !== null) {
      if (!(await findOption(admin, orgId, c.optionId, c.field))) return { ok: false, reason: "option_missing" }
    }

    const confirmed = (await findGifts(admin, orgId, ids)).map((g) => g.id)
    if (confirmed.length === 0) return { ok: true, changed: 0, asked: ids.length }

    let changed: number
    switch (c.field) {
      case "fund":
        changed = await bulkUpdateDonations({ donationIds: confirmed, fund_id: c.optionId })
        break
      case "campaign":
        changed = await bulkUpdateDonations({ donationIds: confirmed, campaign_id: c.optionId })
        break
      case "category":
        changed = await bulkUpdateDonations({ donationIds: confirmed, category_id: c.optionId })
        break
      case "method":
        changed = await bulkUpdateDonations({ donationIds: confirmed, payment_method: c.method })
        break
    }
    return { ok: true, changed, asked: ids.length }
  } catch (e) {
    console.error(`${LOG} change gifts failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Add a gift by hand ──────────────────────────────────────────────────────

const optionIdSchema = z.string().uuid().nullable()

const addGiftSchema = z.object({
  donorId: z.string().uuid(),
  amount: z
    .number()
    .positive()
    .max(MAX_GIFT_AMOUNT)
    .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, "cents"),
  date: z.string().max(10),
  method: z.enum(SETTABLE_METHODS),
  fundId: optionIdSchema,
  campaignId: optionIdSchema,
  categoryId: optionIdSchema,
  note: z.string().max(NOTE_MAX).nullable(),
})

export type AddGiftV2Result =
  | { ok: true; id: string }
  | { ok: false; reason: Refusal | "invalid" | "person_missing" | "option_missing" | "error" }

/**
 * Add one gift by hand. A thin checked wrapper over `createDonation`, which
 * confirms the person is in the organisation, sends the gift to QuickBooks
 * when write-back is on, recalculates the person's totals and sends the
 * new-gift notices. `createDonation` turns a fund, campaign or category from
 * elsewhere into "none"; that would save the gift without the label the
 * person chose, so each one is confirmed here first and refused instead.
 */
export async function addGiftV2(input: {
  donorId: string
  amount: number
  date: string
  method: SettableMethod
  fundId: string | null
  campaignId: string | null
  categoryId: string | null
  note: string | null
  timeZone?: string
}): Promise<AddGiftV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    const parsed = addGiftSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const gift = parsed.data
    const { today } = todayIn(input?.timeZone)
    if (!isGiftDate(gift.date, today)) return { ok: false, reason: "invalid" }

    const labels = [
      ["fund", gift.fundId],
      ["campaign", gift.campaignId],
      ["category", gift.categoryId],
    ] as const
    for (const [type, id] of labels) {
      if (id !== null && !(await findOption(admin, orgId, id, type))) return { ok: false, reason: "option_missing" }
    }

    try {
      const id = await createDonation({
        donor_id: gift.donorId,
        amount: gift.amount,
        date: gift.date,
        payment_method: gift.method,
        fund_id: gift.fundId,
        campaign_id: gift.campaignId,
        category_id: gift.categoryId,
        memo: gift.note?.trim() || null,
      })
      return { ok: true, id }
    } catch (e) {
      const message = e instanceof Error ? e.message : ""
      if (message === "Donor not found") return { ok: false, reason: "person_missing" }
      if (message === "Unauthorized") return { ok: false, reason: "unauthorized" }
      console.error(`${LOG} add gift failed`, e)
      return { ok: false, reason: "error" }
    }
  } catch (e) {
    console.error(`${LOG} add gift failed`, e)
    return { ok: false, reason: "error" }
  }
}

const OPTION_NAME_MAX = 100
const newOptionSchema = z.object({
  type: z.enum(["fund", "campaign", "category"]),
  name: z.string().trim().min(1).max(OPTION_NAME_MAX),
})

export type AddGivingOptionV2Result =
  | { ok: true; option: GivingOption }
  | { ok: false; reason: Refusal | "invalid" | "exists" | "error" }

/** A new fund, campaign or category, made while adding a gift. Any team member may, as in Settings. */
export async function addGivingOptionV2(input: {
  type: "fund" | "campaign" | "category"
  name: string
}): Promise<AddGivingOptionV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const parsed = newOptionSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    try {
      const row = await createOrgDonationOption(parsed.data.type, parsed.data.name)
      return { ok: true, option: { id: row.id, name: row.name } }
    } catch (e) {
      const message = e instanceof Error ? e.message : ""
      if (message.startsWith("An option with this name already exists")) return { ok: false, reason: "exists" }
      if (message === "Unauthorized") return { ok: false, reason: "unauthorized" }
      console.error(`${LOG} add option failed`, e)
      return { ok: false, reason: "error" }
    }
  } catch (e) {
    console.error(`${LOG} add option failed`, e)
    return { ok: false, reason: "error" }
  }
}

const UNDO_WINDOW_MS = 10 * 60 * 1000
const THANKED_BY_MAX = 120

export type MarkThankedV2Result =
  | { ok: true; ids: string[]; at: string | null; alreadyThanked: number }
  | { ok: false; reason: Refusal | "invalid" | "error" }

/**
 * Mark gifts as thanked. Only gifts not yet thanked are touched, so a
 * teammate's earlier mark is never overwritten. `at` is the stored timestamp
 * read back from the database, which `undoGiftsThankedV2` needs.
 */
export async function markGiftsThankedV2(input: { ids: string[]; thankedBy?: string }): Promise<MarkThankedV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    const ids = parseIds(input?.ids)
    const thankedByParsed = z.string().optional().safeParse(input?.thankedBy)
    if (!ids || !thankedByParsed.success) return { ok: false, reason: "invalid" }
    const thankedBy = (thankedByParsed.data ?? "").trim().slice(0, THANKED_BY_MAX) || null

    const inOrg = await findGifts(admin, orgId, ids)

    const now = new Date().toISOString()
    const { data, error } = await admin
      .from("donations")
      .update({ acknowledgment_sent_at: now, acknowledgment_sent_by: thankedBy })
      .eq("org_id", orgId)
      .in("id", ids)
      .is("acknowledgment_sent_at", null)
      .select("id, acknowledgment_sent_at")
    if (error) throw new Error(error.message)

    const rows = (data ?? []) as Array<{ id: string; acknowledgment_sent_at: string | null }>
    revalidatePath("/dashboard/donations")
    return {
      ok: true,
      ids: rows.map((r) => r.id),
      at: rows.length > 0 ? (rows[0].acknowledgment_sent_at ?? now) : null,
      alreadyThanked: Math.max(0, inOrg.length - rows.length),
    }
  } catch (e) {
    console.error(`${LOG} mark thanked failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type UndoThankedV2Result = { ok: true; count: number } | { ok: false; reason: Refusal | "invalid" | "expired" | "error" }

const undoAtSchema = z.string().min(1).max(100)

/**
 * Undo a mark made by `markGiftsThankedV2` in the last ten minutes. Clears only
 * gifts whose stored timestamp equals `at` exactly, so it can never remove a
 * teammate's mark or older acknowledgment history.
 */
export async function undoGiftsThankedV2(input: { ids: string[]; at: string }): Promise<UndoThankedV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const ids = parseIds(input?.ids)
    const at = undoAtSchema.safeParse(input?.at)
    if (!ids || !at.success) return { ok: false, reason: "invalid" }
    const markedAt = Date.parse(at.data)
    if (!Number.isFinite(markedAt)) return { ok: false, reason: "invalid" }
    const age = Date.now() - markedAt
    if (age < -60_000 || age > UNDO_WINDOW_MS) return { ok: false, reason: "expired" }

    // Compared as timestamptz in Postgres, so the "+00:00" form read back by
    // the mark and the "Z" form of the same instant both match.
    const { data, error } = await ctx.admin
      .from("donations")
      .update({ acknowledgment_sent_at: null, acknowledgment_sent_by: null })
      .eq("org_id", ctx.orgId)
      .in("id", ids)
      .eq("acknowledgment_sent_at", at.data)
      .select("id")
    if (error) throw new Error(error.message)

    revalidatePath("/dashboard/donations")
    return { ok: true, count: (data ?? []).length }
  } catch (e) {
    console.error(`${LOG} undo thanked failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type ClearThankedV2Result = { ok: true; cleared: number; asked: number } | { ok: false; reason: Refusal | "invalid" | "error" }

/** Clear the thanked mark (date and name) on gifts in the organisation that have one. */
export async function clearGiftsThankedV2(input: { ids: string[] }): Promise<ClearThankedV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const ids = parseIds(input?.ids)
    if (!ids) return { ok: false, reason: "invalid" }
    // A write of its own, like mark and undo, scoped by the gift's org_id: the
    // v1 action finds gifts through their donor, so it could not clear a gift
    // with no donor that markGiftsThankedV2 is able to mark.
    const { data, error } = await ctx.admin
      .from("donations")
      .update({ acknowledgment_sent_at: null, acknowledgment_sent_by: null })
      .eq("org_id", ctx.orgId)
      .in("id", ids)
      .not("acknowledgment_sent_at", "is", null)
      .select("id")
    if (error) throw new Error(error.message)

    revalidatePath("/dashboard/donations")
    return { ok: true, cleared: (data ?? []).length, asked: ids.length }
  } catch (e) {
    console.error(`${LOG} clear thanked failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type RetryQuickBooksV2Result =
  | { ok: true; synced: boolean; error: string | null }
  | { ok: false; reason: Refusal | "invalid" | "not_found" | "error" }

export async function retryGiftQuickBooksV2(input: { id: string }): Promise<RetryQuickBooksV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const id = z.string().uuid().safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "invalid" }
    const found = await findGifts(ctx.admin, ctx.orgId, [id.data])
    if (found.length === 0) return { ok: false, reason: "not_found" }
    // Only a push that failed is sent again. Pushing any other gift (one that
    // came from QuickBooks, say) would create a second copy there.
    if (found[0].qbStatus === "synced") return { ok: true, synced: true, error: null }
    if (found[0].qbStatus !== "failed") return { ok: false, reason: "invalid" }
    const result = await retryQBPush(id.data)
    return { ok: true, synced: result.ok, error: result.ok ? null : (result.error ?? null) }
  } catch (e) {
    console.error(`${LOG} retry QuickBooks failed`, e)
    return { ok: false, reason: "error" }
  }
}
