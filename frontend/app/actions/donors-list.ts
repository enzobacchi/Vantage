"use server"

import { z } from "zod"

import { createDonor, type CreateDonorInput } from "@/app/actions/donors"
import { getCustomFieldDefinitions } from "@/app/actions/custom-fields"
import type { Section } from "@/app/actions/home"
import { getOrganizationTags } from "@/app/actions/tags"
import { listOrgAssignees } from "@/lib/org-assignees"
import { getSessionContext } from "@/lib/auth"
import { shortDate } from "@/lib/donor-profile/format"
import { loadGifts, loadInteractions, loadNotes, loadProfileDonor } from "@/lib/donor-profile/service"
import { buildNotes } from "@/lib/donor-profile/summary"
import type { InteractionInput } from "@/lib/donor-profile/types"
import { previewLine } from "@/lib/donors-list/preview"
import {
  firstGiftWindowStart,
  loadExportRows,
  loadFirstGifts,
  loadGivenThisYear,
  loadGivenThisYearAll,
  loadIndex,
  loadIndexRow,
  loadMeters,
  loadMonthlyStopped,
  loadTagMembers,
  sumCalendarYear,
} from "@/lib/donors-list/service"
import { monthlyCandidateIds } from "@/lib/donors-list/slipping"
import { standOf, toStandContext } from "@/lib/donors-list/stand"
import type {
  AddPersonInput,
  DonorPreview,
  ExportRow,
  FirstGift,
  IndexRow,
  MeterReading,
  OwnerOption,
  PreviewTouchpoint,
  Standing,
  TagOption,
} from "@/lib/donors-list/types"
import { touchpointLabel } from "@/lib/home/derive"
import { detectSlipping } from "@/lib/home/needs-you"
import type { GiftRecord } from "@/lib/home/types"
import { addMonths, localDate, safeTimeZone } from "@/lib/home/week"
import { parseDonorId } from "@/lib/meter/ask-input"
import { loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { listMeterFills } from "@/lib/meter/service"
import type { MeterMode } from "@/lib/meter-toggle/rules"
import { listTrackedIds, loadMeterMode, meterChoiceReady } from "@/lib/meter-toggle/service"
import type { ResolvedFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 donors list. The organisation and user always come from the
 * session, never from the browser. The browser chooses only its time zone
 * (validated, else UTC), which donors or tag to read (validated as UUIDs, at
 * most 50 ids per call) and, for "Add a person", the new person's fields
 * (validated, trimmed and length-capped). Every read in
 * lib/donors-list/service.ts and lib/donor-profile/service.ts filters by the
 * session's organisation; the preview looks its donor up by id AND that
 * organisation before anything else is read. Every action refuses unless
 * `experience_v2` is on for the organisation, never throws to the browser,
 * and the reads never write (the preview reads the meter through
 * `listMeterFills`, never `getDonorMeter`, which creates a meter row). The
 * only write is `addPersonV2`, through the existing `createDonor`, which
 * scopes by the session's organisation and enforces the plan's donor limit.
 */

const LOG = "[donors-list-v2]"

type Admin = ReturnType<typeof createAdminClient>

type Refusal = "unauthorized" | "disabled"

/** The session's organisation and features, only when `experience_v2` is on. */
async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; admin: Admin; features: ResolvedFeatures } | { ok: false; reason: Refusal }
> {
  const org = await getSessionContext()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = org.features
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin, features }
}

const timeZoneSchema = z.string().max(100).optional()
const idsSchema = z.array(z.string().uuid()).min(1).max(50)

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

// ── The list ────────────────────────────────────────────────────────────────

export interface DonorsListV2Data {
  today: string
  timeZone: string
  viewerId: string
  features: { meter: boolean; quickLog: boolean }
  rows: IndexRow[]
  standing: Section<Standing>
  /**
   * Who has a meter (lib/meter-toggle). Null when the meter is off, choosing
   * is not set up, or it could not be read (then everyone shows as before).
   * `trackedIds` lists the people switched on; empty in "everyone" mode.
   */
  meterChoice: { mode: MeterMode; trackedIds: string[] } | null
  tags: TagOption[]
  owners: OwnerOption[]
}

export type DonorsListV2Result =
  | { ok: true; data: DonorsListV2Data }
  | { ok: false; reason: "unauthorized" | "disabled" | "error" }

