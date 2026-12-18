/**
 * Address fixes go to QuickBooks: the save-time mark, the send for one donor, the inline
 * attempt after a save and the sweep at the start of each sync.
 * Design: docs/superpowers/specs/2026-12-18-quickbooks-address-writeback-design.md.
 *
 * Shape of gift write-back (writeback.ts): a status on the row, an inline best-effort push and
 * a sweep. Nothing here throws to its callers; a failed send leaves the mark for the sweep.
 *
 * The rules that matter:
 *  - The mark is written in the same update as the address (see `markForSave`), so a sync that
 *    lands between the save and the send cannot undo the fix.
 *  - A send clears the mark only if `qb_address_changed_at` is still the one it read, so an edit
 *    made during a send stays waiting.
 *  - A mark made for another QuickBooks company is cleared and never sent.
 *  - Only the waiting parts are sent; a part QuickBooks already agrees with is not sent.
 */

import { stringifyBillAddr, type QBBillAddr } from "@/lib/quickbooks-helpers"
import {
  ADDRESS_FIELDS,
  CLEARED_MARK,
  MARK_SELECT,
  changedParts,
  markColumns,
  markFromRow,
  mergeMark,
  partOf,
  qbAlreadyHas,
  qbCityStateZip,
  vantageToQb,
  type AddressPart,
  type DonorAddressRow,
  type Mark,
} from "@/lib/quickbooks/address-rules"
import {
  QBApiError,
  createQBTokenManager,
  qbRead,
  qbSparseUpdate,
  type QBTokenManager,
} from "@/lib/quickbooks/request"
import { decryptQbToken } from "@/lib/quickbooks/token-crypto"
import { logAuditEvent } from "@/lib/audit"
import type { createAdminClient } from "@/lib/supabase/admin"

type AdminClient = ReturnType<typeof createAdminClient>

export const MAX_ADDRESS_ATTEMPTS = 5
const SWEEP_LIMIT = 100
const INLINE_TIMEOUT_MS = 4000

/** The donor columns read before an address save. */
export const ADDRESS_SELECT = ADDRESS_FIELDS.join(",")

// ── QuickBooks calls (swappable in tests) ────────────────────────────────────

export type QbCustomer = {
  Id: string
  SyncToken: string
  BillAddr?: QBBillAddr
  ShipAddr?: QBBillAddr
}

export type CustomerApi = {
  read: (id: string) => Promise<QbCustomer>
  update: (body: { Id: string; SyncToken: string } & Record<string, unknown>) => Promise<QbCustomer>
}

export function customerApiFor(realmId: string, tokens: QBTokenManager): CustomerApi {
  return {
    read: (id) => tokens.withTokenRefreshRetry(() => qbRead<QbCustomer>(realmId, tokens.accessToken, "Customer", id)),
    update: (body) =>
      tokens.withTokenRefreshRetry(() => qbSparseUpdate<QbCustomer>(realmId, tokens.accessToken, "Customer", body)),
  }
}

/** QuickBooks refused an update made with a stale SyncToken. */
export function isStaleVersion(e: unknown): boolean {
  // Match the error code itself, not any "5010" in the body (a zip such as 55010 could be echoed).
  return e instanceof QBApiError && /"code"\s*:\s*"5010"/.test(e.body)
}

/** A plain sentence for why a send failed (stored on the donor, shown later on Connections). */
export function failureReason(e: unknown): string {
  if (isStaleVersion(e)) return "Someone was changing this customer in QuickBooks at the same moment."
  if (e instanceof QBApiError) {
    if (e.status === 401 || e.status === 403) return "QuickBooks needs reconnecting."
    let detail = ""
    try {
      const parsed = JSON.parse(e.body) as { Fault?: { Error?: { Message?: string; Detail?: string }[] } }
      const first = parsed.Fault?.Error?.[0]
      detail = [first?.Message, first?.Detail].filter(Boolean).join(": ")
    } catch {
      // not JSON
    }
    return detail ? `QuickBooks refused the change: ${detail}` : `QuickBooks refused the change (${e.status}).`
  }
  if (e instanceof Error && e.message === "timeout") return "QuickBooks took too long to answer."
  return "Couldn't reach QuickBooks."
}

// ── Database access (swappable in tests) ─────────────────────────────────────

export type DonorForSend = DonorAddressRow & {
  qb_customer_id: string | null
  qb_address_attempts: number
  mark: Mark | null
}

