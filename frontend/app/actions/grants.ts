"use server"

import { z } from "zod"

import { logAuditEvent } from "@/lib/audit"
import { getCurrentUserOrg, getCurrentUserOrgWithRole } from "@/lib/auth"
import { money } from "@/lib/donor-profile/format"
import { nextAfterWindow, selectDueSoon } from "@/lib/grants/due"
import { isFinished, progressOf } from "@/lib/grants/progress"
import { planRepeats, repeatsToSave, ruleChanged } from "@/lib/grants/schedule"
import {
  changeDueDate,
  changeSent,
  deleteGrant,
  deletePayment,
  findGrant,
  findPayment,
  insertPayment,
  isSentItemOf,
  loadDueItems,
  loadGrant,
  loadGrantRows,
  loadPayments,
  loadTotals,
  markNotSent,
  markSent,
  removeDueItem,
  saveGrant,
  undoSent,
  updatePayment,
  type Loaded,
} from "@/lib/grants/service"
import type { DueItem, DueSoonItem, Grant, GrantTotals, GrantView, Payment, PlannedRepeat } from "@/lib/grants/types"
import {
  grantInputSchema,
  isIsoDate,
  paymentInputSchemaFor,
  sentInputSchemaFor,
  type GrantInput,
  type PaymentInput,
} from "@/lib/grants/validate"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { getOrgFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Grants. The organisation and user always come from the
 * session, never from the browser. The browser chooses only its time zone
 * (validated, else UTC; it decides "today" for the date checks and the
 * repeating deadlines' names), which grant, deadline or payment to act on
 * (validated as UUIDs and always matched together with the session's
 * organisation, so an id from elsewhere changes nothing and answers
 * "not_found"), and the fields of a grant, a payment or a sent mark (re-checked
 * with the schemas in lib/grants/validate.ts). The repeating deadlines are
 * never taken from the browser: the server works them out from the rule.
 * Every entry point refuses unless `experience_v2` is on for the organisation,
 * never throws to the browser, and writes the audit log after a change.
 * Deleting a grant is for owners and admins only. Grant money is kept apart
 * from gifts: nothing here touches donations, totals or QuickBooks.
 */

const LOG = "[grants-v2]"

type Admin = ReturnType<typeof createAdminClient>

export type GrantsRefusal =
  | "unauthorized"
  | "disabled"
  | "invalid"
  | "error"
  | "not_found"
  | "unavailable"
  | "forbidden"
  | "donor_not_found"
  | "item_not_found"
  | "undo_expired"

export type Refused = { ok: false; reason: GrantsRefusal }
export type Section<T> = { ok: true; data: T } | { ok: false }

/** What the header line and Scout's summary need, over every grant. */
export interface GrantsHeaderData {
  /** Grants that are not finished: the header line counts and sums these (`headerLine`). */
  active: { grantId: string; awarded: number; received: number }[]
  /** Still to come across the active grants (`summaryLine`'s `stillToCome`). */
  stillToCome: number
  /** Unsent deadlines across every grant (`summaryLine`'s `unsentCount`). */
  unsentCount: number
}

/** The due-soon list, uncapped (the screen shows `DUE_SOON_CAP`), and the next one after the window. */
export interface GrantsDueSoonData {
  items: DueSoonItem[]
  nextLater: DueSoonItem | null
}

export interface GrantsV2Data {
  /** The viewer's local day. */
  today: string
  timeZone: string
  userId: string
  /** Owners and admins may delete a grant. */
  canDelete: boolean
  /** False when the database change behind the page is missing; the sections are then empty. */
  available: boolean
  header: Section<GrantsHeaderData>
  dueSoon: Section<GrantsDueSoonData>
  /** Every grant, active and finished, ordered by next due day (none last), then funder. */
  grants: Section<GrantView[]>
}

const ZERO_TOTALS: GrantTotals = {
  received: 0,
  claimed: 0,
  paymentCount: 0,
  sentCount: 0,
  unsentCount: 0,
  nextDueOn: null,
  lastDueOn: null,
}

const UNDO_WINDOW_MS = 10 * 60 * 1000

/** The session's organisation, only when `experience_v2` is on. */
async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; admin: Admin } | { ok: false; reason: "unauthorized" | "disabled" }
> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin }
}

