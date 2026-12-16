"use server"

import { anthropic } from "@ai-sdk/anthropic"
import { generateObject, NoObjectGeneratedError } from "ai"
import { z } from "zod"

import { getSessionContext } from "@/lib/auth"
import { loadDonorPiiIndex } from "@/lib/chat/donor-pii-index"
import { ChatPIIRedactor } from "@/lib/chat/pii-redactor"
import { localDate, safeTimeZone } from "@/lib/home/week"
import type { ResolvedFeatures } from "@/lib/org-features"
import { checkRateLimit } from "@/lib/rate-limit"
import { checkColumns } from "@/lib/catalogue/columns"
import { VALID_COLUMN_IDS } from "@/lib/reports/run-filter-query"
import { canManage, canSee, splitLists, toListItem } from "@/lib/reports-v2/access"
import { askQuestion, cleanQuestion, isOrdinaryWord, modelAnswerSchema } from "@/lib/reports-v2/ask"
import {
  belongsToOrg,
  buildFilterCriteria,
  classifyStored,
  compile,
  listColumnsToWrite,
  parseCriteria,
  resolvePeriod,
  storedListColumns,
} from "@/lib/reports-v2/criteria"
import type { FieldDef } from "@/lib/reports-v2/fields"
import { answerSentence } from "@/lib/reports-v2/results"
import {
  contentCsv,
  exportTable,
  insertReport,
  listStoredReports,
  loadDonorWordSources,
  loadFieldDefs,
  loadFiscalStart,
  loadFolders,
  loadShares,
  loadStoredReport,
  loadTags,
  loadTeam,
  namesOnlyOwnOrg,
  runCriteria,
  runWithTable,
  updateReport,
} from "@/lib/reports-v2/service"
import {
  DEFAULT_EXPORT_COLUMNS,
  type Answer,
  type AskRefusal,
  type AskResult,
  type Clock,
  type Criteria,
  type ExportTable,
  type FolderOption,
  type Lookups,
  type OpenedReport,
  type ReportListItem,
  type ReportsHome,
  type ReportsV2Actions,
  type Result,
  type StoredReport,
  type TagOption,
  type Teammate,
  type Visibility,
} from "@/lib/reports-v2/types"
import { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all"
import { incrementUsage, isLimitExceeded } from "@/lib/subscription"

/**
 * Experience v2 Reports. The organisation and user always come from the
 * session, never from the browser. The browser chooses only its time zone
 * (validated, else UTC), conditions (validated by `parseCriteria`; every tag
 * must be this organisation's and every owner a member of it), a report id
 * (a UUID, always looked up together with the organisation), export columns
 * (known ids only), a list's columns for Donors (`checkColumns`: catalogue ids,
 * no repeats, eight at most) and a title. Every action refuses unless `experience_v2`
 * is on, never throws to the browser, and logs only fixed messages with the
 * error's message: never a question, a name or a condition value.
 *
 * Asking sends the model only the question with names hidden, today's date
 * and a fixed description (lib/reports-v2/ask.ts). If the names cannot be
 * loaded, the model is not called.
 */

const LOG = "[reports-v2]"
const MODEL_ID = "claude-haiku-4-5-20251001"
const ASK_TIMEOUT_MS = 20_000
const ASK_MAX_OUTPUT_TOKENS = 1024
const ASK_PER_MINUTE = 20
const TITLE_MAX = 120

type Admin = ReturnType<typeof createAdminClient>

type Ctx = { orgId: string; userId: string; admin: Admin; features: ResolvedFeatures }

/** The session's organisation and features, only when `experience_v2` is on. */
async function v2Context(): Promise<({ ok: true } & Ctx) | { ok: false; reason: "unauthorized" | "disabled" }> {
  const org = await getSessionContext()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = org.features
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin, features }
}