export type AddressStore = {
  loadDonor: (orgId: string, donorId: string) => Promise<DonorForSend | null>
  setAttempts: (orgId: string, donorId: string, attempts: number) => Promise<void>
  /** Clears the mark only if it was made at `changedAt` (null: whatever it is). */
  clearMark: (orgId: string, donorId: string, changedAt: string | null) => Promise<void>
  failMark: (orgId: string, donorId: string, changedAt: string, reason: string) => Promise<void>
  audit: (input: {
    orgId: string
    userId: string
    donorId: string
    parts: AddressPart[]
    old: Partial<Record<AddressPart, string>>
    next: Partial<Record<AddressPart, string>>
  }) => Promise<void>
}

export function addressStoreFor(db: AdminClient): AddressStore {
  return {
    async loadDonor(orgId, donorId) {
      const { data, error } = await db
        .from("donors")
        .select(`id,qb_customer_id,${ADDRESS_SELECT},${MARK_SELECT}`)
        .eq("id", donorId)
        .eq("org_id", orgId)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) return null
      const r = data as unknown as Record<string, unknown>
      const str = (k: string) => (typeof r[k] === "string" ? (r[k] as string) : null)
      return {
        billing_address: str("billing_address"),
        city: str("city"),
        state: str("state"),
        zip: str("zip"),
        mailing_address: str("mailing_address"),
        mailing_city: str("mailing_city"),
        mailing_state: str("mailing_state"),
        mailing_zip: str("mailing_zip"),
        qb_customer_id: str("qb_customer_id"),
        qb_address_attempts: typeof r.qb_address_attempts === "number" ? r.qb_address_attempts : 0,
        mark: markFromRow(r),
      }
    },
    async setAttempts(orgId, donorId, attempts) {
      await db.from("donors").update({ qb_address_attempts: attempts }).eq("id", donorId).eq("org_id", orgId)
    },
    async clearMark(orgId, donorId, changedAt) {
      let q = db.from("donors").update(CLEARED_MARK).eq("id", donorId).eq("org_id", orgId)
      q = changedAt ? q.eq("qb_address_changed_at", changedAt) : q
      await q
    },
    async failMark(orgId, donorId, changedAt, reason) {
      await db
        .from("donors")
        .update({ qb_address_status: "failed", qb_address_error: reason.slice(0, 500) })
        .eq("id", donorId)
        .eq("org_id", orgId)
        .eq("qb_address_changed_at", changedAt)
    },
    async audit({ orgId, userId, donorId, parts, old, next }) {
      const words = parts.map((p) => (p === "billing" ? "address" : "mailing address")).join(" and ")
      await logAuditEvent({
        orgId,
        userId,
        action: "donor.address_sent_to_quickbooks",
        entityType: "donor",
        entityId: donorId,
        summary: `Sent the ${words} fix to QuickBooks`,
        details: { parts, old, new: next },
      })
    },
  }
}

// ── The send ─────────────────────────────────────────────────────────────────

export type SendOutcome = { kind: "sent" } | { kind: "nothing" } | { kind: "failed"; reason: string }

const QB_KEY: Record<AddressPart, "BillAddr" | "ShipAddr"> = { billing: "BillAddr", mailing: "ShipAddr" }

/** The sparse update for the parts QuickBooks does not already agree with; null when none. */
function buildUpdate(donor: DonorForSend, mark: Mark, customer: QbCustomer) {
  const body: { Id: string; SyncToken: string } & Record<string, unknown> = {
    Id: customer.Id,
    SyncToken: customer.SyncToken,
  }
  const parts: AddressPart[] = []
  const old: Partial<Record<AddressPart, string>> = {}
  const next: Partial<Record<AddressPart, string>> = {}
  for (const part of mark.parts) {
    const current = customer[QB_KEY[part]]
    const wanted = partOf(donor, part)
    const tails = [mark.before[part], qbCityStateZip(current)].filter((t): t is NonNullable<typeof t> => !!t)
    const addr = vantageToQb(wanted, tails, current)
    if (qbAlreadyHas(current, addr)) continue
    body[QB_KEY[part]] = addr
    parts.push(part)
    old[part] = stringifyBillAddr(current)
    next[part] = stringifyBillAddr(addr)
  }
  return parts.length ? { body, parts, old, next } : null
}

/**
 * Sends one donor's waiting address fix. Never throws: a failure is recorded on the donor and
 * returned. `realmId` is the company the organisation is connected to now.
 */