export async function getDonorsListV2(input: { timeZone?: string }): Promise<DonorsListV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, features } = ctx
    const { timeZone, today } = todayIn(input?.timeZone)
    const meterOn = features.touchpoint_meter

    let rows: IndexRow[]
    try {
      rows = await loadIndex(admin, orgId)
    } catch (e) {
      console.error(`${LOG} index failed`, e)
      return { ok: false, reason: "error" }
    }

    // allSettled never rejects, so one failing read cannot take down the others.
    const [firstGifts, monthlyStopped, meters, tags, owners] = await Promise.allSettled([
      loadFirstGifts(admin, orgId, today),
      loadMonthlyStopped(admin, orgId, rows, today),
      meterOn ? loadMeters(admin, orgId) : Promise.resolve<Record<string, MeterReading> | null>(null),
      getOrganizationTags(),
      listOrgAssignees(orgId),
    ])

    let standing: Section<Standing>
    if (firstGifts.status === "fulfilled" && monthlyStopped.status === "fulfilled" && meters.status === "fulfilled") {
      standing = {
        ok: true,
        data: { firstGifts: firstGifts.value, monthlyStopped: monthlyStopped.value, meters: meters.value },
      }
    } else {
      for (const [name, result] of [
        ["firstGifts", firstGifts],
        ["monthlyStopped", monthlyStopped],
        ["meters", meters],
      ] as const) {
        if (result.status === "rejected") console.error(`${LOG} standing ${name} failed`, result.reason)
      }
      standing = { ok: false }
    }

    if (tags.status === "rejected") console.error(`${LOG} tags failed`, tags.reason)
    if (owners.status === "rejected") console.error(`${LOG} owners failed`, owners.reason)

    let meterChoice: DonorsListV2Data["meterChoice"] = null
    if (meterOn) {
      try {
        if (await meterChoiceReady(admin)) {
          const mode = await loadMeterMode(admin, orgId)
          const tracked = await listTrackedIds(admin, orgId, mode)
          meterChoice = { mode, trackedIds: tracked ? [...tracked] : [] }
        }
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
        features: { meter: meterOn, quickLog: features.quick_log },
        rows,
        standing,
        meterChoice,
        tags: tags.status === "fulfilled" ? tags.value.map((t) => ({ id: t.id, name: t.name })) : [],
        owners: owners.status === "fulfilled" ? owners.value.map((m) => ({ userId: m.user_id, name: m.name })) : [],
      },
    }
  } catch (e) {
    console.error(`${LOG} list failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Given this year, for one page ───────────────────────────────────────────

export type DonorsPageV2Result =
  | { ok: true; givenThisYear: Record<string, number> }
  | { ok: false; reason: "unauthorized" | "disabled" | "invalid" | "error" }

export async function getDonorsPageV2(input: { ids: string[]; timeZone?: string }): Promise<DonorsPageV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const ids = idsSchema.safeParse(input?.ids)
    if (!ids.success) return { ok: false, reason: "invalid" }
    const { today } = todayIn(input?.timeZone)
    const givenThisYear = await loadGivenThisYear(ctx.admin, ctx.orgId, ids.data, today)
    return { ok: true, givenThisYear }
  } catch (e) {
    console.error(`${LOG} page failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type GivenTotalsV2Result =
  | { ok: true; givenThisYear: Record<string, number> }
  | { ok: false; reason: "unauthorized" | "disabled" | "error" }

/** Everyone's total for this calendar year, asked for only when the list is sorted by Given this year. */
export async function getGivenTotalsV2(input: { timeZone?: string }): Promise<GivenTotalsV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { today } = todayIn(input?.timeZone)
    return { ok: true, givenThisYear: await loadGivenThisYearAll(ctx.admin, ctx.orgId, today) }
  } catch (e) {
    console.error(`${LOG} given totals failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Tag members ─────────────────────────────────────────────────────────────

export type TagMembersV2Result =
  | { ok: true; donorIds: string[] }
  | { ok: false; reason: "unauthorized" | "disabled" | "not_found" | "error" }

export async function getTagMembersV2(input: { tagId: string }): Promise<TagMembersV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const tagId = z.string().uuid().safeParse(input?.tagId)
    if (!tagId.success) return { ok: false, reason: "not_found" }
    const donorIds = await loadTagMembers(ctx.admin, ctx.orgId, tagId.data)
    if (!donorIds) return { ok: false, reason: "not_found" }
    return { ok: true, donorIds }
  } catch (e) {
    console.error(`${LOG} tag members failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── The preview ─────────────────────────────────────────────────────────────

export type DonorPreviewV2Result =
  | { ok: true; data: DonorPreview }
  | { ok: false; reason: "unauthorized" | "disabled" | "not_found" | "error" }

const PREVIEW_ITEMS = 3

/** The local day of an ISO instant, or null when it is not a valid date. */
function dayOf(instant: string, timeZone: string): string | null {
  return Number.isNaN(Date.parse(instant)) ? null : localDate(instant, timeZone)
}

/**
 * The touchpoints the profile's timeline shows (every interaction except an
 * open follow-up), newest first, ordered the way the timeline orders them.
 */
function newestTouchpoints(
  interactions: readonly InteractionInput[],
  timeZone: string,
  today: string
): Array<{ row: InteractionInput; day: string | null }> {
  return interactions
    .filter((i) => !(i.type === "task" && i.status === "pending"))
    .map((row) => {
      let day = dayOf(row.date, timeZone)
      // As on the profile: a follow-up done ahead of its due day shows on today.
      if (row.type === "task" && day !== null && day > today) day = today
      return { row, day, instant: day ? Date.parse(row.date) : 0 }
    })
    .sort((a, b) => {
      if (a.day !== b.day) {
        if (a.day === null) return 1
        if (b.day === null) return -1
        return a.day < b.day ? 1 : -1
      }
      if (a.instant !== b.instant) return b.instant - a.instant
      return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0
    })
    .map(({ row, day }) => ({ row, day }))
}

export async function getDonorPreviewV2(input: { donorId: string; timeZone?: string }): Promise<DonorPreviewV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const donorId = parseDonorId(input?.donorId)
    if (!donorId) return { ok: false, reason: "not_found" }
    const { admin, orgId, features } = ctx

    // The donor first, by id AND organisation, so nothing else is read for a donor outside it.
    const donor = await loadProfileDonor(admin, orgId, donorId)
    if (!donor) return { ok: false, reason: "not_found" }

    const { timeZone, today } = todayIn(input?.timeZone)
    const meterOn = features.touchpoint_meter

    const [indexRow, gifts, interactions, notes, kinds, meterFills, assignees] = await Promise.all([
      // The same columns the list's index reads, so the stand is worked out from the same numbers.
      loadIndexRow(admin, orgId, donorId),
      loadGifts(admin, orgId, donorId),
      loadInteractions(admin, orgId, donorId),
      loadNotes(admin, orgId, donorId),
      loadTouchpointKinds(admin, orgId),
      meterOn ? listMeterFills(admin, orgId, { donorIds: [donorId] }) : Promise.resolve(null),
      listOrgAssignees(orgId).catch((e: unknown) => {
        console.error(`${LOG} preview assignees failed`, e)
        return []
      }),
    ])
    // Deleted between the two reads.
    if (!indexRow) return { ok: false, reason: "not_found" }
    const people: Record<string, string> = Object.fromEntries(assignees.map((m) => [m.user_id, m.name]))

    // The meter: a reading only when something has been logged.
    const fill = meterFills?.find((f) => f.donorId === donorId)
    const meter: MeterReading | null = fill && fill.fill >= 1 ? { fill: fill.fill, capacity: fill.capacity } : null

    // First gift on record: the earliest dated gift of any amount.
    let first: FirstGift | null = null
    for (const g of gifts) {
      if (!g.date) continue
      if (first === null || g.date < first.date) first = { date: g.date, amount: g.amount }
    }
    const firstInWindow = first !== null && first.date >= firstGiftWindowStart(today) && first.date <= today

    // Home's history: dated gifts above zero, the last 36 months.
    const since = addMonths(today, -36)
    const recentGifts: GiftRecord[] = gifts.flatMap((g) =>
      g.date && g.amount > 0 && g.date >= since ? [{ date: g.date, amount: g.amount }] : []
    )
    // Gated like the list (lib/donors-list/slipping.ts), so the two never disagree.
    const monthlyStopped =
      monthlyCandidateIds([indexRow], today).length > 0 &&
      detectSlipping({ donorId, name: indexRow.name, gifts: recentGifts }, today)?.kind === "monthly_stopped"

    const standing: Standing = {
      firstGifts: firstInWindow && first ? { [donorId]: first } : {},
      monthlyStopped: monthlyStopped ? [donorId] : [],
      meters: meterOn ? (meter ? { [donorId]: meter } : {}) : null,
    }
    const stand = standOf(indexRow, toStandContext(today, standing))

    const touchpointRows = newestTouchpoints(interactions, timeZone, today)
    const newestDated = touchpointRows.find((t) => t.day !== null)
    const lastTouchpoint =
      newestDated && newestDated.day
        ? { label: touchpointLabel(kinds, newestDated.row.touchpointType, newestDated.row.type), date: newestDated.day }
        : null

    const touchpoints: PreviewTouchpoint[] = touchpointRows.slice(0, PREVIEW_ITEMS).map(({ row, day }) => ({
      id: row.id,
      what: touchpointLabel(kinds, row.touchpointType, row.type),
      when: day ? shortDate(day, today) : "No date",
      who: row.createdBy ? (people[row.createdBy] ?? null) : null,
    }))

    const scoutLine = previewLine({
      donorId,
      name: indexRow.name,
      today,
      stand,
      meter,
      kinds,
      recentGifts,
      lastGift:
        indexRow.lastGiftDate !== null && indexRow.lastGiftAmount !== null
          ? { date: indexRow.lastGiftDate, amount: indexRow.lastGiftAmount }
          : null,
      firstGift: stand === "new" ? first : null,
      givenThisYear: sumCalendarYear(
        gifts.filter((g) => g.amount > 0),
        today
      ),
      lastTouchpoint,
    })

    return {
      ok: true,
      data: {
        donorId,
        name: indexRow.name,
        email: donor.email,
        scoutLine,
        meter,
        notes: buildNotes({ recordNotes: donor.recordNotes, notes, timeZone, today }).slice(0, PREVIEW_ITEMS),
        touchpoints,
      },
    }
  } catch (e) {
    console.error(`${LOG} preview failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Details for export and email ────────────────────────────────────────────

export type DonorDetailsV2Result =
  | { ok: true; rows: ExportRow[]; customFields: Array<{ key: string; label: string }> }
  | { ok: false; reason: "unauthorized" | "disabled" | "invalid" | "error" }

export async function getDonorDetailsV2(input: { ids: string[] }): Promise<DonorDetailsV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const ids = idsSchema.safeParse(input?.ids)
    if (!ids.success) return { ok: false, reason: "invalid" }

    const [rows, fields] = await Promise.allSettled([
      loadExportRows(ctx.admin, ctx.orgId, ids.data),
      getCustomFieldDefinitions(),
    ])
    if (rows.status === "rejected") throw rows.reason
    if (fields.status === "rejected") console.error(`${LOG} custom fields failed`, fields.reason)
    return {
      ok: true,
      rows: rows.value,
      customFields: fields.status === "fulfilled" ? fields.value.map((f) => ({ key: f.key, label: f.label })) : [],
    }
  } catch (e) {
    console.error(`${LOG} details failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Add a person ────────────────────────────────────────────────────────────

export type AddPersonV2Result =
  | { ok: true; id: string; name: string }
  | { ok: false; reason: "unauthorized" | "disabled" | "name" | "limit" | "error" }

const field = (max: number) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((v) => v?.trim() || undefined)

const addPersonSchema = z.object({
  kind: z.enum(["individual", "corporate", "school", "church"]),
  firstName: field(100),
  lastName: field(100),
  organisationName: field(200),
  email: field(320),
  phone: field(50),
  address: field(300),
  city: field(100),
  state: field(100),
  zip: field(20),
})

/** createDonor's thrown messages (app/actions/donors.ts). */
const DONOR_LIMIT_MESSAGE = "You've reached your donor limit"
const NAME_REQUIRED_MESSAGES = ["First name is required", "Organization name is required"]

export async function addPersonV2(input: AddPersonInput): Promise<AddPersonV2Result> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const parsed = addPersonSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "error" }
    const p = parsed.data

    const isPerson = p.kind === "individual"
    const name = isPerson ? [p.firstName, p.lastName].filter(Boolean).join(" ") : (p.organisationName ?? "")
    if (!name) return { ok: false, reason: "name" }

    const donorInput: CreateDonorInput = {
      donor_type: p.kind,
      ...(isPerson
        ? { first_name: p.firstName ?? null, last_name: p.lastName ?? null }
        : { display_name: p.organisationName }),
      email: p.email ?? null,
      phone: p.phone ?? null,
      billing_address: p.address ?? null,
      city: p.city ?? null,
      state: p.state ?? null,
      zip: p.zip ?? null,
    }

    try {
      const { id } = await createDonor(donorInput)
      return { ok: true, id, name }
    } catch (e) {
      const message = e instanceof Error ? e.message : ""
      if (message.startsWith(DONOR_LIMIT_MESSAGE)) return { ok: false, reason: "limit" }
      if (NAME_REQUIRED_MESSAGES.includes(message)) return { ok: false, reason: "name" }
      if (message === "Unauthorized") return { ok: false, reason: "unauthorized" }
      console.error(`${LOG} add person failed`, e)
      return { ok: false, reason: "error" }
    }
  } catch (e) {
    console.error(`${LOG} add person failed`, e)
    return { ok: false, reason: "error" }
  }
}