const timeZoneSchema = z.string().max(100).optional()
const reportIdSchema = z.string().uuid()
const columnsSchema = z
  .array(z.string().refine((c) => VALID_COLUMN_IDS.has(c)))
  .min(1)
  .max(VALID_COLUMN_IDS.size)
  .refine((cols) => new Set(cols).size === cols.length)
const titleSchema = z.string().transform((s) => s.trim()).pipe(z.string().min(1).max(TITLE_MAX))

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): string {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return localDate(new Date(), timeZone)
}

async function clockFor(ctx: Ctx, rawTimeZone: unknown): Promise<Clock> {
  return { today: todayIn(rawTimeZone), fiscalYearStartMonth: await loadFiscalStart(ctx.admin, ctx.orgId) }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "unknown"
}

// ── Checking conditions ─────────────────────────────────────────────────────

/**
 * Valid conditions naming only this organisation's tags and members; else null.
 * At least one condition, unless `allowEveryone`: only a list (a write that
 * carries `listColumns`, or the export of a saved list) may be everyone.
 */
async function checkedCriteria(ctx: Ctx, raw: unknown, opts?: { allowEveryone?: boolean }): Promise<Criteria | null> {
  const criteria = parseCriteria(raw)
  if (!criteria) return null
  if (criteria.conditions.length === 0 && !opts?.allowEveryone) return null
  return (await namesOnlyOwnOrg(ctx.admin, ctx.orgId, criteria)) ? criteria : null
}

function effectiveColumns(stored: unknown): string[] {
  const cols = Array.isArray(stored)
    ? [...new Set(stored.filter((c): c is string => typeof c === "string" && VALID_COLUMN_IDS.has(c)))]
    : []
  return cols.length > 0 ? cols : [...DEFAULT_EXPORT_COLUMNS]
}

function lookupsFor(
  viewerId: string,
  team: Teammate[],
  tags: TagOption[],
  clock: Clock,
  fields: readonly FieldDef[]
): Lookups {
  return { viewerId, team, tags, clock, fields }
}

// ── The page ────────────────────────────────────────────────────────────────