type Context = { orgId: string; userId: string; admin: Admin }

const timeZoneSchema = z.string().max(100).optional()

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

/** Runs a write with the session's context, logging and swallowing anything unexpected. */
async function guarded<T extends { ok: true }>(what: string, body: (ctx: Context) => Promise<T | Refused>): Promise<T | Refused> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    return await body(ctx)
  } catch (e) {
    console.error(`${LOG} ${what} failed`, e)
    return { ok: false, reason: "error" }
  }
}

/** A service write's refusal as an action refusal ("duplicate" only arises on undo). */
function refusedBy(result: { ok: false; reason: "not_found" | "unavailable" | "duplicate" }): Refused {
  return { ok: false, reason: result.reason === "duplicate" ? "undo_expired" : result.reason }
}

function audit(ctx: Context, action: string, entityId: string, summary: string, details: Record<string, unknown> = {}): Promise<void> {
  return logAuditEvent({ orgId: ctx.orgId, userId: ctx.userId, action, entityType: "grant", entityId, summary, details })
}

/** A sent day as an instant: now when it is today, otherwise noon UTC of that day. */
function sentAtFor(sentOn: string, today: string): string {
  return sentOn === today ? new Date().toISOString() : `${sentOn}T12:00:00.000Z`
}

const id = z.string().uuid()
const itemIdSchema = z.object({ itemId: id })
const grantIdSchema = z.object({ grantId: id })
const paymentIdSchema = z.object({ paymentId: id })
const markSentSchema = z.object({
  itemId: id,
  sentOn: z.string().optional(),
  amountClaimed: z.number().nullable().optional(),
})
const undoSchema = z.object({ itemId: id, at: z.string().min(1).max(64) })
const changeDueSchema = z.object({ itemId: id, dueOn: z.string() })

// ── The page ────────────────────────────────────────────────────────────────

function valueOf<T>(r: PromiseSettledResult<Loaded<T>>): T | null {
  return r.status === "fulfilled" && r.value.available ? r.value.data : null
}

function isMissing(r: PromiseSettledResult<Loaded<unknown>>): boolean {
  return r.status === "fulfilled" && !r.value.available
}

function joinDue(items: DueItem[], grants: Grant[]): DueSoonItem[] {
  const byId = new Map(grants.map((g) => [g.id, g]))
  return items.flatMap((i): DueSoonItem[] => {
    const g = byId.get(i.grantId)
    return g && i.sentAt === null ? [{ ...i, funderName: g.funderName, kind: g.kind }] : []
  })
}

function headerOf(grants: Grant[], totals: Record<string, GrantTotals>, today: string): GrantsHeaderData {
  const active = grants
    .filter((g) => !isFinished(g, totals[g.id] ?? ZERO_TOTALS, today))
    .map((g) => ({ grantId: g.id, awarded: g.awardedAmount, received: (totals[g.id] ?? ZERO_TOTALS).received }))
  const stillToCome = active.reduce((sum, g) => sum + Math.round(progressOf(g.awarded, g.received).stillToCome * 100), 0) / 100
  const unsentCount = grants.reduce((sum, g) => sum + (totals[g.id] ?? ZERO_TOTALS).unsentCount, 0)
  return { active, stillToCome, unsentCount }
}

