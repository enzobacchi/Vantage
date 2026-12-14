"use server"

import { randomUUID } from "node:crypto"

import { z } from "zod"

import { logAuditEvent } from "@/lib/audit"
import { getSessionContext } from "@/lib/auth"
import { UNNAMED_DONOR } from "@/lib/home/derive"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { mailingLimitsFor, monthStartUtc, type MailingLimits } from "@/lib/mailings/caps"
import { isEmail, normaliseEmail, safeHttpUrl } from "@/lib/mailings/links"
import { buildIdentity, formatFrom } from "@/lib/mailings/sender"
import {
  firstWord,
  loadCounts,
  loadMailing,
  loadOrg,
  loadPlanId,
  loadSenderSettings,
  MailingsNotSetUp,
  orgVolume,
  viewerProfile,
  type MailingRow,
} from "@/lib/mailings/service"
import { getTransport, isConfigured, mailDomain, type OutgoingEmail } from "@/lib/mailings/transport"
import type { SenderSettings } from "@/lib/mailings/types"
import { ZERO_COUNTS } from "@/lib/mailings/types"
import { checkRateLimit } from "@/lib/rate-limit"
import { renderStatement } from "@/lib/statements/render"
import {
  buildRecipients,
  canSendStatements,
  cleanNote,
  isStatementYear,
  needsSecondCopy,
  personState,
  STATEMENT_PEOPLE_MAX,
  statementQueueOutcome,
  statementYears,
  type SendablePerson,
  type StatementPerson,
  type StatementSection,
} from "@/lib/statements/rules"
import {
  loadContacts,
  loadMarks,
  loadOptOutReasons,
  loadSections,
  loadSent,
  loadTax,
  loadYearTotals,
  queueStatements,
  StatementsNotSetUp,
} from "@/lib/statements/service"
import type { StatementsData, StatementSend } from "@/lib/statements/types"
import {
  sendTitle,
  statementCapSentence,
  statementMonthSentence,
  statementSubject,
  type StatementRefusal,
} from "@/lib/statements/words"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Year-end statements on Mailings (Experience v2). The organisation, user and
 * role always come from the session, never from the browser. The browser
 * chooses only: the year (checked against the five on offer), which people (as
 * ids, each confirmed in the session's organisation before anything is read
 * about them), who gets a second copy, the optional note (plain text, 600
 * characters), its time zone, and the number of people it confirmed.
 *
 * Every figure in a statement comes from the database at that moment: the
 * preview and the test are built from the same database function that freezes
 * a send, and a send is frozen inside the database when it is queued. Who it
 * goes to is worked out again on the server; a different number refuses the
 * send so the person can look again.
 *
 * Sending itself is the group-email batch step (`sendMailingBatchV2`), so the
 * "nobody is emailed twice" rules are the same ones. A statement also goes to
 * people who unsubscribed from group email and carries no Unsubscribe link;
 * an address that bounced or complained is held back.
 *
 * Any member of a v2 organisation may look, preview and send a test to
 * themselves. Only an owner or admin may start a send. Every action refuses
 * unless `experience_v2` is on, returns a plain result and never throws to the
 * browser. No AI model is called.
 */

const LOG = "[statements-v2]"
const HOUR_MS = 60 * 60 * 1000
/** People sharing one address that a preview will put together. */
const TOGETHER_MAX = 20

type Admin = ReturnType<typeof createAdminClient>
type Fail = { ok: false; reason: StatementRefusal; message?: string; count?: number }

async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; role: string; admin: Admin } | { ok: false; reason: "unauthorized" | "disabled" }
> {
  const org = await getSessionContext({ createOrg: false })
  if (!org) return { ok: false, reason: "unauthorized" }
  if (!org.features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, role: org.role, admin: createAdminClient() }
}

const idSchema = z.string().uuid()
const idsSchema = z.array(idSchema).max(STATEMENT_PEOPLE_MAX)
const timeZoneSchema = z.string().max(100).optional()

function todayIn(rawTimeZone: unknown): string {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  return localDate(new Date(), safeTimeZone(parsed.success ? parsed.data : undefined))
}

