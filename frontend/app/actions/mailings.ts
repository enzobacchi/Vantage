"use server"

import { randomUUID } from "node:crypto"

import { z } from "zod"

import { listOrgAssignees } from "@/lib/org-assignees"
import { logAuditEvent } from "@/lib/audit"
import { getSessionContext } from "@/lib/auth"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { audienceLabel, resolveAudience, toAudiencePreview } from "@/lib/mailings/audience"
import { newBlock, parseAudience, parseContent, sendProblems, type BlockIssue } from "@/lib/mailings/blocks"
import {
  BATCH_SIZE,
  capSentence,
  mailingLimitsFor,
  MAX_POSTAL_ADDRESS,
  MAX_SENDER_NAME,
  monthlyRoom,
  monthSentence,
  monthStartUtc,
  queueOutcome,
  type MailingLimits,
} from "@/lib/mailings/caps"
import { isEmail, safeHttpUrl, unsubscribeHeaders, unsubscribeLinks } from "@/lib/mailings/links"
import { renderEmail } from "@/lib/mailings/render"
import { buildIdentity, formatFrom } from "@/lib/mailings/sender"
import {
  afterBatchFailure,
  afterSingleFailure,
  batchKey,
  batchMode,
  isFirstAttempt,
  isKeyReuse,
  outcomeFor,
  singleKey,
  sortForBatch,
} from "@/lib/mailings/send-plan"
import {
  batchTotal,
  claimBatch,
  createDraft,
  deleteDraft,
  firstWord,
  imageBase,
  isOrgMember,
  listMailings,
  listRecipients,
  listRunnableReports,
  listTags,
  loadCandidates,
  loadCounts,
  loadCountsFor,
  loadMailing,
  loadOptOuts,
  loadOrg,
  loadSenderSettings,
  loadVisibleReport,
  MailingsNotSetUp,
  markBatch,
  markSingles,
  loadPlanId,
  orgVolume,
  queueMailing,
  requeueFailed,
  saveSenderSettings,
  settleMailing,
  stopMailing,
  tagName,
  takeTouchpointRows,
  updateDraft,
  viewerProfile,
  type BatchResultRow,
  type ClaimedRow,
  type MailingRow,
} from "@/lib/mailings/service"
import { getTransport, isConfigured, mailDomain, type OutgoingEmail } from "@/lib/mailings/transport"
import type {
  Audience,
  AudiencePreview,
  Block,
  BatchProgress,
  Candidate,
  FromStyle,
  Look,
  MailingContent,
  MailingDetail,
  MailingEditorData,
  MailingsHomeData,
  MailingSummary,
  PickOption,
  RecipientCounts,
  RecipientRow,
  SenderIdentity,
  SenderSettings,
} from "@/lib/mailings/types"
import { EMPTY_AUDIENCE, FROM_STYLES, LOOKS, ZERO_COUNTS } from "@/lib/mailings/types"
import { loadTouchpointKinds, logTouchpoint } from "@/lib/meter/log-touchpoint"
import { renderStatement } from "@/lib/statements/render"
import { parseStatement, type StatementMark } from "@/lib/statements/rules"
import { loadFirstFrozen, loadMark, loadMarks } from "@/lib/statements/service"
import { sendTitle, timelineSubject } from "@/lib/statements/words"
import type { ResolvedFeatures } from "@/lib/org-features"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Mailings ("Email a group"). The organisation, user and role
 * always come from the session, never from the browser. The browser chooses
 * only: which email to act on (a UUID, then looked up by id AND the session's
 * organisation before anything else), the draft's content (validated by
 * `parseContent`; picture addresses must sit in this organisation's own
 * folder), the audience (validated by `parseAudience`; a tag, teammate or
 * saved report is confirmed to belong to the organisation, and a report to be
 * visible to the viewer, before it is read), its time zone (validated, else
 * UTC), the sending details' three fields (validated, trimmed, capped) and
 * the number of people it confirmed before sending.
 *
 * Who an email goes to is always worked out again on the server when sending
 * starts; the browser's list is never used, and a different number refuses
 * the send so the person can confirm again. Each email is then built only
 * from what was frozen at that moment. Sending is one batch per call, through
 * the retry-key rules in lib/mailings/send-plan.ts, so nobody is emailed
 * twice.
 *
 * A year-end statement send (app/actions/statements.ts starts one) is an
 * email here with a mark beside it (`mailing_statements`). It is sent by the
 * same batch step, built from each recipient's frozen statement instead of
 * blocks, with no Unsubscribe link or headers. It is left out of the Group
 * emails lists, cannot be used again as a draft, and its failed rows are not
 * re-queued here (those people are "Ready" again on the statements tab).
 *
 * Any member of a v2 organisation may read, write and delete drafts, preview
 * a group and send a test to themselves. Only an owner or admin may save the
 * sending details, start, continue, stop or retry a send. Every action refuses
 * unless `experience_v2` is on for the organisation, returns a plain result
 * and never throws to the browser. No AI model is called. Every database
 * read and write is in lib/mailings/service.ts, filtered by the organisation.
 */

const LOG = "[mailings-v2]"

type Admin = ReturnType<typeof createAdminClient>

type Refused = "unauthorized" | "disabled" | "error"
type Fail<R extends string = never> = { ok: false; reason: Refused | R; message?: string }

const HOUR_MS = 60 * 60 * 1000

/** The session's organisation, user, role and features, only when `experience_v2` is on. */
async function v2Context(): Promise<
  | { ok: true; orgId: string; userId: string; role: string; admin: Admin; features: ResolvedFeatures }
  | { ok: false; reason: "unauthorized" | "disabled" }
> {
  const org = await getSessionContext({ createOrg: false })
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = org.features
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, role: org.role, admin, features }
}

const canSend = (role: string): boolean => role === "owner" || role === "admin"

const idSchema = z.string().uuid()
const timeZoneSchema = z.string().max(100).optional()

function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

/** The app's public address (for unsubscribe links), or null when it is not a valid http(s) URL. */
function appUrl(): string | null {
  const url = safeHttpUrl((process.env.NEXT_PUBLIC_APP_URL ?? "").trim())
  return url ? url.replace(/\/+$/, "") : null
}