export async function sendAddressFix(
  store: AddressStore,
  orgId: string,
  realmId: string,
  api: CustomerApi,
  donorId: string
): Promise<SendOutcome> {
  let donor: DonorForSend | null
  try {
    donor = await store.loadDonor(orgId, donorId)
  } catch (e) {
    return { kind: "failed", reason: failureReason(e) }
  }
  const mark = donor?.mark ?? null
  if (!donor || !mark) return { kind: "nothing" }
  if (!donor.qb_customer_id || mark.realmId !== realmId || mark.parts.length === 0) {
    await store.clearMark(orgId, donorId, mark.changedAt || null)
    return { kind: "nothing" }
  }

  try {
    await store.setAttempts(orgId, donorId, donor.qb_address_attempts + 1)

    let customer = await api.read(donor.qb_customer_id)
    let update = buildUpdate(donor, mark, customer)
    if (!update) {
      await store.clearMark(orgId, donorId, mark.changedAt)
      // An earlier try may have reached QuickBooks without finishing here (cut off by the inline
      // time limit): record that QuickBooks has the fix, so the audit log is never missing it.
      if (donor.qb_address_attempts > 0 && mark.changedBy) {
        const now: Partial<Record<AddressPart, string>> = {}
        for (const part of mark.parts) now[part] = stringifyBillAddr(customer[QB_KEY[part]])
        await store.audit({ orgId, userId: mark.changedBy, donorId, parts: mark.parts, old: {}, next: now })
      }
      return { kind: "nothing" }
    }
    try {
      await api.update(update.body)
    } catch (e) {
      if (!isStaleVersion(e)) throw e
      // The Vantage edit wins: read the newer version and send once more.
      customer = await api.read(donor.qb_customer_id)
      update = buildUpdate(donor, mark, customer)
      if (!update) {
        await store.clearMark(orgId, donorId, mark.changedAt)
        return { kind: "nothing" }
      }
      await api.update(update.body)
    }

    await store.clearMark(orgId, donorId, mark.changedAt)
    if (mark.changedBy) {
      await store.audit({ orgId, userId: mark.changedBy, donorId, parts: update.parts, old: update.old, next: update.next })
    } else {
      console.warn(`[QB address] org=${orgId} donor=${donorId} sent with no author to audit`)
    }
    return { kind: "sent" }
  } catch (e) {
    const reason = failureReason(e)
    console.error(`[QB address] org=${orgId} donor=${donorId} send failed: ${reason}`, e instanceof QBApiError ? e.body.slice(0, 300) : e)
    await store.failMark(orgId, donorId, mark.changedAt, reason).catch(() => {})
    return { kind: "failed", reason }
  }
}

// ── Saving ───────────────────────────────────────────────────────────────────

type OrgAddressSettings = { on: boolean; realmId: string | null; connected: boolean }

/** Whether the organisation sends address fixes. Off when the migration is missing or the read fails. */
export async function loadAddressSettings(db: AdminClient, orgId: string): Promise<OrgAddressSettings> {
  const { data, error } = await db
    .from("organizations")
    .select("qb_address_writeback_enabled,qb_realm_id,qb_refresh_token")
    .eq("id", orgId)
    .maybeSingle()
  if (error || !data) return { on: false, realmId: null, connected: false }
  const r = data as unknown as Record<string, unknown>
  const realmId = typeof r.qb_realm_id === "string" && r.qb_realm_id ? r.qb_realm_id : null
  return { on: r.qb_address_writeback_enabled === true, realmId, connected: !!realmId && !!r.qb_refresh_token }
}

/** What an address save reads first: the eight fields, plus the QuickBooks link and mark when the switch is on. */
export function selectBeforeSave(settings: OrgAddressSettings): string {
  return settings.on ? `${ADDRESS_SELECT},qb_customer_id,${MARK_SELECT}` : ADDRESS_SELECT
}

/**
 * The mark columns to add to an address save, or null when nothing is to be sent: switch off,
 * not connected, a donor with no QuickBooks customer, or no address actually changed.
 */
export function markForSave(
  settings: OrgAddressSettings,
  existing: Record<string, unknown>,
  before: DonorAddressRow,
  after: DonorAddressRow,
  userId: string,
  now: Date = new Date()
): Record<string, unknown> | null {
  if (!settings.on || !settings.connected || !settings.realmId) return null
  if (typeof existing.qb_customer_id !== "string" || !existing.qb_customer_id) return null
  const parts = changedParts(before, after)
  if (parts.length === 0) return null
  const mark = mergeMark(markFromRow(existing), parts, before, now.toISOString(), userId, settings.realmId)
  return markColumns(mark)
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      }
    )
  })
}