function appUrl(): string | null {
  const url = safeHttpUrl((process.env.NEXT_PUBLIC_APP_URL ?? "").trim())
  return url ? url.replace(/\/+$/, "") : null
}

const serverConfigured = (): boolean => isConfigured() && appUrl() !== null && mailDomain() !== null

const notSetUp = (e: unknown): boolean => e instanceof StatementsNotSetUp || e instanceof MailingsNotSetUp

async function limitsFor(admin: Admin, orgId: string): Promise<MailingLimits> {
  return mailingLimitsFor(await loadPlanId(admin, orgId))
}

/** The organisation as a statement shows it: the sending name and postal address when they are filled in. */
function orgFace(org: { name: string; logoUrl: string | null }, sender: SenderSettings | null) {
  return { name: sender?.senderName || org.name, logoUrl: org.logoUrl, postalAddress: sender?.postalAddress ?? "" }
}

// ── The tab ─────────────────────────────────────────────────────────────────

interface YearPerson extends StatementPerson {
  /** Server-side only: never sent to the browser. */
  contact: SendablePerson
  optOut: string | null
}

/** Everyone who gave in the year, with where their statement stands. By name. */
async function loadYearPeople(admin: Admin, orgId: string, year: number): Promise<YearPerson[]> {
  const totals = await loadYearTotals(admin, orgId, year)
  const [contacts, reasons, sent] = await Promise.all([
    loadContacts(
      admin,
      orgId,
      totals.map((t) => t.donorId),
    ),
    loadOptOutReasons(admin, orgId),
    loadSent(admin, orgId, year),
  ])
  const contactOf = new Map(contacts.map((c) => [c.donorId, c]))
  const groups = new Map<string, number>()
  const people: YearPerson[] = []
  for (const t of totals) {
    const c = contactOf.get(t.donorId)
    if (!c) continue
    const address = c.email ? normaliseEmail(c.email) : null
    const optOut = address ? (reasons.get(address.key) ?? null) : null
    const was = sent.get(t.donorId)
    let addressGroup: number | null = null
    if (address) {
      addressGroup = groups.get(address.key) ?? groups.size + 1
      groups.set(address.key, addressGroup)
    }
    const name = c.name || UNNAMED_DONOR
    people.push({
      donorId: t.donorId,
      name,
      total: t.total,
      giftCount: t.giftCount,
      dafTotal: t.dafTotal,
      dafCount: t.dafCount,
      state: personState({ hasEmail: address !== null, optOut, sentAt: was?.sentAt ?? null, unconfirmed: was?.unconfirmed ?? false }),
      unsubscribed: optOut === "unsubscribed" || optOut === "manual",
      sentAt: was?.sentAt ?? null,
      addressGroup,
      contact: { donorId: t.donorId, name, firstName: c.firstName, email: address?.email ?? null },
      optOut,
    })
  }
  const collator = new Intl.Collator("en", { sensitivity: "base" })
  return people.sort((a, b) => collator.compare(a.name, b.name) || (a.donorId < b.donorId ? -1 : 1))
}

const toBrowser = ({ contact: _contact, optOut: _optOut, ...person }: YearPerson): StatementPerson => person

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

/** The organisation's statement sends, newest first. */
async function loadSends(admin: Admin, orgId: string): Promise<StatementSend[]> {
  const marks = await loadMarks(admin, orgId)
  if (marks.size === 0) return []
  const rows = (await Promise.all([...marks.keys()].map((id) => loadMailing(admin, orgId, id)))).filter(
    (m): m is MailingRow => m !== null && m.status !== "draft",
  )
  const [counts, names] = await Promise.all([
    loadCounts(
      admin,
      orgId,
      rows.map((m) => m.id),
    ),
    senderFirstNames(
      admin,
      rows.map((m) => m.sentBy),
    ),
  ])
  const key = (s: StatementSend) => s.finishedAt ?? s.updatedAt
  return rows
    .map((m): StatementSend => {
      const year = marks.get(m.id)?.year ?? 0
      return {
        id: m.id,
        year,
        title: sendTitle(year),
        status: m.status,
        counts: counts[m.id] ?? { ...ZERO_COUNTS },
        updatedAt: m.updatedAt,
        finishedAt: m.finishedAt,
        sentByName: m.sentBy ? (names[m.sentBy] ?? null) : null,
      }
    })
    .sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0))
}

