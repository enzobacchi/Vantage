"use server"

import { z } from "zod"

import { getSessionContext } from "@/lib/auth"
import type { PageValues } from "@/lib/catalogue/cells"
import { checkColumns, readColumns } from "@/lib/catalogue/columns"
import { fetchedExportParts } from "@/lib/catalogue/export"
import { loadCustomFieldLabels, loadPageValues } from "@/lib/catalogue/loaders"
import { columnOf, type ColumnId } from "@/lib/catalogue/parts"
import type { ListMeta } from "@/lib/donor-lists/view"
import { canManageSetup } from "@/lib/donor-setup/rules"
import { loadExportRows } from "@/lib/donors-list/service"
import type { ExportRow } from "@/lib/donors-list/types"
import { localDate, safeTimeZone } from "@/lib/home/week"
import type { ResolvedFeatures } from "@/lib/org-features"
import { canSee, splitLists, toListItem } from "@/lib/reports-v2/access"
import { classifyStored, parseCriteria } from "@/lib/reports-v2/criteria"
import type { FieldDef } from "@/lib/reports-v2/fields"
import {
  listStoredReports,
  loadFieldDefs,
  loadFiscalStart,
  loadShares,
  loadStoredReport,
  loadTags,
  loadTeam,
  namesOnlyOwnOrg,
  runMembers,
} from "@/lib/reports-v2/service"
import type { Clock, ReportListItem, ReportsHome, StoredReport, Teammate } from "@/lib/reports-v2/types"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Lists on the Experience v2 Donors screen. A list is a saved v2 report that can be re-run
 * (Reports' "live" kind), with the columns it stores under `listColumns`. The organisation and
 * the user always come from the session. The browser chooses only its time zone (validated, else
 * UTC), conditions that are not saved yet (checked like stored ones), a list id (a UUID, always looked up together with the organisation and checked against
 * who may see it), and for a column's figures up to fifty donor ids (UUIDs; ids that are not this
 * organisation's get no value) and column ids from the catalogue. Every action refuses unless `experience_v2` is on, never throws to the browser,
 * reads only, and logs fixed messages with the error's message: never a name or a condition value.
 */

const LOG = "[donor-lists]"

type Admin = ReturnType<typeof createAdminClient>
type Ctx = { orgId: string; userId: string; role: string; admin: Admin; features: ResolvedFeatures }
type Refusal = "unauthorized" | "disabled"

/**
 * What the picker and the conditions window need besides the lists themselves. `canManageFields`
 * is whether the session's role (owner or admin) may change the organisation's fields.
 */
export type ListsHome = Pick<
  ReportsHome,
  "viewerId" | "today" | "team" | "teamSize" | "tags" | "fiscalYearStartMonth" | "fields"
> & { canManageFields: boolean }

async function v2Context(): Promise<({ ok: true } & Ctx) | { ok: false; reason: Refusal }> {
  const org = await getSessionContext()
  if (!org) return { ok: false, reason: "unauthorized" }
  if (!org.features.experience_v2) return { ok: false, reason: "disabled" }
  return {
    ok: true,
    orgId: org.orgId,
    userId: org.userId,
    role: org.role,
    admin: createAdminClient(),
    features: org.features,
  }
}

const timeZoneSchema = z.string().max(100).optional()
const listIdSchema = z.string().uuid()
/** The rows on one page of the table. */
const MAX_VALUE_IDS = 50
const valueIdsSchema = z
  .array(z.string().uuid())
  .min(1)
  .max(MAX_VALUE_IDS)
  .refine((ids) => new Set(ids).size === ids.length)

/** The people in one request for a file. */
const MAX_EXPORT_IDS = 500
const exportIdsSchema = z
  .array(z.string().uuid())
  .min(1)
  .max(MAX_EXPORT_IDS)
  .refine((ids) => new Set(ids).size === ids.length)

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): string {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  return localDate(new Date(), safeTimeZone(parsed.success ? parsed.data : undefined))
}

async function clockFor(ctx: Ctx, rawTimeZone: unknown): Promise<Clock> {
  return { today: todayIn(rawTimeZone), fiscalYearStartMonth: await loadFiscalStart(ctx.admin, ctx.orgId) }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "unknown"
}