/**
 * Tries to send a fix just saved. "sent" when QuickBooks has it (sent now, or it already had
 * exactly that address); anything else (slow, unreachable, refused) is "waiting" and the sync's
 * sweep tries again.
 */
export async function trySendInline(
  db: AdminClient,
  orgId: string,
  donorId: string,
  timeoutMs: number = INLINE_TIMEOUT_MS
): Promise<"sent" | "waiting"> {
  try {
    const { data: org } = await db
      .from("organizations")
      .select("qb_realm_id,qb_access_token,qb_refresh_token,qb_address_writeback_enabled")
      .eq("id", orgId)
      .maybeSingle()
    if (!org?.qb_address_writeback_enabled || !org.qb_realm_id || !org.qb_refresh_token) return "waiting"
    const tokens = createQBTokenManager(db, orgId, {
      accessToken: decryptQbToken(org.qb_access_token) ?? "",
      refreshToken: decryptQbToken(org.qb_refresh_token) ?? "",
    })
    const outcome = await withTimeout(
      sendAddressFix(addressStoreFor(db), orgId, org.qb_realm_id, customerApiFor(org.qb_realm_id, tokens), donorId),
      timeoutMs
    )
    return outcome.kind === "failed" ? "waiting" : "sent"
  } catch (e) {
    console.error(`[QB address] inline send for donor=${donorId} did not finish:`, e instanceof Error ? e.message : e)
    return "waiting"
  }
}

/** Sends this organisation's waiting fixes (tried fewer than five times), oldest first, 100 a run. */
export async function sweepAddressFixes(
  db: AdminClient,
  orgId: string,
  realmId: string,
  tokens: QBTokenManager
): Promise<{ sent: number; failed: number }> {
  const { data, error } = await db
    .from("donors")
    .select("id")
    .eq("org_id", orgId)
    .in("qb_address_status", ["pending", "failed"])
    .lt("qb_address_attempts", MAX_ADDRESS_ATTEMPTS)
    .order("qb_address_changed_at")
    .limit(SWEEP_LIMIT)
  if (error) {
    console.error(`[QB address] org=${orgId} sweep read failed:`, error.message)
    return { sent: 0, failed: 0 }
  }
  const store = addressStoreFor(db)
  const api = customerApiFor(realmId, tokens)
  let sent = 0
  let failed = 0
  for (const row of (data ?? []) as { id: string }[]) {
    const outcome = await sendAddressFix(store, orgId, realmId, api, row.id)
    if (outcome.kind === "sent") sent++
    else if (outcome.kind === "failed") failed++
  }
  if (sent || failed) console.log(`[QB address] org=${orgId} sent=${sent} failed=${failed}`)
  return { sent, failed }
}

/**
 * QuickBooks customer ids whose address the sync must leave alone: donors whose fix for the
 * connected company is still waiting, and donors whose address was fixed since `since` (the
 * moment this sync started), whose fix may have gone out after this sync read QuickBooks. A mark
 * made for another company never protects anyone: it is cleared, not sent.
 */
export async function loadProtectedCustomerIds(
  db: AdminClient,
  orgId: string,
  realmId: string,
  since: string
): Promise<Set<string>> {
  const ids = new Set<string>()
  const pageSize = 1000
  const read = async (narrow: (q: ReturnType<typeof base>) => ReturnType<typeof base>) => {
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await narrow(base()).range(offset, offset + pageSize - 1)
      if (error) throw new Error(`Failed to read waiting address fixes: ${error.message}`)
      for (const r of (data ?? []) as { qb_customer_id: string | null }[]) if (r.qb_customer_id) ids.add(r.qb_customer_id)
      if ((data ?? []).length < pageSize) break
    }
  }
  const base = () => db.from("donors").select("qb_customer_id").eq("org_id", orgId).not("qb_customer_id", "is", null)
  await read((q) => q.not("qb_address_status", "is", null).eq("qb_address_realm_id", realmId))
  await read((q) => q.gte("qb_address_changed_at", since))
  return ids
}

/** Clears every waiting fix of an organisation (it was connected to another QuickBooks company). */
export async function clearAddressMarksForOrg(db: AdminClient, orgId: string): Promise<void> {
  const { error } = await db.from("donors").update(CLEARED_MARK).eq("org_id", orgId).not("qb_address_status", "is", null)
  // Missing columns (migration not applied) mean there is nothing to clear.
  if (error) console.warn(`[QB address] org=${orgId} could not clear waiting fixes: ${error.message}`)
}