export async function getStatementsV2(input?: {
  year?: number
  timeZone?: string
}): Promise<{ ok: true; data: StatementsData } | Fail> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId } = ctx
    const years = statementYears(todayIn(input?.timeZone))
    const year = isStatementYear(input?.year, todayIn(input?.timeZone)) ? input.year : years[0]
    const org = await loadOrg(admin, orgId)

    const base: StatementsData = {
      setUp: false,
      configured: false,
      canSend: canSendStatements(ctx.role),
      years,
      year,
      people: [],
      subject: statementSubject(year, org.name),
      fromName: null,
      missingTaxId: false,
      limits: mailingLimitsFor("trial"),
      sentThisMonth: 0,
      active: [],
      sent: [],
      nowIso: new Date().toISOString(),
    }

    try {
      const [sender, people, sends, tax, limits, sentThisMonth] = await Promise.all([
        loadSenderSettings(admin, orgId),
        loadYearPeople(admin, orgId, year),
        loadSends(admin, orgId),
        loadTax(admin, orgId),
        limitsFor(admin, orgId),
        orgVolume(admin, orgId, monthStartUtc(new Date())),
      ])
      return {
        ok: true,
        data: {
          ...base,
          setUp: true,
          configured: serverConfigured(),
          people: people.map(toBrowser),
          subject: statementSubject(year, orgFace(org, sender).name),
          fromName: sender ? sender.senderName : null,
          missingTaxId: tax.taxId === null,
          limits,
          sentThisMonth,
          active: sends.filter((s) => s.status === "sending"),
          sent: sends.filter((s) => s.status === "sent" || s.status === "stopped"),
        },
      }
    } catch (e) {
      if (notSetUp(e)) return { ok: true, data: base }
      throw e
    }
  } catch (e) {
    console.error(`${LOG} load failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── One person's statement ──────────────────────────────────────────────────

const previewSchema = z.object({
  year: z.number().int(),
  donorId: idSchema,
  /** Other ticked people; only those at the same address are put in the same email. */
  withIds: z.array(idSchema).max(TOGETHER_MAX).optional(),
  note: z.unknown().optional(),
  timeZone: z.unknown().optional(),
})

/**
 * The statement of one person (with anyone in `withIds` who shares their
 * address), read from the database now. Null when the person is not in the
 * organisation or has no gift in the year.
 */
async function buildFor(
  admin: Admin,
  orgId: string,
  year: number,
  donorId: string,
  withIds: readonly string[],
): Promise<{ name: string; sections: StatementSection[] } | null> {
  const contacts = await loadContacts(admin, orgId, [donorId, ...withIds])
  const main = contacts.find((c) => c.donorId === donorId)
  if (!main) return null
  const key = main.email ? normaliseEmail(main.email)?.key : undefined
  const together = key ? contacts.filter((c) => c.donorId !== donorId && c.email && normaliseEmail(c.email)?.key === key) : []
  const sections = await loadSections(admin, orgId, year, [main.donorId, ...together.map((c) => c.donorId)])
  if (!sections || !sections.some((s) => s.donorId === donorId)) return null
  return { name: main.name || UNNAMED_DONOR, sections }
}

async function renderFor(
  admin: Admin,
  orgId: string,
  raw: unknown,
): Promise<
  | { ok: true; name: string; subject: string; html: string; text: string; sender: SenderSettings | null }
  | { ok: false; reason: "invalid" | "not_found" }
> {
  const parsed = previewSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, reason: "invalid" }
  const { year, donorId } = parsed.data
  if (!isStatementYear(year, todayIn(parsed.data.timeZone))) return { ok: false, reason: "invalid" }
  const note = cleanNote(parsed.data.note)
  if (!note.ok) return { ok: false, reason: "invalid" }

  const built = await buildFor(admin, orgId, year, donorId, parsed.data.withIds ?? [])
  if (!built) return { ok: false, reason: "not_found" }
  const [org, sender, tax] = await Promise.all([loadOrg(admin, orgId), loadSenderSettings(admin, orgId), loadTax(admin, orgId)])
  const face = orgFace(org, sender)
  const subject = statementSubject(year, face.name)
  const rendered = renderStatement({
    subject,
    year,
    org: face,
    statement: { sections: built.sections },
    note: note.note,
    taxId: tax.taxId,
    taxWording: tax.taxWording,
  })
  return { ok: true, name: built.name, subject, html: rendered.html, text: rendered.text, sender }
}

export async function getStatementPreviewV2(input: {
  year: number
  donorId: string
  withIds?: string[]
  note?: string
  timeZone?: string
}): Promise<{ ok: true; name: string; subject: string; html: string } | Fail> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const limit = await checkRateLimit(`statements-v2:preview:${ctx.userId}`, 600, HOUR_MS)
    if (limit.limited) return { ok: false, reason: "rate_limited" }
    const r = await renderFor(ctx.admin, ctx.orgId, input)
    if (!r.ok) return r
    return { ok: true, name: r.name, subject: r.subject, html: r.html }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} preview failed`, e)
    return { ok: false, reason: "error" }
  }
}