export async function getReportsV2(input: { timeZone: string }): Promise<Result<ReportsHome>> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx
    const today = todayIn(input?.timeZone)

    const [team, tags, fiscal, folders, lists, fields] = await Promise.allSettled([
      loadTeam(admin, orgId, { onUnknownName: "placeholder" }),
      loadTags(admin, orgId),
      loadFiscalStart(admin, orgId),
      loadFolders(admin, orgId),
      Promise.all([listStoredReports(admin, orgId), loadShares(admin, orgId)]),
      loadFieldDefs(admin, orgId),
    ])
    if (
      team.status === "rejected" ||
      tags.status === "rejected" ||
      fiscal.status === "rejected" ||
      fields.status === "rejected"
    ) {
      for (const [name, r] of [
        ["team", team],
        ["tags", tags],
        ["fiscal year", fiscal],
        ["fields", fields],
      ] as const) {
        if (r.status === "rejected") console.error(`${LOG} home ${name} failed`, errorMessage(r.reason))
      }
      return { ok: false, reason: "error" }
    }
    if (folders.status === "rejected") console.error(`${LOG} home folders failed`, errorMessage(folders.reason))
    if (lists.status === "rejected") console.error(`${LOG} home lists failed`, errorMessage(lists.reason))

    let saved: ReportListItem[] = []
    let shared: ReportListItem[] = []
    if (lists.status === "fulfilled") {
      const [reports, shares] = lists.value
      const items = reports.flatMap((r) => {
        const sharedWith = shares.get(r.id) ?? []
        return canSee(r, userId, sharedWith) ? [toListItem(r, { viewerId: userId, team: team.value, sharedWith })] : []
      })
      ;({ saved, shared } = splitLists(items))
    }

    return {
      ok: true,
      data: {
        viewerId: userId,
        today,
        listsOk: lists.status === "fulfilled",
        saved,
        shared,
        folders: folders.status === "fulfilled" ? folders.value : ([] as FolderOption[]),
        team: team.value,
        teamSize: team.value.length,
        tags: tags.value,
        fiscalYearStartMonth: fiscal.value,
        features: { touchpointMeter: ctx.features.touchpoint_meter },
        fields: fields.value,
      },
    }
  } catch (e) {
    console.error(`${LOG} home failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

// ── Running ─────────────────────────────────────────────────────────────────

export async function runReportV2(input: {
  criteria: unknown
  timeZone: string
}): Promise<Result<Answer, "invalid">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const criteria = await checkedCriteria(ctx, input?.criteria)
    if (!criteria) return { ok: false, reason: "invalid" }
    const clock = await clockFor(ctx, input?.timeZone)
    const answer = await runCriteria(ctx.admin, ctx.orgId, {
      criteria,
      clock,
      touchpointMeter: ctx.features.touchpoint_meter,
    })
    return { ok: true, data: answer }
  } catch (e) {
    console.error(`${LOG} run failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

/** The report by id and organisation, with its share list, only when the viewer may see it. */
async function visibleReport(
  ctx: Ctx,
  reportId: string
): Promise<{ stored: StoredReport; sharedWith: string[] } | null> {
  const stored = await loadStoredReport(ctx.admin, ctx.orgId, reportId)
  if (!stored) return null
  const sharedWith = (await loadShares(ctx.admin, ctx.orgId, [stored.id])).get(stored.id) ?? []
  if (!canSee(stored, ctx.userId, sharedWith)) return null
  return { stored, sharedWith }
}

/** Whether `rawId` names a saved list (a report that carries list columns) the caller can see. */
async function isVisibleList(ctx: Ctx, rawId: unknown): Promise<boolean> {
  if (rawId === undefined) return false
  const reportId = reportIdSchema.safeParse(rawId)
  if (!reportId.success) return false
  const found = await visibleReport(ctx, reportId.data)
  return found !== null && storedListColumns(found.stored.listColumns) !== undefined
}

export async function openReportV2(input: {
  reportId: string
  timeZone: string
}): Promise<Result<OpenedReport, "not_found">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const reportId = reportIdSchema.safeParse(input?.reportId)
    if (!reportId.success) return { ok: false, reason: "not_found" }

    const found = await visibleReport(ctx, reportId.data)
    if (!found) return { ok: false, reason: "not_found" }
    const team = await loadTeam(ctx.admin, ctx.orgId, { onUnknownName: "placeholder" })
    const item = toListItem(found.stored, { viewerId: ctx.userId, team, sharedWith: found.sharedWith })

    const kind = classifyStored(found.stored)
    if (kind.kind !== "live") return { ok: true, data: { item, kind: kind.kind } }

    const clock = await clockFor(ctx, input?.timeZone)
    const answer = await runCriteria(ctx.admin, ctx.orgId, {
      criteria: kind.criteria,
      clock,
      touchpointMeter: ctx.features.touchpoint_meter,
    })
    return {
      ok: true,
      data: { item, kind: "live", answer, exportColumns: effectiveColumns(found.stored.selectedColumns) },
    }
  } catch (e) {
    console.error(`${LOG} open failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

// ── Asking ──────────────────────────────────────────────────────────────────

export async function askReportV2(input: {
  question: string
  timeZone: string
}): Promise<Result<AskResult, AskRefusal>> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx

    const question = cleanQuestion(input?.question)
    if (question === null) return { ok: false, reason: "invalid" }

    const rl = await checkRateLimit(`reports-ask:${orgId}`, ASK_PER_MINUTE, 60_000)
    if (rl.limited) return { ok: false, reason: "busy" }

    if (await isLimitExceeded(orgId, "chat_messages")) return { ok: false, reason: "limit" }

    if (!process.env.ANTHROPIC_API_KEY) return { ok: false, reason: "unavailable" }

    // Everything the names are hidden with. Any failure: the model is not called.
    let team: Teammate[]
    let tags: TagOption[]
    let clock: Clock
    let redactor: ChatPIIRedactor
    let donorNames: string[]
    let places: string[]
    try {
      const [teamRows, tagRows, fiscal, donors, options, wordSources] = await Promise.all([
        // A teammate whose name can't be loaded can't be hidden, so the question is not sent.
        loadTeam(admin, orgId, { onUnknownName: "throw" }),
        loadTags(admin, orgId),
        loadFiscalStart(admin, orgId),
        loadDonorPiiIndex(admin, orgId),
        fetchAllRows<{ type: string; name: string | null }>((from, to) =>
          admin
            .from("org_donation_options")
            .select("type, name")
            .eq("org_id", orgId)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to)
        ),
        loadDonorWordSources(admin, orgId),
      ])
      team = teamRows
      tags = tagRows
      clock = { today: todayIn(input?.timeZone), fiscalYearStartMonth: fiscal }
      redactor = new ChatPIIRedactor()
      // A record named only "Cash" or "Online" is a bookkeeping bucket: its name stays, its email and phone are still hidden.
      const named = donors.map((d) =>
        d.display_name && isOrdinaryWord(d.display_name) ? { ...d, display_name: null } : d
      )
      redactor.seedFromDonors(named)
      redactor.seedOptions(options)
      donorNames = [...named.flatMap((d) => (d.display_name ? [d.display_name] : [])), ...wordSources.nameParts]
      places = wordSources.places
    } catch (e) {
      console.error(`${LOG} ask names failed`, errorMessage(e))
      return { ok: false, reason: "unavailable" }
    }

    let answered = false
    let outcome: Awaited<ReturnType<typeof askQuestion>>
    try {
      outcome = await askQuestion({
        question,
        clock,
        tags,
        team,
        donorNames,
        places,
        viewerId: userId,
        redactDonorText: (t) => redactor.redactUserText(t),
        validate: parseCriteria,
        generate: async ({ system, prompt }) => {
          try {
            const result = await generateObject({
              model: anthropic(MODEL_ID),
              schema: modelAnswerSchema,
              system,
              prompt,
              temperature: 0,
              maxOutputTokens: ASK_MAX_OUTPUT_TOKENS,
              maxRetries: 1,
              abortSignal: AbortSignal.timeout(ASK_TIMEOUT_MS),
              // The flat answer schema has more optional fields than Anthropic's native
              // structured output accepts ("Schema is too complex"); the JSON tool has no
              // such limit and Haiku 4.5 supports forced tool use.
              providerOptions: { anthropic: { structuredOutputMode: "jsonTool" } },
            })
            answered = true
            return result.object
          } catch (e) {
            // The model answered, but not with a usable object.
            if (NoObjectGeneratedError.isInstance(e)) answered = true
            throw e
          }
        },
      })
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) {
        outcome = { kind: "unclear" }
      } else {
        console.error(`${LOG} ask model failed`, errorMessage(e))
        return { ok: false, reason: "unavailable" }
      }
    }

    if (answered) {
      try {
        await incrementUsage(orgId, "chat_messages")
      } catch (e) {
        console.error(`${LOG} ask usage failed`, errorMessage(e))
      }
    }

    if (outcome.kind === "not_a_list") return { ok: true, data: { kind: "not_a_list", aboutCampaign: outcome.aboutCampaign } }
    if (outcome.kind === "unclear") return { ok: true, data: { kind: "unclear" } }

    const memberIds = new Set(team.map((t) => t.userId))
    if (!belongsToOrg(outcome.criteria, new Set(tags.map((t) => t.id)), memberIds)) {
      return { ok: false, reason: "invalid" }
    }
    const answer = await runCriteria(admin, orgId, {
      criteria: outcome.criteria,
      clock,
      touchpointMeter: ctx.features.touchpoint_meter,
    })
    return { ok: true, data: { kind: "list", answer } }
  } catch (e) {
    console.error(`${LOG} ask failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

// ── Export ──────────────────────────────────────────────────────────────────

export async function exportReportV2(input: {
  criteria: unknown
  columns: string[]
  timeZone: string
  reportId?: string
}): Promise<Result<ExportTable, "invalid">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const columns = columnsSchema.safeParse(input?.columns)
    if (!columns.success) return { ok: false, reason: "invalid" }
    let criteria = await checkedCriteria(ctx, input?.criteria)
    // No conditions is everyone: exported only for a saved list the caller can see.
    if (!criteria && (await isVisibleList(ctx, input?.reportId))) {
      criteria = await checkedCriteria(ctx, input?.criteria, { allowEveryone: true })
    }
    if (!criteria) return { ok: false, reason: "invalid" }
    const clock = await clockFor(ctx, input?.timeZone)
    const table = await exportTable(ctx.admin, ctx.orgId, {
      criteria,
      clock,
      columns: columns.data,
      touchpointMeter: ctx.features.touchpoint_meter,
    })
    return { ok: true, data: table }
  } catch (e) {
    console.error(`${LOG} export failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

// ── Saving ──────────────────────────────────────────────────────────────────

/** What a saved v2 report stores: the conditions and a CSV copy for the phone app and the v1 screen. */
async function buildStored(
  ctx: Ctx,
  args: { criteria: Criteria; clock: Clock; visibility: Visibility; exportColumns: string[]; listColumns?: string[] }
): Promise<{
  team: Teammate[]
  stored: { filterCriteria: Record<string, unknown>; content: string; rowCount: number; summary: string }
}> {
  const hasFields = args.criteria.conditions.some((c) => c.kind === "field")
  const [team, tags, fields, run] = await Promise.all([
    // A write: the summary names the owner and is stored, so a name that can't be loaded fails the save.
    loadTeam(ctx.admin, ctx.orgId, { onUnknownName: "throw" }),
    loadTags(ctx.admin, ctx.orgId),
    // The summary names a field condition's field; read only when there is one.
    hasFields ? loadFieldDefs(ctx.admin, ctx.orgId) : Promise.resolve<FieldDef[]>([]),
    runWithTable(ctx.admin, ctx.orgId, {
      criteria: args.criteria,
      clock: args.clock,
      columns: args.exportColumns,
      touchpointMeter: ctx.features.touchpoint_meter,
    }),
  ])
  const lookups = lookupsFor(ctx.userId, team, tags, args.clock, fields)
  const summary = answerSentence(run.answer, lookups, (p) => resolvePeriod(p, args.clock)).sentence
  const rowCount = run.answer.rows.length
  const filterCriteria = buildFilterCriteria({
    criteria: args.criteria,
    compiled: compile(args.criteria, args.clock),
    rowCount,
    summary,
    visibility: args.visibility,
    exportColumns: args.exportColumns,
    listColumns: args.listColumns,
  })
  return { team, stored: { filterCriteria, content: contentCsv(run.table), rowCount, summary } }
}

/**
 * A list's columns as the browser sent them: undefined when it sent none,
 * "invalid" unless they pass the catalogue's strict check. Meter is accepted
 * whether or not the organisation has meters on: it is a catalogue column,
 * the reader leaves it out without loss while meters are off, and refusing
 * it would make no data safer.
 */
async function chosenListColumns(ctx: Ctx, raw: unknown): Promise<string[] | undefined | "invalid"> {
  if (raw === undefined) return undefined
  // The organisation's fields are read only when a field column is sent; the check against
  // them is what keeps another organisation's field id out of a saved list.
  const wantsFields = Array.isArray(raw) && raw.some((c) => typeof c === "string" && c.startsWith("field:"))
  const fields = wantsFields ? await loadFieldDefs(ctx.admin, ctx.orgId) : []
  return checkColumns(raw, fields) ?? "invalid"
}

export async function saveReportV2(input: {
  criteria: unknown
  title: string
  timeZone: string
  listColumns?: unknown
}): Promise<Result<ReportListItem, "invalid">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const title = titleSchema.safeParse(input?.title)
    if (!title.success) return { ok: false, reason: "invalid" }
    const listColumns = await chosenListColumns(ctx, input?.listColumns)
    if (listColumns === "invalid") return { ok: false, reason: "invalid" }
    const criteria = await checkedCriteria(ctx, input?.criteria, { allowEveryone: listColumns !== undefined })
    if (!criteria) return { ok: false, reason: "invalid" }
    const clock = await clockFor(ctx, input?.timeZone)

    const built = await buildStored(ctx, {
      criteria,
      clock,
      visibility: "private",
      exportColumns: [...DEFAULT_EXPORT_COLUMNS],
      listColumns,
    })
    const stored = await insertReport(ctx.admin, ctx.orgId, {
      userId: ctx.userId,
      title: title.data,
      ...built.stored,
    })
    return { ok: true, data: toListItem(stored, { viewerId: ctx.userId, team: built.team, sharedWith: [] }) }
  } catch (e) {
    console.error(`${LOG} save failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

export async function updateReportCriteriaV2(input: {
  reportId: string
  criteria: unknown
  exportColumns?: string[]
  timeZone: string
  listColumns?: unknown
}): Promise<Result<ReportListItem, "invalid" | "not_found" | "forbidden">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const reportId = reportIdSchema.safeParse(input?.reportId)
    if (!reportId.success) return { ok: false, reason: "not_found" }
    const chosenList = await chosenListColumns(ctx, input?.listColumns)
    if (chosenList === "invalid") return { ok: false, reason: "invalid" }

    let chosenColumns: string[] | null = null
    if (input?.exportColumns !== undefined) {
      const cols = columnsSchema.safeParse(input.exportColumns)
      if (!cols.success) return { ok: false, reason: "invalid" }
      chosenColumns = cols.data
    }

    const found = await visibleReport(ctx, reportId.data)
    if (!found) return { ok: false, reason: "not_found" }
    if (!canManage(found.stored, ctx.userId)) return { ok: false, reason: "forbidden" }
    if (classifyStored(found.stored).kind !== "live") return { ok: false, reason: "invalid" }

    // `filter_criteria` is written whole, so a save that chooses no list columns (Reports'
    // "Save changes", an export column choice) writes the stored ones back as they are.
    const listColumns = listColumnsToWrite(chosenList, found.stored.listColumns)
    const criteria = await checkedCriteria(ctx, input?.criteria, { allowEveryone: listColumns !== undefined })
    if (!criteria) return { ok: false, reason: "invalid" }
    const clock = await clockFor(ctx, input?.timeZone)

    const built = await buildStored(ctx, {
      criteria,
      clock,
      visibility: found.stored.visibility,
      exportColumns: chosenColumns ?? effectiveColumns(found.stored.selectedColumns),
      listColumns,
    })
    const updated = await updateReport(ctx.admin, ctx.orgId, found.stored.id, found.stored.createdBy, built.stored)
    if (!updated) return { ok: false, reason: "not_found" }

    return {
      ok: true,
      data: toListItem(updated, { viewerId: ctx.userId, team: built.team, sharedWith: found.sharedWith }),
    }
  } catch (e) {
    console.error(`${LOG} update failed`, errorMessage(e))
    return { ok: false, reason: "error" }
  }
}

// Compile-time check that this file matches the contract in lib/reports-v2/types.ts.
void ({
  getReportsV2,
  runReportV2,
  openReportV2,
  askReportV2,
  exportReportV2,
  saveReportV2,
  updateReportCriteriaV2,
} satisfies ReportsV2Actions)
