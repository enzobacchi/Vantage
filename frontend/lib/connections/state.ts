import type {
  GmailState,
  GmailStatus,
  GroupEmailFacts,
  GroupEmailState,
  QuickBooksState,
  QuickBooksStatus,
} from "./types"

/**
 * A QuickBooks check older than this is called "not checked". Pinned in `state.test.ts`
 * to `STALE_SYNC_HOURS` in `lib/health-checks.ts` (not imported here: that file pulls in
 * Stripe, Resend and the database client).
 */
export const STALE_HOURS = 48

const HOUR_MS = 3_600_000

function record(raw: unknown): Record<string, unknown> {
  return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
}

function str(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null
}

export function parseQuickBooksStatus(raw: unknown): QuickBooksStatus {
  const r = record(raw)
  return {
    connected: r.connected === true,
    needsReconnect: r.needsReconnect === true,
    lastSyncError: str(r.lastSyncError),
    lastSyncedAt: str(r.lastSyncedAt),
    realmId: str(r.realmId),
    canManage: r.canManage !== false,
  }
}

export function quickBooksState(status: QuickBooksStatus, now: Date): QuickBooksState {
  if (status.needsReconnect) return { kind: "reconnect", reason: status.lastSyncError }
  if (!status.connected) return status.realmId ? { kind: "reconnect", reason: null } : { kind: "off" }
  if (status.lastSyncedAt) {
    const synced = Date.parse(status.lastSyncedAt)
    if (!Number.isNaN(synced)) {
      const hours = (now.getTime() - synced) / HOUR_MS
      if (hours > STALE_HOURS) return { kind: "stale", days: Math.floor(hours / 24) }
    }
  }
  return { kind: "on" }
}

export function parseGmailStatus(raw: unknown): GmailStatus {
  const r = record(raw)
  return { connected: r.connected === true, email: str(r.email), needsReauth: r.needsReauth === true }
}

export function gmailState(status: GmailStatus): GmailState {
  if (!status.connected) return { kind: "off" }
  return status.needsReauth ? { kind: "reconnect", email: status.email } : { kind: "on", email: status.email }
}

export function groupEmailState(facts: GroupEmailFacts): GroupEmailState {
  if (facts.ownDomain) return { kind: "set_up", from: { kind: "own", domain: facts.ownDomain } }
  if (facts.platformAddress) return { kind: "set_up", from: { kind: "platform", address: facts.platformAddress } }
  return { kind: "not_set_up" }
}