/** Sends that person's real statement to the signed-in person only, marked "[Test]". */
export async function sendStatementTestV2(input: {
  year: number
  donorId: string
  withIds?: string[]
  note?: string
  timeZone?: string
}): Promise<{ ok: true; to: string } | Fail> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx

    const r = await renderFor(admin, orgId, input)
    if (!r.ok) return r
    if (!r.sender) return { ok: false, reason: "no_sender" }
    const transport = getTransport()
    const domain = mailDomain()
    if (!transport || !appUrl() || !domain) return { ok: false, reason: "not_set_up" }

    const viewer = await viewerProfile(admin, userId)
    if (!isEmail(viewer.email)) return { ok: false, reason: "invalid", message: "Your login has no email address." }
    // The same allowance as a group email's test: ten an hour between them.
    const limit = await checkRateLimit(`mailings-v2:test:${userId}`, 10, HOUR_MS)
    if (limit.limited) return { ok: false, reason: "rate_limited" }

    const identity = buildIdentity({ style: "org", userName: viewer.name, userEmail: viewer.email, settings: r.sender, platformDomain: domain })
    const from = formatFrom(identity)
    if (!from || !isEmail(identity.replyTo)) return { ok: false, reason: "not_set_up" }

    const email: OutgoingEmail = {
      from,
      to: viewer.email,
      replyTo: identity.replyTo,
      subject: `[Test] ${r.subject}`,
      html: r.html,
      text: r.text,
      headers: {},
    }
    const result = await transport.sendOne(email, `statement-test/${randomUUID()}`)
    if (!result.ok) {
      console.error(`${LOG} test send failed (${result.kind})`, result.message)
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

const queueSchema = z.object({
  year: z.number().int(),
  donorIds: idsSchema.min(1),
  secondCopyIds: idsSchema.optional(),
  note: z.unknown().optional(),
  expectedCount: z.number().int().min(1).max(STATEMENT_PEOPLE_MAX),
  timeZone: z.unknown().optional(),
})

/**
 * Starts a statement send to the ticked people. Returns the new email's id;
 * the browser then sends it batch by batch with `sendMailingBatchV2`, exactly
 * as a group email.
 */
export async function queueStatementsV2(input: {
  year: number
  donorIds: string[]
  secondCopyIds?: string[]
  note?: string
  expectedCount: number
  timeZone?: string
}): Promise<{ ok: true; id: string; total: number } | Fail> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx
    if (!canSendStatements(ctx.role)) return { ok: false, reason: "forbidden" }

    const parsed = queueSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const { year } = parsed.data
    if (!isStatementYear(year, todayIn(parsed.data.timeZone))) return { ok: false, reason: "invalid" }
    const note = cleanNote(parsed.data.note)
    if (!note.ok) return { ok: false, reason: "invalid" }
    const ticked = new Set(parsed.data.donorIds)
    const secondCopy = new Set(parsed.data.secondCopyIds ?? [])

    const sender = await loadSenderSettings(admin, orgId)
    if (!sender) return { ok: false, reason: "no_sender" }
    const domain = mailDomain()
    if (!getTransport() || !appUrl() || !domain) return { ok: false, reason: "not_set_up" }

    // Who it goes to, worked out again now: in the organisation, gave in the
    // year, has an address that can be sent to. The browser's list is never used.
    const everyone = await loadYearPeople(admin, orgId, year)
    const chosen = everyone.filter((p) => ticked.has(p.donorId) && p.state !== "no_email" && p.state !== "held")
    if (chosen.length === 0) return { ok: false, reason: "empty", count: 0 }
    if (chosen.length !== ticked.size || chosen.length !== parsed.data.expectedCount) {
      return { ok: false, reason: "count_changed", count: chosen.length }
    }
    // Someone already sent theirs gets another only when asked. The database checks this again.
    if (chosen.some((p) => needsSecondCopy(p.state) && !secondCopy.has(p.donorId))) return { ok: false, reason: "already_sent" }

    const recipients = buildRecipients(chosen.map((p) => p.contact))
    // The plan is read again here: the browser's idea of the limits is never used.
    const limits = await limitsFor(admin, orgId)
    const cap = statementCapSentence(recipients.length, limits)
    if (cap) return { ok: false, reason: "over_cap", count: recipients.length, message: cap }
    const used = await orgVolume(admin, orgId, monthStartUtc(new Date()))
    const month = statementMonthSentence(used, recipients.length, limits)
    if (month) return { ok: false, reason: "over_month", count: recipients.length, message: month }

    const viewer = await viewerProfile(admin, userId)
    const identity = buildIdentity({ style: "org", userName: viewer.name, userEmail: viewer.email, settings: sender, platformDomain: domain })
    if (formatFrom(identity) === "" || !isEmail(identity.replyTo)) return { ok: false, reason: "not_set_up" }
    const [org, tax] = await Promise.all([loadOrg(admin, orgId), loadTax(admin, orgId)])
    const face = orgFace(org, sender)

    const queued = await queueStatements(admin, {
      orgId,
      userId,
      year,
      subject: statementSubject(year, face.name),
      note: note.note,
      taxId: tax.taxId,
      taxWording: tax.taxWording,
      frozen: {
        audience_label: sendTitle(year),
        left_out: { noEmail: 0, invalidEmail: 0, optedOut: 0, excluded: 0, sharedAddress: chosen.length - recipients.length, extraInvalid: 0 },
        from_name: identity.fromName,
        from_email: identity.fromEmail,
        reply_to: identity.replyTo,
        org_snapshot: face,
      },
      recipients,
      secondCopyIds: chosen.filter((p) => secondCopy.has(p.donorId)).map((p) => p.donorId),
      limits,
    })
    const outcome = statementQueueOutcome(queued.code)
    if (outcome.kind === "over_month") {
      // Another send of this organisation went first and used the room (checked under the database's lock).
      const usedNow = await orgVolume(admin, orgId, monthStartUtc(new Date()))
      return { ok: false, reason: "over_month", count: recipients.length, message: statementMonthSentence(usedNow, recipients.length, limits) ?? undefined }
    }
    if (outcome.kind === "over_cap") return { ok: false, reason: "over_cap", count: recipients.length }
    if (outcome.kind === "empty") return { ok: false, reason: "empty", count: 0 }
    if (outcome.kind === "running" || outcome.kind === "already_sent" || outcome.kind === "changed") return { ok: false, reason: outcome.kind }
    if (outcome.kind !== "queued" || !queued.mailingId) throw new Error(`queue_statements answered ${queued.code}`)

    const people = chosen.length
    await logAuditEvent({
      orgId,
      userId,
      action: "statements.queued",
      entityType: "mailing",
      entityId: queued.mailingId,
      summary: `Year-end statements for ${year} started to ${people === 1 ? "1 person" : `${people.toLocaleString("en-US")} people`}`,
      details: { mailingId: queued.mailingId, year, people, emails: outcome.total, secondCopies: chosen.filter((p) => secondCopy.has(p.donorId)).length },
    })
    return { ok: true, id: queued.mailingId, total: outcome.total }
  } catch (e) {
    if (notSetUp(e)) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} queue failed`, e)
    return { ok: false, reason: "error" }
  }
}