function viewsOf(grants: Grant[], items: DueItem[], payments: Payment[], totals: Record<string, GrantTotals>): GrantView[] {
  const views = grants.map((grant) => ({
    grant,
    totals: totals[grant.id] ?? ZERO_TOTALS,
    items: items.filter((i) => i.grantId === grant.id),
    payments: payments.filter((p) => p.grantId === grant.id),
  }))
  return views.sort((a, b) => {
    const x = a.totals.nextDueOn
    const y = b.totals.nextDueOn
    if (x !== y) {
      if (x === null) return 1
      if (y === null) return -1
      return x < y ? -1 : 1
    }
    return a.grant.funderName.localeCompare(b.grant.funderName)
  })
}

async function canDeleteIn(orgId: string): Promise<boolean> {
  const member = await getCurrentUserOrgWithRole()
  return member !== null && member.orgId === orgId && (member.role === "owner" || member.role === "admin")
}

export async function getGrantsV2(input: { timeZone?: string }): Promise<{ ok: true; data: GrantsV2Data } | Refused> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId } = ctx
    const { timeZone, today } = todayIn(input?.timeZone)

    // allSettled never rejects, so one failing read cannot take down the others.
    const [grantsR, itemsR, paymentsR, totalsR, roleR] = await Promise.allSettled([
      loadGrantRows(admin, orgId),
      loadDueItems(admin, orgId, timeZone),
      loadPayments(admin, orgId),
      loadTotals(admin, orgId),
      canDeleteIn(orgId),
    ])

    if (grantsR.status === "rejected") console.error(`${LOG} grants failed`, grantsR.reason)
    if (itemsR.status === "rejected") console.error(`${LOG} deadlines failed`, itemsR.reason)
    if (paymentsR.status === "rejected") console.error(`${LOG} payments failed`, paymentsR.reason)
    if (totalsR.status === "rejected") console.error(`${LOG} totals failed`, totalsR.reason)
    if (roleR.status === "rejected") console.error(`${LOG} role failed`, roleR.reason)

    const canDelete = roleR.status === "fulfilled" && roleR.value
    const base = { today, timeZone, userId, canDelete }

    if ([grantsR, itemsR, paymentsR, totalsR].some(isMissing)) {
      return {
        ok: true,
        data: {
          ...base,
          available: false,
          header: { ok: true, data: { active: [], stillToCome: 0, unsentCount: 0 } },
          dueSoon: { ok: true, data: { items: [], nextLater: null } },
          grants: { ok: true, data: [] },
        },
      }
    }

    const grants = valueOf(grantsR)
    const items = valueOf(itemsR)
    const payments = valueOf(paymentsR)
    const totals = valueOf(totalsR)

    const due = grants && items ? joinDue(items, grants) : null

    return {
      ok: true,
      data: {
        ...base,
        available: true,
        header: grants && totals ? { ok: true, data: headerOf(grants, totals, today) } : { ok: false },
        dueSoon: due
          ? { ok: true, data: { items: selectDueSoon(due, today), nextLater: nextAfterWindow(due, today) } }
          : { ok: false },
        grants:
          grants && items && payments && totals ? { ok: true, data: viewsOf(grants, items, payments, totals) } : { ok: false },
      },
    }
  } catch (e) {
    console.error(`${LOG} get grants failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── A grant ─────────────────────────────────────────────────────────────────

/**
 * Add a grant (no `grantId`) or change one. The repeating deadlines are worked
 * out here from the rule: when the rule (or a repeating grant's dates) changed,
 * every unsent repeating deadline is replaced, leaving out periods already
 * sent; otherwise they are left alone.
 */
export async function saveGrantV2(
  input: GrantInput & { grantId?: string | null; timeZone?: string }
): Promise<{ ok: true; grantId: string } | Refused> {
  return guarded<{ ok: true; grantId: string }>("save grant", async (ctx) => {
    const grantId = input?.grantId ?? null
    if (grantId !== null && !id.safeParse(grantId).success) return { ok: false, reason: "invalid" }
    const parsed = grantInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const grant = parsed.data
    const { timeZone, today } = todayIn(input?.timeZone)

    const plan = (): PlannedRepeat[] =>
      grant.repeat && grant.endsOn ? planRepeats(grant.repeat, grant.startsOn, grant.endsOn, today) : []

    let repeats: PlannedRepeat[] | null
    if (grantId === null) {
      repeats = plan()
    } else {
      const existing = await loadGrant(ctx.admin, ctx.orgId, grantId, timeZone)
      if (!existing.available) return { ok: false, reason: "unavailable" }
      if (!existing.data) return { ok: false, reason: "not_found" }
      if (!ruleChanged(existing.data.grant, grant)) repeats = null
      else repeats = grant.repeat ? repeatsToSave(plan(), existing.data.items) : []
    }

    const saved = await saveGrant(ctx.admin, ctx.orgId, ctx.userId, { ...grant, grantId }, repeats)
    if (!saved.ok) return { ok: false, reason: saved.reason }

    const isNew = grantId === null
    await audit(
      ctx,
      isNew ? "grant.created" : "grant.updated",
      saved.grantId,
      `${isNew ? "Added" : "Changed"} grant ${grant.funderName}`,
      {
        funderName: grant.funderName,
        kind: grant.kind,
        awardedAmount: grant.awardedAmount,
        repeatsReplaced: repeats !== null,
      }
    )
    return { ok: true, grantId: saved.grantId }
  })
}

/** Delete a grant with its deadlines and payments. Owners and admins only. */
export async function deleteGrantV2(input: { grantId: string }): Promise<{ ok: true } | Refused> {
  return guarded("delete grant", async (ctx) => {
    const parsed = grantIdSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    if (!(await canDeleteIn(ctx.orgId))) return { ok: false, reason: "forbidden" }

    const result = await deleteGrant(ctx.admin, ctx.orgId, parsed.data.grantId)
    if (!result.ok) return refusedBy(result)
    await audit(ctx, "grant.deleted", result.data.id, `Deleted grant ${result.data.funderName}`, {
      funderName: result.data.funderName,
    })
    return { ok: true }
  })
}

// ── Deadlines ───────────────────────────────────────────────────────────────

/**
 * Mark a deadline as sent. With no `sentOn`, or today, the mark is now;
 * otherwise noon UTC of that day. `at` is the stored instant, which
 * `undoMarkSentV2` needs to undo exactly this mark.
 */
export async function markSentV2(input: {
  itemId: string
  sentOn?: string
  amountClaimed?: number | null
  timeZone?: string
}): Promise<{ ok: true; at: string } | Refused> {
  return guarded<{ ok: true; at: string }>("mark sent", async (ctx) => {
    const parsed = markSentSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const { today } = todayIn(input?.timeZone)
    const sent = sentInputSchemaFor(today).safeParse({
      sentOn: parsed.data.sentOn ?? today,
      amountClaimed: parsed.data.amountClaimed ?? null,
    })
    if (!sent.success) return { ok: false, reason: "invalid" }

    const result = await markSent(ctx.admin, ctx.orgId, parsed.data.itemId, {
      sentAt: sentAtFor(sent.data.sentOn, today),
      amountClaimed: sent.data.amountClaimed,
      userId: ctx.userId,
    })
    if (!result.ok) return refusedBy(result)
    const at = result.data.sentAt
    if (!at) return { ok: false, reason: "error" }
    await audit(ctx, "grant.item_sent", result.data.grantId, `Marked "${result.data.title}" as sent`, {
      itemId: result.data.id,
      sentOn: sent.data.sentOn,
      amountClaimed: sent.data.amountClaimed,
    })
    return { ok: true, at }
  })
}

/**
 * Undo a mark made by `markSentV2` in the last ten minutes, by the same person:
 * only while the stored instant still equals `at` exactly.
 */
export async function undoMarkSentV2(input: { itemId: string; at: string }): Promise<{ ok: true } | Refused> {
  return guarded("undo sent", async (ctx) => {
    const parsed = undoSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const markedAt = Date.parse(parsed.data.at)
    const age = Date.now() - markedAt
    if (!Number.isFinite(markedAt) || age < -60_000 || age > UNDO_WINDOW_MS) return { ok: false, reason: "undo_expired" }

    const result = await undoSent(ctx.admin, ctx.orgId, parsed.data.itemId, { at: parsed.data.at, userId: ctx.userId })
    if (!result.ok) return refusedBy(result)
    await audit(ctx, "grant.item_unsent", result.data.grantId, `Undid marking "${result.data.title}" as sent`, {
      itemId: result.data.id,
      undo: true,
    })
    return { ok: true }
  })
}

/** Put a sent deadline back to not sent (clears the sent day and amount claimed). */
export async function markNotSentV2(input: { itemId: string }): Promise<{ ok: true } | Refused> {
  return guarded("mark not sent", async (ctx) => {
    const parsed = itemIdSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const result = await markNotSent(ctx.admin, ctx.orgId, parsed.data.itemId)
    if (!result.ok) return { ok: false, reason: result.reason === "duplicate" ? "error" : result.reason }
    await audit(ctx, "grant.item_unsent", result.data.grantId, `Marked "${result.data.title}" as not sent`, {
      itemId: result.data.id,
    })
    return { ok: true }
  })
}

/** Change the sent day or amount claimed of a sent deadline. */
export async function changeSentV2(input: {
  itemId: string
  sentOn: string
  amountClaimed: number | null
  timeZone?: string
}): Promise<{ ok: true; at: string } | Refused> {
  return guarded<{ ok: true; at: string }>("change sent", async (ctx) => {
    const parsed = itemIdSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const { today } = todayIn(input?.timeZone)
    const sent = sentInputSchemaFor(today).safeParse({ sentOn: input.sentOn, amountClaimed: input.amountClaimed })
    if (!sent.success) return { ok: false, reason: "invalid" }

    const result = await changeSent(ctx.admin, ctx.orgId, parsed.data.itemId, {
      sentAt: sentAtFor(sent.data.sentOn, today),
      amountClaimed: sent.data.amountClaimed,
    })
    if (!result.ok) return refusedBy(result)
    await audit(ctx, "grant.item_changed", result.data.grantId, `Changed when "${result.data.title}" was sent`, {
      itemId: result.data.id,
      sentOn: sent.data.sentOn,
      amountClaimed: sent.data.amountClaimed,
    })
    return { ok: true, at: result.data.sentAt ?? "" }
  })
}

/** Move an unsent deadline to another day. */
export async function changeDueDateV2(input: { itemId: string; dueOn: string }): Promise<{ ok: true } | Refused> {
  return guarded("change due date", async (ctx) => {
    const parsed = changeDueSchema.safeParse(input)
    if (!parsed.success || !isIsoDate(parsed.data.dueOn)) return { ok: false, reason: "invalid" }
    const result = await changeDueDate(ctx.admin, ctx.orgId, parsed.data.itemId, parsed.data.dueOn)
    if (!result.ok) return refusedBy(result)
    await audit(ctx, "grant.item_changed", result.data.grantId, `Moved "${result.data.title}" to ${parsed.data.dueOn}`, {
      itemId: result.data.id,
      dueOn: parsed.data.dueOn,
    })
    return { ok: true }
  })
}

/** Remove an unsent deadline. */
export async function removeDueItemV2(input: { itemId: string }): Promise<{ ok: true } | Refused> {
  return guarded("remove deadline", async (ctx) => {
    const parsed = itemIdSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const result = await removeDueItem(ctx.admin, ctx.orgId, parsed.data.itemId)
    if (!result.ok) return refusedBy(result)
    await audit(ctx, "grant.item_removed", result.data.grantId, `Removed "${result.data.title}"`, {
      itemId: result.data.id,
    })
    return { ok: true }
  })
}

// ── Payments ────────────────────────────────────────────────────────────────

/** A payment's linked deadline, when set, must be a sent deadline of the same grant. */
async function checkLinkedItem(ctx: Context, grantId: string, dueItemId: string | null): Promise<Refused | null> {
  if (dueItemId === null) return null
  const sent = await isSentItemOf(ctx.admin, ctx.orgId, grantId, dueItemId)
  if (!sent.available) return { ok: false, reason: "unavailable" }
  return sent.data ? null : { ok: false, reason: "item_not_found" }
}

/** Record money received on a grant. */
export async function recordPaymentV2(
  input: PaymentInput & { grantId: string; timeZone?: string }
): Promise<{ ok: true; paymentId: string } | Refused> {
  return guarded<{ ok: true; paymentId: string }>("record payment", async (ctx) => {
    const ids = grantIdSchema.safeParse(input)
    if (!ids.success) return { ok: false, reason: "invalid" }
    const { today } = todayIn(input?.timeZone)
    const parsed = paymentInputSchemaFor(today).safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const grantId = ids.data.grantId

    const grant = await findGrant(ctx.admin, ctx.orgId, grantId)
    if (!grant.available) return { ok: false, reason: "unavailable" }
    if (!grant.data) return { ok: false, reason: "not_found" }
    const linkRefusal = await checkLinkedItem(ctx, grantId, parsed.data.dueItemId)
    if (linkRefusal) return linkRefusal

    const result = await insertPayment(ctx.admin, ctx.orgId, { ...parsed.data, grantId, userId: ctx.userId })
    if (!result.ok) return refusedBy(result)
    await audit(
      ctx,
      "grant.payment_recorded",
      grantId,
      `Recorded a ${money(parsed.data.amount)} payment on ${grant.data.funderName}`,
      {
        funderName: grant.data.funderName,
        paymentId: result.data.id,
        amount: parsed.data.amount,
        receivedOn: parsed.data.receivedOn,
        dueItemId: parsed.data.dueItemId,
      }
    )
    return { ok: true, paymentId: result.data.id }
  })
}

/** Change a payment's amount, day, linked deadline or note. */
export async function changePaymentV2(
  input: PaymentInput & { paymentId: string; timeZone?: string }
): Promise<{ ok: true } | Refused> {
  return guarded("change payment", async (ctx) => {
    const ids = paymentIdSchema.safeParse(input)
    if (!ids.success) return { ok: false, reason: "invalid" }
    const { today } = todayIn(input?.timeZone)
    const parsed = paymentInputSchemaFor(today).safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }

    const existing = await findPayment(ctx.admin, ctx.orgId, ids.data.paymentId)
    if (!existing.available) return { ok: false, reason: "unavailable" }
    if (!existing.data) return { ok: false, reason: "not_found" }
    const linkRefusal = await checkLinkedItem(ctx, existing.data.grantId, parsed.data.dueItemId)
    if (linkRefusal) return linkRefusal

    const result = await updatePayment(ctx.admin, ctx.orgId, ids.data.paymentId, parsed.data)
    if (!result.ok) return refusedBy(result)
    await audit(ctx, "grant.payment_changed", existing.data.grantId, `Changed a ${money(parsed.data.amount)} payment`, {
      paymentId: ids.data.paymentId,
      amount: parsed.data.amount,
      receivedOn: parsed.data.receivedOn,
      dueItemId: parsed.data.dueItemId,
    })
    return { ok: true }
  })
}

/** Remove a payment. */
export async function removePaymentV2(input: { paymentId: string }): Promise<{ ok: true } | Refused> {
  return guarded("remove payment", async (ctx) => {
    const parsed = paymentIdSchema.safeParse(input)
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const result = await deletePayment(ctx.admin, ctx.orgId, parsed.data.paymentId)
    if (!result.ok) return refusedBy(result)
    await audit(ctx, "grant.payment_removed", result.data.grantId, `Removed a ${money(result.data.amount)} payment`, {
      paymentId: result.data.id,
      amount: result.data.amount,
      receivedOn: result.data.receivedOn,
    })
    return { ok: true }
  })
}