/** This server can send: a transport, a mail domain and an app address. */
const serverConfigured = (): boolean => isConfigured() && appUrl() !== null && mailDomain() !== null

function notSetUp(e: unknown): boolean {
  return e instanceof MailingsNotSetUp
}

const isLook = (v: string): v is Look => (LOOKS as readonly string[]).includes(v)
const isFromStyle = (v: string): v is FromStyle => (FROM_STYLES as readonly string[]).includes(v)

function emptyContent(): MailingContent {
  return {
    subject: "",
    look: "branded",
    fromStyle: "person",
    blocks: [newBlock("greeting", randomUUID()), newBlock("text", randomUUID())],
    audience: { ...EMPTY_AUDIENCE, excludedDonorIds: [], extraEmails: [] },
  }
}

function storedContentRaw(m: MailingRow): Record<string, unknown> {
  return { subject: m.subject, look: m.look, fromStyle: m.fromStyle, blocks: m.blocks, audience: m.audience }
}

/**
 * The stored content, read back through the draft rules. It was validated
 * when it was written; if it no longer passes (say the storage address moved),
 * the stored values are returned as they are so nothing typed is lost.
 */
function storedContent(m: MailingRow, orgId: string): MailingContent {
  const parsed = parseContent(storedContentRaw(m), { imageBase: imageBase(orgId) }, { mode: "draft" })
  if (parsed.ok) return parsed.content
  console.error(`${LOG} stored content of ${m.id} no longer passes the draft rules`, parsed.issues)
  const audience = m.audience as Partial<Audience> | null
  return {
    subject: m.subject,
    look: isLook(m.look) ? m.look : "branded",
    fromStyle: isFromStyle(m.fromStyle) ? m.fromStyle : "person",
    blocks: Array.isArray(m.blocks) ? (m.blocks as Block[]) : [],
    audience: {
      group: audience?.group ?? null,
      excludedDonorIds: Array.isArray(audience?.excludedDonorIds) ? audience.excludedDonorIds : [],
      extraEmails: Array.isArray(audience?.extraEmails) ? audience.extraEmails : [],
    },
  }
}

/** First names of the people who sent these emails (user id → name); unknown ids are left out. */
async function senderFirstNames(admin: Admin, userIds: readonly (string | null)[]): Promise<Record<string, string>> {
  const ids = [...new Set(userIds.filter((id): id is string => typeof id === "string"))]
  const out: Record<string, string> = {}
  await Promise.all(
    ids.map(async (id) => {
      try {
        const first = firstWord((await viewerProfile(admin, id)).name)
        if (first) out[id] = first
      } catch (e) {
        console.error(`${LOG} could not read a sender's name`, e)
      }
    }),
  )
  return out
}

function toSummary(m: MailingRow, counts: RecipientCounts | undefined, names: Record<string, string>): MailingSummary {
  return {
    id: m.id,
    subject: m.subject,
    status: m.status,
    audienceLabel: m.audienceLabel,
    counts: m.status === "draft" ? { ...ZERO_COUNTS } : (counts ?? { ...ZERO_COUNTS }),
    updatedAt: m.updatedAt,
    queuedAt: m.queuedAt,
    finishedAt: m.finishedAt,
    sentByName: m.status === "draft" || !m.sentBy ? null : (names[m.sentBy] ?? null),
  }
}

/**
 * The label for a group, with names looked up in this organisation only. It is
 * stored and shown to the whole team, so a teammate is always named ("People
 * Dana looks after"), never "you".
 */
async function labelFor(admin: Admin, orgId: string, viewerId: string, audience: Audience): Promise<string> {
  const names: { tag?: string; owner?: string; report?: string } = {}
  const g = audience.group
  try {
    if (g?.kind === "tag") {
      names.tag = (await tagName(admin, orgId, g.tagId)) ?? undefined
    } else if (g?.kind === "owner") {
      if (await isOrgMember(admin, orgId, g.userId)) names.owner = firstWord((await viewerProfile(admin, g.userId)).name) ?? undefined
    } else if (g?.kind === "report") {
      names.report = (await loadVisibleReport(admin, orgId, viewerId, g.reportId))?.name
    }
  } catch (e) {
    console.error(`${LOG} could not name the group`, e)
  }
  return audienceLabel(g, names, audience.extraEmails.length).slice(0, 300)
}

type AudienceOutcome =
  | { ok: true; candidates: Candidate[]; resolved: ReturnType<typeof resolveAudience> }
  | { ok: false; reason: "not_found" | "report_too_large" }

/** This organisation's group-email limits: small on the free trial, full on any chosen plan. */
async function limitsFor(admin: Admin, orgId: string): Promise<MailingLimits> {
  return mailingLimitsFor(await loadPlanId(admin, orgId))
}

/** Who an audience reaches right now, worked out on the server. */
async function computeAudience(
  admin: Admin,
  ctx: { orgId: string; userId: string; features: ResolvedFeatures },
  audience: Audience,
  rawTimeZone: unknown,
  limits: MailingLimits,
): Promise<AudienceOutcome> {
  const { timeZone, today } = todayIn(rawTimeZone)
  let candidates: Candidate[] = []
  if (audience.group) {
    const result = await loadCandidates(admin, ctx.orgId, audience.group, {
      today,
      timeZone,
      viewerId: ctx.userId,
      meterOn: ctx.features.touchpoint_meter,
    })
    if (result === "not_found" || result === "report_too_large") return { ok: false, reason: result }
    candidates = result
  }
  const optedOut = await loadOptOuts(admin, ctx.orgId)
  const resolved = resolveAudience({
    candidates,
    extraEmails: audience.extraEmails,
    excludedDonorIds: audience.excludedDonorIds,
    optedOut,
    cap: limits.perEmail,
  })
  return { ok: true, candidates, resolved }
}

async function progressOf(admin: Admin, orgId: string, id: string): Promise<BatchProgress | null> {
  const mailing = await loadMailing(admin, orgId, id)
  if (!mailing) return null
  const counts = await loadCountsFor(admin, orgId, id)
  const done = mailing.status !== "sending" || (counts.queued === 0 && counts.sending === 0)
  return { counts, done, status: mailing.status }
}