/** A stored report the viewer may see, in the session's organisation; else null. */
async function visibleList(ctx: Ctx, listId: string): Promise<{ stored: StoredReport; sharedWith: string[] } | null> {
  const stored = await loadStoredReport(ctx.admin, ctx.orgId, listId)
  if (!stored) return null
  const sharedWith = (await loadShares(ctx.admin, ctx.orgId, [stored.id])).get(stored.id) ?? []
  return canSee(stored, ctx.userId, sharedWith) ? { stored, sharedWith } : null
}

function metaOf(
  ctx: Ctx,
  found: { stored: StoredReport; sharedWith: string[] },
  team: Teammate[],
  fields: readonly FieldDef[]
): ListMeta | null {
  const kind = classifyStored(found.stored)
  if (kind.kind !== "live") return null
  const read = readColumns(found.stored.listColumns, { meter: ctx.features.touchpoint_meter }, fields)
  return {
    item: toListItem(found.stored, { viewerId: ctx.userId, team, sharedWith: found.sharedWith }),
    criteria: kind.criteria,
    columns: read.columns,
    droppedColumns: read.dropped,
  }
}

// ── The picker ──────────────────────────────────────────────────────────────

/** The lists the viewer can open: their own, then the ones shared with them, each newest first. */
export async function getListsV2(input: {
  timeZone?: string
}): Promise<
  | { ok: true; mine: ReportListItem[]; shared: ReportListItem[]; home: ListsHome }
  | { ok: false; reason: Refusal | "error" }
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx

    const [team, tags, fiscalYearStartMonth, reports, shares, fields] = await Promise.all([
      loadTeam(admin, orgId, { onUnknownName: "placeholder" }),
      loadTags(admin, orgId),
      loadFiscalStart(admin, orgId),
      listStoredReports(admin, orgId),
      loadShares(admin, orgId),
      loadFieldDefs(admin, orgId),
    ])

    // Only lists that can be re-run: fixed copies and v1's ready-made reports stay in Reports.
    const items = reports.flatMap((r) => {
      const sharedWith = shares.get(r.id) ?? []
      if (!canSee(r, userId, sharedWith)) return []
      const item = toListItem(r, { viewerId: userId, team, sharedWith })
      return item.kind === "live" ? [item] : []
    })
    const { saved, shared } = splitLists(items)

    return {
      ok: true,
      mine: saved,
      shared,
      home: {
        viewerId: userId,
        today: todayIn(input?.timeZone),
        team,
        teamSize: team.length,
        tags,
        fiscalYearStartMonth,
        fields,
        canManageFields: canManageSetup(ctx.role),
      },
    }
  } catch (e) {
    console.error(`${LOG} lists failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

// ── One list ────────────────────────────────────────────────────────────────

/**
 * A saved list and the ids of the people on it. `not_found` for a list that is not this
 * organisation's, not visible to the viewer, or cannot be re-run. `needs_attention` when a
 * condition names a tag, a teammate or a field that is gone (or a field's choice no longer
 * offered): a condition is never dropped, so such a list shows no one. `fields` is the
 * organisation's own fields, for the conditions' words.
 */
export async function openListV2(input: {
  reportId: string
  timeZone?: string
}): Promise<
  | {
      ok: true
      state: "ready"
      list: ListMeta
      fields: FieldDef[]
      donorIds: string[]
      mayBeIncomplete: boolean
    }
  | { ok: true; state: "needs_attention"; list: ListMeta; fields: FieldDef[] }
  | { ok: false; reason: Refusal | "not_found" | "error" }
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const listId = listIdSchema.safeParse(input?.reportId)
    if (!listId.success) return { ok: false, reason: "not_found" }

    const found = await visibleList(ctx, listId.data)
    if (!found) return { ok: false, reason: "not_found" }
    const [team, fields] = await Promise.all([
      loadTeam(ctx.admin, ctx.orgId, { onUnknownName: "placeholder" }),
      loadFieldDefs(ctx.admin, ctx.orgId),
    ])
    const list = metaOf(ctx, found, team, fields)
    if (!list) return { ok: false, reason: "not_found" }

    if (!(await namesOnlyOwnOrg(ctx.admin, ctx.orgId, list.criteria))) {
      return { ok: true, state: "needs_attention", list, fields }
    }
    const members = await runMembers(ctx.admin, ctx.orgId, {
      criteria: list.criteria,
      clock: await clockFor(ctx, input?.timeZone),
    })
    return {
      ok: true,
      state: "ready",
      list,
      fields,
      donorIds: members.donorIds,
      mayBeIncomplete: members.mayBeIncomplete,
    }
  } catch (e) {
    console.error(`${LOG} open failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

/**
 * The people a list would hold, for conditions that are not saved (a new list, or a saved one
 * being changed). The conditions are checked like a stored list's: `invalid` when they are not
 * conditions at all, `needs_attention` when one names a tag, a teammate or a field that is not this
 * organisation's. No condition at all is everyone.
 */
export async function previewListV2(input: {
  criteria: unknown
  timeZone?: string
}): Promise<
  | { ok: true; state: "ready"; donorIds: string[]; mayBeIncomplete: boolean }
  | { ok: true; state: "needs_attention" }
  | { ok: false; reason: Refusal | "invalid" | "error" }
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const criteria = parseCriteria(input?.criteria)
    if (!criteria) return { ok: false, reason: "invalid" }
    if (!(await namesOnlyOwnOrg(ctx.admin, ctx.orgId, criteria))) return { ok: true, state: "needs_attention" }
    const members = await runMembers(ctx.admin, ctx.orgId, { criteria, clock: await clockFor(ctx, input?.timeZone) })
    return { ok: true, state: "ready", donorIds: members.donorIds, mayBeIncomplete: members.mayBeIncomplete }
  } catch (e) {
    console.error(`${LOG} preview failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

// ── A column's figures ──────────────────────────────────────────────────────

/** Whether any entry is a field column, so the organisation's fields are read only then. */
function asksForFields(raw: unknown): boolean {
  return Array.isArray(raw) && raw.some((c) => typeof c === "string" && c.startsWith("field:"))
}

/**
 * Columns that are fetched for the page: at least one, no repeats; else null. A field column is
 * accepted only if it is one of the organisation's own fields (`fields`).
 */
function pagePartsOf(raw: unknown, fields: readonly FieldDef[]): ColumnId[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null
  const parts: ColumnId[] = []
  for (const entry of raw) {
    const part = typeof entry === "string" ? columnOf(entry, fields) : null
    if (!part || part.source !== "page" || parts.includes(part.id)) return null
    parts.push(part.id)
  }
  return parts
}

/** The figures of the fetched columns for the rows on screen (fifty at most). */
export async function getColumnValuesV2(input: {
  ids: string[]
  parts: string[]
  timeZone?: string
}): Promise<{ ok: true; values: PageValues } | { ok: false; reason: Refusal | "invalid" | "error" }> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const ids = valueIdsSchema.safeParse(input?.ids)
    const fields = asksForFields(input?.parts) ? await loadFieldDefs(ctx.admin, ctx.orgId) : []
    const parts = pagePartsOf(input?.parts, fields)
    if (!ids.success || !parts) return { ok: false, reason: "invalid" }
    const values = await loadPageValues(ctx.admin, ctx.orgId, ids.data, parts, todayIn(input?.timeZone))
    return { ok: true, values }
  } catch (e) {
    console.error(`${LOG} column values failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

/**
 * One batch of a list's file (five hundred people at most): today's Donors export rows, the
 * organisation's custom columns, and the values of the list's fetched columns. `parts` is the
 * list's columns as shown; only those the file adds are read. Ids that are not this
 * organisation's donors get no row and no value.
 */
export async function getListExportV2(input: { ids: string[]; parts: string[]; timeZone?: string }): Promise<
  | { ok: true; rows: ExportRow[]; customFields: Array<{ key: string; label: string }>; values: PageValues }
  | { ok: false; reason: Refusal | "invalid" | "error" }
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const ids = exportIdsSchema.safeParse(input?.ids)
    const asked = asksForFields(input?.parts) ? await loadFieldDefs(ctx.admin, ctx.orgId) : []
    const columns = checkColumns(input?.parts, asked)
    if (!ids.success || !columns) return { ok: false, reason: "invalid" }

    const [rows, values, fields] = await Promise.allSettled([
      loadExportRows(ctx.admin, ctx.orgId, ids.data),
      loadPageValues(ctx.admin, ctx.orgId, ids.data, fetchedExportParts(columns), todayIn(input?.timeZone)),
      loadCustomFieldLabels(ctx.admin, ctx.orgId),
    ])
    if (rows.status === "rejected") throw rows.reason
    if (values.status === "rejected") throw values.reason
    // As today's export: without the custom columns the file is still made.
    if (fields.status === "rejected") console.error(`${LOG} custom fields failed`, errorMessage(fields.reason))
    return {
      ok: true,
      rows: rows.value,
      customFields: fields.status === "fulfilled" ? fields.value : [],
      values: values.value,
    }
  } catch (e) {
    console.error(`${LOG} export failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}