/** How an email is named in the audit log: a group email by its subject, a statement send by its year. */
function auditName(mailing: MailingRow, mark: StatementMark | null): string {
  return mark ? `Year-end statements for ${mark.year}` : `Group email “${mailing.subject || "No subject"}”`
}

async function auditSent(orgId: string, mailing: MailingRow, sentCount: number, mark: StatementMark | null): Promise<void> {
  await logAuditEvent({
    orgId,
    userId: mailing.sentBy ?? mailing.createdBy ?? "",
    action: "mailing.sent",
    entityType: "mailing",
    entityId: mailing.id,
    summary: `${auditName(mailing, mark)} sent to ${sentCount === 1 ? "1 person" : `${sentCount.toLocaleString("en-US")} people`}`,
    details: mark ? { mailingId: mailing.id, statementYear: mark.year } : { mailingId: mailing.id },
  })
}

/** Settles an email and writes the "sent" audit line if this call finished it. */
async function settleAndAudit(admin: Admin, orgId: string, id: string): Promise<void> {
  const settled = await settleMailing(admin, orgId, id)
  if (!settled.flipped) return
  const [mailing, counts, mark] = await Promise.all([
    loadMailing(admin, orgId, id),
    loadCountsFor(admin, orgId, id),
    loadMark(admin, orgId, id).catch(() => null),
  ])
  if (mailing) await auditSent(orgId, mailing, counts.sent, mark)
}

// ── The list ────────────────────────────────────────────────────────────────

export async function getMailingsV2(): Promise<{ ok: true; data: MailingsHomeData } | Fail> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    const org = await loadOrg(admin, orgId)
    const base: MailingsHomeData = {
      configured: false,
      canSend: canSend(ctx.role),
      orgName: org.name,
      sender: null,
      drafts: [],
      active: [],
      sent: [],
    }

    let sender: SenderSettings | null
    let rows: MailingRow[]
    try {
      ;[sender, rows] = await Promise.all([loadSenderSettings(admin, orgId), listMailings(admin, orgId)])
    } catch (e) {
      if (notSetUp(e)) return { ok: true, data: base }
      throw e
    }
    // Year-end statement sends have their own tab.
    const marks = await loadMarks(admin, orgId)
    rows = rows.filter((m) => !marks.has(m.id))

    const counts = await loadCounts(
      admin,
      orgId,
      rows.filter((m) => m.status !== "draft").map((m) => m.id),
    )
    const names = await senderFirstNames(
      admin,
      rows.filter((m) => m.status !== "draft").map((m) => m.sentBy),
    )
    const summaries = rows.map((m) => toSummary(m, counts[m.id], names))
    const finishedKey = (s: MailingSummary) => s.finishedAt ?? s.updatedAt

    return {
      ok: true,
      data: {
        ...base,
        configured: serverConfigured(),
        sender,
        drafts: summaries.filter((s) => s.status === "draft"),
        active: summaries.filter((s) => s.status === "sending"),
        sent: summaries
          .filter((s) => s.status === "sent" || s.status === "stopped")
          .sort((a, b) => (finishedKey(a) < finishedKey(b) ? 1 : finishedKey(a) > finishedKey(b) ? -1 : 0)),
      },
    }
  } catch (e) {
    console.error(`${LOG} list failed`, e)
    return { ok: false, reason: "error" }
  }
}

/**
 * For a year-end statement send: its year and one statement exactly as it was
 * frozen (the first recipient by name), for the email's own page. Null for a
 * group email. The preview is left out if it cannot be read; the page still opens.
 */
async function statementViewOf(admin: Admin, orgId: string, mailing: MailingRow): Promise<MailingEditorData["statement"]> {
  const mark = await loadMark(admin, orgId, mailing.id)
  if (!mark) return null
  const view: NonNullable<MailingEditorData["statement"]> = { year: mark.year, title: sendTitle(mark.year), previewName: null, previewHtml: null }
  try {
    const first = await loadFirstFrozen(admin, orgId, mailing.id)
    const frozen = first ? parseStatement(first.statement) : null
    if (first && frozen && mailing.orgSnapshot) {
      view.previewName = first.name
      view.previewHtml = renderStatement({
        subject: mailing.subject,
        year: mark.year,
        org: mailing.orgSnapshot,
        statement: frozen,
        note: mark.note,
        taxId: mark.taxId,
        taxWording: mark.taxWording,
      }).html
    }
  } catch (e) {
    console.error(`${LOG} could not build the statement preview of ${mailing.id}`, e)
  }
  return view
}

// ── Drafts ──────────────────────────────────────────────────────────────────

export async function createMailingV2(input?: {
  fromId?: string
}): Promise<{ ok: true; id: string } | Fail<"not_found" | "not_set_up">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx

    let content = emptyContent()
    if (input?.fromId !== undefined) {
      const fromId = idSchema.safeParse(input.fromId)
      if (!fromId.success) return { ok: false, reason: "not_found" }
      const source = await loadMailing(admin, orgId, fromId.data)
      if (!source) return { ok: false, reason: "not_found" }
      // A statement send is built from gifts, not written: there is nothing to use again.
      if (await loadMark(admin, orgId, source.id)) return { ok: false, reason: "not_found" }
      content = storedContent(source, orgId)
    }

    const id = await createDraft(admin, orgId, ctx.userId, content)
    if (content.audience.group || content.audience.extraEmails.length > 0) {
      await updateDraft(admin, orgId, id, content, await labelFor(admin, orgId, ctx.userId, content.audience))
    }
    return { ok: true, id }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} create failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function getMailingV2(input: {
  id: string
}): Promise<{ ok: true; data: MailingEditorData } | Fail<"not_found" | "not_set_up">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }

    const mailing = await loadMailing(admin, orgId, id.data)
    if (!mailing) return { ok: false, reason: "not_found" }
    // A batch that was in flight when Stop was pressed may have left rows to tidy.
    if (mailing.status === "stopped") await settleMailing(admin, orgId, mailing.id)

    const [org, sender, viewer, counts, sentThisMonth, limits] = await Promise.all([
      loadOrg(admin, orgId),
      loadSenderSettings(admin, orgId),
      viewerProfile(admin, userId),
      mailing.status === "draft" ? Promise.resolve({ ...ZERO_COUNTS }) : loadCountsFor(admin, orgId, mailing.id),
      orgVolume(admin, orgId, monthStartUtc(new Date())),
      limitsFor(admin, orgId),
    ])

    const [tagsR, ownersR, reportsR, namesR] = await Promise.allSettled([
      listTags(admin, orgId),
      listOrgAssignees(orgId),
      listRunnableReports(admin, orgId, userId),
      senderFirstNames(admin, [mailing.sentBy]),
    ])
    const pick = <T,>(name: string, r: PromiseSettledResult<T>, fallback: T): T => {
      if (r.status === "fulfilled") return r.value
      console.error(`${LOG} ${name} failed`, r.reason)
      return fallback
    }
    const owners: PickOption[] = pick("owners", ownersR, [])
      .map((m) => ({ id: m.user_id, name: m.name }))
      .sort((a, b) => (a.id === userId ? -1 : b.id === userId ? 1 : a.name.localeCompare(b.name, "en")))
    const names = pick("sender name", namesR, {} as Record<string, string>)

    const domain = mailDomain()
    const identities: Record<FromStyle, SenderIdentity> | null =
      sender && domain
        ? {
            person: buildIdentity({ style: "person", userName: viewer.name, userEmail: viewer.email, settings: sender, platformDomain: domain }),
            org: buildIdentity({ style: "org", userName: viewer.name, userEmail: viewer.email, settings: sender, platformDomain: domain }),
          }
        : null

    const content = storedContent(mailing, orgId)
    const statement = await statementViewOf(admin, orgId, mailing)
    const sentAs: SenderIdentity | null =
      mailing.status !== "draft" && mailing.fromName !== null && mailing.fromEmail !== null && mailing.replyTo !== null
        ? { fromName: mailing.fromName, fromEmail: mailing.fromEmail, replyTo: mailing.replyTo }
        : null

    const detail: MailingDetail = {
      ...content,
      id: mailing.id,
      status: mailing.status,
      audienceLabel: mailing.audienceLabel,
      counts,
      leftOut: mailing.status === "draft" ? null : mailing.leftOut,
      sentAs,
      sentOrg: mailing.status === "draft" ? null : mailing.orgSnapshot,
      updatedAt: mailing.updatedAt,
      queuedAt: mailing.queuedAt,
      finishedAt: mailing.finishedAt,
      sentByName: mailing.sentBy ? (names[mailing.sentBy] ?? null) : null,
    }

    return {
      ok: true,
      data: {
        mailing: detail,
        statement,
        configured: serverConfigured(),
        canSend: canSend(ctx.role),
        viewer: { userId, name: viewer.name, email: viewer.email },
        org,
        sender,
        identities,
        options: {
          tags: pick("tags", tagsR, []),
          owners,
          reports: pick("reports", reportsR, []),
        },
        imageBase: imageBase(orgId),
        sentThisMonth,
        limits,
      },
    }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} load failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function saveMailingDraftV2(input: {
  id: string
  content: unknown
}): Promise<{ ok: true; updatedAt: string } | (Fail<"not_found" | "not_draft" | "invalid"> & { issues?: BlockIssue[] })> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }

    const limit = await checkRateLimit(`mailings-v2:save:${userId}`, 600, HOUR_MS)
    if (limit.limited) return { ok: false, reason: "error", message: "Too many saves. Try again in a few minutes." }

    const parsed = parseContent(input?.content, { imageBase: imageBase(orgId) }, { mode: "draft" })
    if (!parsed.ok) return { ok: false, reason: "invalid", issues: parsed.issues }

    const label = await labelFor(admin, orgId, userId, parsed.content.audience)
    const updatedAt = await updateDraft(admin, orgId, id.data, parsed.content, label)
    if (updatedAt) return { ok: true, updatedAt }

    const existing = await loadMailing(admin, orgId, id.data)
    return { ok: false, reason: existing ? "not_draft" : "not_found" }
  } catch (e) {
    console.error(`${LOG} save failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function deleteMailingDraftV2(input: { id: string }): Promise<{ ok: true } | Fail<"not_found" | "not_draft">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }
    if (await deleteDraft(ctx.admin, ctx.orgId, id.data)) return { ok: true }
    const existing = await loadMailing(ctx.admin, ctx.orgId, id.data)
    return { ok: false, reason: existing ? "not_draft" : "not_found" }
  } catch (e) {
    console.error(`${LOG} delete failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Who it goes to ──────────────────────────────────────────────────────────

export async function getAudienceV2(input: {
  audience: unknown
  timeZone?: string
}): Promise<{ ok: true; data: AudiencePreview } | Fail<"invalid" | "not_found" | "report_too_large">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const parsed = parseAudience(input?.audience)
    if (!parsed.ok) return { ok: false, reason: "invalid" }
    const audience = parsed.audience

    // Each call reads the whole group; the screen asks once per change, 400ms after the last one.
    const limit = await checkRateLimit(`mailings-v2:audience:${ctx.userId}`, 300, 10 * 60 * 1000)
    if (limit.limited) return { ok: false, reason: "error", message: "Too many changes in a short time. Try again in a few minutes." }

    const limits = await limitsFor(ctx.admin, ctx.orgId)
    const result = await computeAudience(ctx.admin, ctx, audience, input?.timeZone, limits)
    if (!result.ok) return { ok: false, reason: result.reason }
    return { ok: true, data: toAudiencePreview(result.resolved, result.candidates, audience.excludedDonorIds) }
  } catch (e) {
    console.error(`${LOG} audience failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Sending details ─────────────────────────────────────────────────────────

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/g

export async function saveSenderSettingsV2(input: {
  senderName: string
  postalAddress: string
  givingUrl: string
}): Promise<
  | { ok: true; sender: SenderSettings }
  | (Fail<"forbidden" | "invalid" | "not_set_up"> & { field?: "senderName" | "postalAddress" | "givingUrl" })
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    if (!canSend(ctx.role)) return { ok: false, reason: "forbidden" }

    const rawName = typeof input?.senderName === "string" ? input.senderName : ""
    const rawAddress = typeof input?.postalAddress === "string" ? input.postalAddress : ""
    const rawUrl = typeof input?.givingUrl === "string" ? input.givingUrl : ""

    // One line, no control characters: it goes into the From header.
    const senderName = rawName.replace(/[\r\n\t]+/g, " ").replace(CONTROL, "").replace(/\s+/g, " ").trim()
    if (senderName.length < 1 || senderName.length > MAX_SENDER_NAME) {
      return { ok: false, reason: "invalid", field: "senderName" }
    }
    // Lines are kept (an address is several lines); other control characters are not.
    const postalAddress = rawAddress
      .replace(/\r\n?/g, "\n")
      .replace(CONTROL, "")
      .split("\n")
      .map((l) => l.replace(/[\t ]+/g, " ").trim())
      .filter((l) => l !== "")
      .join("\n")
    if (postalAddress.length < 1 || postalAddress.length > MAX_POSTAL_ADDRESS) {
      return { ok: false, reason: "invalid", field: "postalAddress" }
    }
    const trimmedUrl = rawUrl.trim()
    let givingUrl: string | null = null
    if (trimmedUrl !== "") {
      givingUrl = safeHttpUrl(trimmedUrl)
      if (!givingUrl) return { ok: false, reason: "invalid", field: "givingUrl" }
    }

    const sender = await saveSenderSettings(ctx.admin, ctx.orgId, ctx.userId, { senderName, postalAddress, givingUrl })
    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "mailing.sender_settings_saved",
      entityType: "organization",
      entityId: ctx.orgId,
      summary: `Group email sending details saved (name “${sender.senderName}”)`,
      details: { senderName: sender.senderName, postalAddress: sender.postalAddress, givingUrl: sender.givingUrl, slug: sender.slug },
    })
    return { ok: true, sender }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} sending details failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── A test to myself ────────────────────────────────────────────────────────

export async function sendMailingTestV2(input: {
  id: string
}): Promise<
  | { ok: true; to: string }
  | (Fail<"not_found" | "invalid" | "no_sender" | "not_set_up" | "rate_limited" | "send_failed"> & { issues?: BlockIssue[] })
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }

    const mailing = await loadMailing(admin, orgId, id.data)
    if (!mailing) return { ok: false, reason: "not_found" }

    const parsed = parseContent(storedContentRaw(mailing), { imageBase: imageBase(orgId) }, { mode: "send" })
    if (!parsed.ok) return { ok: false, reason: "invalid", issues: parsed.issues }
    const content = parsed.content

    const sender = await loadSenderSettings(admin, orgId)
    if (!sender) return { ok: false, reason: "no_sender" }
    const transport = getTransport()
    const app = appUrl()
    const domain = mailDomain()
    if (!transport || !app || !domain) return { ok: false, reason: "not_set_up" }

    const viewer = await viewerProfile(admin, userId)
    if (!isEmail(viewer.email)) return { ok: false, reason: "invalid", message: "Your login has no email address." }

    const limit = await checkRateLimit(`mailings-v2:test:${userId}`, 10, HOUR_MS)
    if (limit.limited) return { ok: false, reason: "rate_limited" }

    const identity = buildIdentity({
      style: content.fromStyle,
      userName: viewer.name,
      userEmail: viewer.email,
      settings: sender,
      platformDomain: domain,
    })
    const from = formatFrom(identity)
    if (!from || !isEmail(identity.replyTo)) return { ok: false, reason: "not_set_up" }

    const org = await loadOrg(admin, orgId)
    const rendered = renderEmail({
      subject: content.subject,
      look: content.look,
      blocks: content.blocks,
      org: { name: sender.senderName, logoUrl: org.logoUrl, postalAddress: sender.postalAddress },
      firstName: firstWord(viewer.name),
      unsubscribeUrl: `${app}/unsubscribe/test`,
    })
    const email: OutgoingEmail = {
      from,
      to: viewer.email,
      replyTo: identity.replyTo,
      subject: `[Test] ${content.subject}`,
      html: rendered.html,
      text: rendered.text,
      headers: {},
    }
    const result = await transport.sendOne(email, `mailing-test/${randomUUID()}`)
    if (!result.ok) {
      console.error(`${LOG} test send failed (${result.kind})`, result.message)
      // The mail service's own wording stays in the server log: it can name the plan or the domain.
      return { ok: false, reason: "send_failed" }
    }
    return { ok: true, to: viewer.email }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} test failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Start sending ───────────────────────────────────────────────────────────

const expectedCountSchema = z.number().int().min(0).max(1_000_000)

export async function queueMailingV2(input: {
  id: string
  expectedCount: number
  timeZone?: string
}): Promise<
  | { ok: true; total: number }
  | (Fail<
      | "forbidden"
      | "not_found"
      | "not_draft"
      | "invalid"
      | "no_sender"
      | "not_set_up"
      | "count_changed"
      | "over_cap"
      | "over_month"
      | "empty"
      | "report_too_large"
    > & { count?: number; issues?: BlockIssue[] })
> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx
    if (!canSend(ctx.role)) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }
    const expected = expectedCountSchema.safeParse(input?.expectedCount)
    if (!expected.success) return { ok: false, reason: "invalid" }

    const mailing = await loadMailing(admin, orgId, id.data)
    if (!mailing) return { ok: false, reason: "not_found" }
    if (mailing.status !== "draft") return { ok: false, reason: "not_draft" }

    const parsed = parseContent(storedContentRaw(mailing), { imageBase: imageBase(orgId) }, { mode: "send" })
    if (!parsed.ok) return { ok: false, reason: "invalid", issues: parsed.issues }
    const content = parsed.content

    const sender = await loadSenderSettings(admin, orgId)
    if (!sender) return { ok: false, reason: "no_sender" }
    const domain = mailDomain()
    if (!getTransport() || !appUrl() || !domain) return { ok: false, reason: "not_set_up" }

    // Who it goes to, worked out again now. The browser's list is never used.
    // The plan is read again here: the browser's idea of the limits is never used.
    const limits = await limitsFor(admin, orgId)
    const audience = await computeAudience(admin, ctx, content.audience, input?.timeZone, limits)
    if (!audience.ok) {
      if (audience.reason === "report_too_large") return { ok: false, reason: "report_too_large" }
      return {
        ok: false,
        reason: "invalid",
        issues: [{ blockId: null, field: "audience", message: "Choose who it goes to again." }],
      }
    }
    const { recipients, leftOut, overCap } = audience.resolved
    if (recipients.length === 0) return { ok: false, reason: "empty", count: 0 }
    if (overCap) {
      return { ok: false, reason: "over_cap", count: recipients.length, message: capSentence({ count: recipients.length, limits }) ?? undefined }
    }

    const problems = sendProblems(content, { count: recipients.length, hasSender: true, overCap })
    if (problems.length > 0) {
      return {
        ok: false,
        reason: "invalid",
        issues: problems.map((message) => ({ blockId: null, field: "content", message })),
      }
    }
    if (recipients.length !== expected.data) return { ok: false, reason: "count_changed", count: recipients.length }

    const used = await orgVolume(admin, orgId, monthStartUtc(new Date()))
    if (!monthlyRoom(used, recipients.length, limits).ok) {
      return { ok: false, reason: "over_month", count: recipients.length, message: monthSentence(used, recipients.length, limits) ?? undefined }
    }

    const viewer = await viewerProfile(admin, userId)
    const identity = buildIdentity({
      style: content.fromStyle,
      userName: viewer.name,
      userEmail: viewer.email,
      settings: sender,
      platformDomain: domain,
    })
    if (formatFrom(identity) === "" || !isEmail(identity.replyTo)) return { ok: false, reason: "not_set_up" }
    const org = await loadOrg(admin, orgId)
    const label = await labelFor(admin, orgId, userId, content.audience)

    const code = await queueMailing(admin, {
      mailingId: mailing.id,
      orgId,
      userId,
      frozen: {
        audience_label: label,
        left_out: leftOut,
        from_name: identity.fromName,
        from_email: identity.fromEmail,
        reply_to: identity.replyTo,
        org_snapshot: { name: sender.senderName, logoUrl: org.logoUrl, postalAddress: sender.postalAddress },
      },
      recipients,
      expectedUpdatedAt: mailing.updatedAt,
      limits,
    })
    const outcome = queueOutcome(code)
    if (outcome.kind === "not_draft") return { ok: false, reason: "not_draft" }
    if (outcome.kind === "changed") {
      // Saved again (another tab, another person) after the checks above read it.
      return {
        ok: false,
        reason: "invalid",
        message: "This draft was changed somewhere else a moment ago. Nothing was sent. Check it and press send again.",
      }
    }
    // Another send of this organisation went first and used the room (checked under the database's lock).
    if (outcome.kind === "over_month") {
      const usedNow = await orgVolume(admin, orgId, monthStartUtc(new Date()))
      const message = monthSentence(usedNow, recipients.length, limits) ?? "Another email just used this month's room, so this one cannot go yet."
      return { ok: false, reason: "over_month", count: recipients.length, message }
    }
    if (outcome.kind === "over_cap") {
      return { ok: false, reason: "over_cap", count: recipients.length, message: capSentence({ count: recipients.length, limits }) ?? undefined }
    }
    if (outcome.kind === "empty") return { ok: false, reason: "empty", count: 0 }
    if (outcome.kind !== "queued") throw new Error(`queue answered ${code}`)
    const total = outcome.total

    await logAuditEvent({
      orgId,
      userId,
      action: "mailing.queued",
      entityType: "mailing",
      entityId: mailing.id,
      summary: `Group email “${content.subject}” started to ${total === 1 ? "1 person" : `${total.toLocaleString("en-US")} people`}`,
      details: { mailingId: mailing.id, count: total, audienceLabel: label, leftOut },
    })
    return { ok: true, total }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} queue failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Send one batch ──────────────────────────────────────────────────────────

const UNCONFIRMED = "Could not confirm whether this was sent."
/** One-by-one sends in flight at a time: kept under the mail service's requests-per-second limit. */
const SINGLES_AT_ONCE = 3
/** After a "too fast" answer, one more try of the same email under the same key, this much later. */
const BUSY_PAUSE_MS = 1200
/**
 * No new one-by-one send starts this long after a call began. With the
 * transport's own time limit per call, one call always ends well inside the
 * 3 minutes after which its batch is handed to someone else.
 */
const SINGLES_BUDGET_MS = 40_000
const TOUCHPOINTS_AT_ONCE = 10

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Runs `fn` over `items`, at most `width` at a time. */
async function inParallel<T>(items: readonly T[], width: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const workers = Array.from({ length: Math.min(width, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await fn(item)
    }
  })
  await Promise.all(workers)
}

/**
 * Logs one 0-point touchpoint per donor of the rows this call marked: "Group
 * email: {subject}", or "Year-end statement for {year}" for a statement send.
 * Never fails the send.
 */
async function logSentTouchpoints(
  admin: Admin,
  orgId: string,
  mailing: MailingRow,
  sentRowIds: string[],
  mark: StatementMark | null,
): Promise<void> {
  if (sentRowIds.length === 0) return
  try {
    const rows = await takeTouchpointRows(admin, orgId, mailing.id, sentRowIds)
    const donorIds = [...new Set(rows.flatMap((r) => r.donor_ids))]
    if (donorIds.length === 0) return
    const kinds = await loadTouchpointKinds(admin, orgId)
    await inParallel(donorIds, TOUCHPOINTS_AT_ONCE, async (donorId) => {
      try {
        const r = await logTouchpoint(admin, {
          orgId,
          userId: mailing.sentBy,
          donorId,
          kind: mark ? "receipt" : "bulk_email",
          direction: "outbound",
          subject: mark ? timelineSubject(mark.year) : `Group email: ${mailing.subject}`.slice(0, 200),
          kinds,
        })
        if (!r.ok) console.error(`${LOG} touchpoint not logged for a donor (${r.reason})`, r.message)
      } catch (e) {
        console.error(`${LOG} touchpoint failed`, e)
      }
    })
  } catch (e) {
    console.error(`${LOG} touchpoints failed`, e)
  }
}

export async function sendMailingBatchV2(input: {
  id: string
}): Promise<{ ok: true; data: BatchProgress } | Fail<"forbidden" | "not_found" | "not_set_up" | "retry" | "config">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    if (!canSend(ctx.role)) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }

    // 1. The email, by id and organisation.
    const mailing = await loadMailing(admin, orgId, id.data)
    if (!mailing) return { ok: false, reason: "not_found" }
    if (mailing.status !== "sending") {
      await settleAndAudit(admin, orgId, mailing.id)
      const progress = await progressOf(admin, orgId, mailing.id)
      if (!progress) return { ok: false, reason: "not_found" }
      return { ok: true, data: { ...progress, done: true } }
    }

    // 2. This server can send.
    const transport = getTransport()
    const app = appUrl()
    if (!transport || !app) return { ok: false, reason: "not_set_up" }

    // Everything an email is built from was frozen when sending started.
    const snapshot = mailing.orgSnapshot
    const replyTo = mailing.replyTo ?? ""
    const from = formatFrom({ fromName: mailing.fromName ?? "", fromEmail: mailing.fromEmail ?? "", replyTo })
    if (!snapshot || !from || !isEmail(replyTo)) {
      console.error(`${LOG} ${mailing.id} is sending without its frozen sender`)
      return { ok: false, reason: "error" }
    }
    // A year-end statement send is built from each person's frozen statement, not from blocks.
    const mark = await loadMark(admin, orgId, mailing.id)
    let content: MailingContent | null = null
    if (!mark) {
      const parsed = parseContent(storedContentRaw(mailing), { imageBase: imageBase(orgId) }, { mode: "send" })
      if (!parsed.ok) {
        console.error(`${LOG} ${mailing.id} is sending with content that does not pass`, parsed.issues)
        return { ok: false, reason: "error" }
      }
      content = parsed.content
    }

    // 3. The next batch, handed to this call only. In the same step the
    //    database leaves out anyone who unsubscribed since the email was
    //    queued (for a statement: only an address that bounced or
    //    complained), so who is in a batch never changes between tries.
    const rows = await claimBatch(admin, mailing.id, orgId, BATCH_SIZE)
    if (rows.length === 0) {
      await settleAndAudit(admin, orgId, mailing.id)
      const progress = await progressOf(admin, orgId, mailing.id)
      if (!progress) return { ok: false, reason: "not_found" }
      return { ok: true, data: progress }
    }
    const started = Date.now()
    const claim = rows[0].claim_batch
    const attempts = rows[0].attempts
    if (rows.some((r) => r.claim_batch !== claim || r.attempts !== attempts)) {
      throw new Error("A claim returned rows of two batches.")
    }

    // A row with a frozen statement belongs to a statement send. If the mark
    // is somehow gone, nothing is sent: it must never go out as a group email.
    if (!mark && rows.some((r) => r.statement !== null)) {
      console.error(`${LOG} ${mailing.id} has frozen statements but no statement mark; nothing sent`)
      return { ok: false, reason: "error" }
    }

    const total = await batchTotal(admin, mailing.id, orgId, claim)
    const firstTry = isFirstAttempt(rows)
    const allSorted = sortForBatch(rows)

    // What each row will be sent, built once. A statement that cannot be read
    // exactly is never sent as a blank: its row is recorded as failed instead.
    // The same rows fail on every try (the frozen statement never changes), so
    // a retried batch still carries exactly the same emails.
    const emails = new Map<string, OutgoingEmail>()
    for (const row of allSorted) {
      if (mark) {
        const frozen = parseStatement(row.statement)
        if (!frozen) continue
        const rendered = renderStatement({
          subject: mailing.subject,
          year: mark.year,
          org: snapshot,
          statement: frozen,
          note: mark.note,
          taxId: mark.taxId,
          taxWording: mark.taxWording,
        })
        // No Unsubscribe link and no one-click headers: a statement is a tax record.
        emails.set(row.id, { from, to: row.email, replyTo, subject: mailing.subject, html: rendered.html, text: rendered.text, headers: {} })
      } else if (content) {
        const links = unsubscribeLinks(app, row.unsubscribe_token)
        const rendered = renderEmail({
          subject: content.subject,
          look: content.look,
          blocks: content.blocks,
          org: snapshot,
          firstName: row.first_name,
          unsubscribeUrl: links.page,
        })
        emails.set(row.id, {
          from,
          to: row.email,
          replyTo,
          subject: content.subject,
          html: rendered.html,
          text: rendered.text,
          headers: unsubscribeHeaders(links.oneClick),
        })
      }
    }
    const sorted = allSorted.filter((r) => emails.has(r.id))
    const unreadable = allSorted.filter((r) => !emails.has(r.id))
    const build = (row: ClaimedRow): OutgoingEmail => {
      const email = emails.get(row.id)
      if (!email) throw new Error("A row without an email reached the sender.")
      return email
    }

    // What this call learned. Each row carries the try it was handed out on:
    // if the batch has since gone to another caller, the database ignores
    // everything here except "sent".
    const results: BatchResultRow[] = []
    const record = (
      row: ClaimedRow,
      status: BatchResultRow["status"],
      extra?: { provider_message_id?: string; error?: string },
    ) => results.push({ id: row.id, status, attempts: row.attempts, ...extra })

    // "config" outranks "retry": the person is told the server needs fixing.
    const call: { outcome: "done" | "retry" | "config" } = { outcome: "done" }
    const couldNotFinish = (kind: Parameters<typeof outcomeFor>[0]) => {
      if (call.outcome !== "config") call.outcome = outcomeFor(kind)
    }

    for (const row of unreadable) record(row, "failed", { error: "This statement could not be built." })
    if (unreadable.length > 0) console.error(`${LOG} ${unreadable.length} statement(s) of ${mailing.id} could not be read; not sent`)

    let oneByOne = batchMode(rows, total) === "singles"
    // True only in the call that moves the batch to one by one: nothing was
    // ever sent under any row's own key before.
    let firstSingleTry = false

    // 4. The whole batch in one call, under the batch's key.
    if (!oneByOne && sorted.length > 0) {
      const r = await transport.sendBatch(sorted.map(build), batchKey(mailing.id, claim))
      if (r.ok) {
        sorted.forEach((row, i) => record(row, "sent", { provider_message_id: r.ids[i] }))
      } else {
        const next = afterBatchFailure(r.kind, r.keyReuse === true || isKeyReuse(r.message), firstTry)
        console.error(`${LOG} batch of ${mailing.id} failed (${r.kind} → ${next})`, r.message)
        if (next === "unconfirmed") {
          sorted.forEach((row) => record(row, "unconfirmed", { error: UNCONFIRMED }))
        } else if (next === "release") {
          sorted.forEach((row) => record(row, "queued"))
          couldNotFinish(r.kind)
        } else if (next === "leave") {
          // Every row stays handed out; a later call retries exactly this batch under the same key.
          couldNotFinish(r.kind)
        } else {
          oneByOne = true
          firstSingleTry = true
        }
      }
    }

    // 5. One by one, each under its own key. The batch is marked "one by one"
    //    in the database BEFORE the first of them goes, so no later try can
    //    return to the batch's key. If the mark does not cover every row, the
    //    batch has been handed to another caller: this one sends nothing.
    if (oneByOne && sorted.length > 0) {
      const marked =
        rows.every((r) => r.singles) || (await markSingles(admin, mailing.id, orgId, claim, attempts, rows.length))
      if (!marked) {
        console.error(`${LOG} batch of ${mailing.id} is held by another call; left to it`)
        couldNotFinish("retry")
      } else {
        await inParallel(sorted, SINGLES_AT_ONCE, async (row) => {
          // Out of time: the rest stay handed out and are picked up by a later call, same keys.
          if (Date.now() - started > SINGLES_BUDGET_MS) return
          const key = singleKey(mailing.id, claim, row.id)
          const email = build(row)
          let r = await transport.sendOne(email, key)
          if (!r.ok && r.kind === "busy") {
            await pause(BUSY_PAUSE_MS)
            r = await transport.sendOne(email, key)
          }
          if (r.ok) {
            record(row, "sent", { provider_message_id: r.id })
            return
          }
          const next = afterSingleFailure(r.kind, r.keyReuse === true || isKeyReuse(r.message), firstSingleTry)
          if (next === "failed") record(row, "failed", { error: r.message.slice(0, 500) })
          else if (next === "unconfirmed") record(row, "unconfirmed", { error: UNCONFIRMED })
          else {
            if (next === "release") record(row, "queued")
            // "leave": stays handed out; a later call retries it under the same key.
            couldNotFinish(r.kind)
          }
        })
      }
    }

    // Record everything this call knows, in one database step.
    await markBatch(admin, mailing.id, orgId, claim, results)

    // 6. Timeline entries for the people this call sent to.
    await logSentTouchpoints(
      admin,
      orgId,
      mailing,
      results.filter((r) => r.status === "sent").map((r) => r.id),
      mark,
    )

    // 7. Finish the email if nothing is left.
    await settleAndAudit(admin, orgId, mailing.id)

    if (call.outcome === "retry") return { ok: false, reason: "retry" }
    if (call.outcome === "config") return { ok: false, reason: "config" }
    const progress = await progressOf(admin, orgId, mailing.id)
    if (!progress) return { ok: false, reason: "not_found" }
    return { ok: true, data: progress }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} batch failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Stop and retry ──────────────────────────────────────────────────────────

export async function stopMailingV2(input: {
  id: string
}): Promise<{ ok: true; data: BatchProgress } | Fail<"forbidden" | "not_found">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    if (!canSend(ctx.role)) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }
    const mailing = await loadMailing(admin, orgId, id.data)
    if (!mailing) return { ok: false, reason: "not_found" }

    const stopped = await stopMailing(admin, orgId, mailing.id)
    if (stopped) {
      const counts = await loadCountsFor(admin, orgId, mailing.id)
      const mark = await loadMark(admin, orgId, mailing.id).catch(() => null)
      await logAuditEvent({
        orgId,
        userId: ctx.userId,
        action: "mailing.stopped",
        entityType: "mailing",
        entityId: mailing.id,
        summary: `${auditName(mailing, mark)} stopped after ${counts.sent.toLocaleString("en-US")} of ${counts.total.toLocaleString("en-US")}`,
        details: { mailingId: mailing.id, counts },
      })
    }
    const progress = await progressOf(admin, orgId, mailing.id)
    if (!progress) return { ok: false, reason: "not_found" }
    return { ok: true, data: progress }
  } catch (e) {
    console.error(`${LOG} stop failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function retryFailedV2(input: {
  id: string
}): Promise<{ ok: true; data: BatchProgress } | Fail<"forbidden" | "not_found">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    if (!canSend(ctx.role)) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }
    const mailing = await loadMailing(admin, orgId, id.data)
    if (!mailing) return { ok: false, reason: "not_found" }
    // A statement send is never retried in place: someone it failed for is
    // "Ready" again on the statements tab, and may since have been sent theirs
    // from there. Re-queuing the old row would send them a second one.
    if (await loadMark(admin, orgId, mailing.id)) return { ok: false, reason: "forbidden" }

    const n = await requeueFailed(admin, orgId, mailing.id)
    if (n > 0) {
      await logAuditEvent({
        orgId,
        userId: ctx.userId,
        action: "mailing.retried",
        entityType: "mailing",
        entityId: mailing.id,
        summary: `Group email “${mailing.subject || "No subject"}”: trying ${n === 1 ? "1 person" : `${n.toLocaleString("en-US")} people`} again`,
        details: { mailingId: mailing.id, count: n },
      })
    }
    const progress = await progressOf(admin, orgId, mailing.id)
    if (!progress) return { ok: false, reason: "not_found" }
    return { ok: true, data: progress }
  } catch (e) {
    console.error(`${LOG} retry failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── The people a sent email went to ─────────────────────────────────────────

export async function getMailingRecipientsV2(input: {
  id: string
}): Promise<{ ok: true; rows: RecipientRow[] } | Fail<"not_found">> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }
    const mailing = await loadMailing(ctx.admin, ctx.orgId, id.data)
    if (!mailing) return { ok: false, reason: "not_found" }
    return { ok: true, rows: await listRecipients(ctx.admin, ctx.orgId, mailing.id) }
  } catch (e) {
    console.error(`${LOG} people failed`, e)
    return { ok: false, reason: "error" }
  }
}
