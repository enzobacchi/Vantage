import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { STALE_HOURS, groupEmailState, gmailState, parseGmailStatus, parseQuickBooksStatus, quickBooksState } from "./state"
import type { QuickBooksStatus } from "./types"

const NOW = new Date("2026-12-05T12:00:00Z")
const H = 3_600_000

function qb(over: Partial<QuickBooksStatus> = {}): QuickBooksStatus {
  return {
    connected: true,
    needsReconnect: false,
    lastSyncError: null,
    lastSyncedAt: new Date(NOW.getTime() - H).toISOString(),
    realmId: "9341",
    canManage: true,
    ...over,
  }
}

describe("STALE_HOURS", () => {
  it("matches the health email's threshold", () => {
    // Read from the file text: importing health-checks pulls in Stripe, Resend and the database client.
    const text = readFileSync(join(__dirname, "..", "health-checks.ts"), "utf8")
    const m = text.match(/export const STALE_SYNC_HOURS = (\d+)/)
    expect(m).not.toBeNull()
    expect(STALE_HOURS).toBe(Number(m?.[1]))
  })
})

describe("parseQuickBooksStatus", () => {
  it("tolerates garbage", () => {
    expect(parseQuickBooksStatus(null)).toEqual({
      connected: false,
      needsReconnect: false,
      lastSyncError: null,
      lastSyncedAt: null,
      realmId: null,
      canManage: true,
    })
    expect(parseQuickBooksStatus("x").connected).toBe(false)
  })
  it("reads fields and only an explicit false hides the control", () => {
    const s = parseQuickBooksStatus({ connected: true, needsReconnect: true, lastSyncError: "bad", lastSyncedAt: "2026-12-01T00:00:00Z", realmId: "55", canManage: false })
    expect(s).toEqual({ connected: true, needsReconnect: true, lastSyncError: "bad", lastSyncedAt: "2026-12-01T00:00:00Z", realmId: "55", canManage: false })
    expect(parseQuickBooksStatus({ canManage: "no" }).canManage).toBe(true)
    expect(parseQuickBooksStatus({ realmId: 5 }).realmId).toBeNull()
    expect(parseQuickBooksStatus({ realmId: "" }).realmId).toBeNull()
  })
})

describe("quickBooksState", () => {
  it("is on when checked recently", () => {
    expect(quickBooksState(qb(), NOW)).toEqual({ kind: "on" })
  })
  it("exactly 48 hours is not stale; 48 hours and 1 ms is", () => {
    expect(quickBooksState(qb({ lastSyncedAt: new Date(NOW.getTime() - 48 * H).toISOString() }), NOW)).toEqual({ kind: "on" })
    expect(quickBooksState(qb({ lastSyncedAt: new Date(NOW.getTime() - 48 * H - 1).toISOString() }), NOW)).toEqual({ kind: "stale", days: 2 })
  })
  it("a check exactly 48.0 hours ago is on; 48 hours and a minute is stale for 2 days", () => {
    expect(quickBooksState(qb({ lastSyncedAt: new Date(NOW.getTime() - 48 * H).toISOString() }), NOW)).toEqual({ kind: "on" })
    expect(quickBooksState(qb({ lastSyncedAt: new Date(NOW.getTime() - 48 * H - 60_000).toISOString() }), NOW)).toEqual({
      kind: "stale",
      days: 2,
    })
  })
  it("counts whole days", () => {
    expect(quickBooksState(qb({ lastSyncedAt: new Date(NOW.getTime() - 49 * H).toISOString() }), NOW)).toEqual({ kind: "stale", days: 2 })
    expect(quickBooksState(qb({ lastSyncedAt: new Date(NOW.getTime() - 72 * H).toISOString() }), NOW)).toEqual({ kind: "stale", days: 3 })
    expect(quickBooksState(qb({ lastSyncedAt: new Date(NOW.getTime() - 95 * H).toISOString() }), NOW)).toEqual({ kind: "stale", days: 3 })
  })
  it("is on when never checked or unparseable", () => {
    expect(quickBooksState(qb({ lastSyncedAt: null }), NOW)).toEqual({ kind: "on" })
    expect(quickBooksState(qb({ lastSyncedAt: "nonsense" }), NOW)).toEqual({ kind: "on" })
  })
  it("needs reconnecting when flagged, with the reason", () => {
    expect(quickBooksState(qb({ needsReconnect: true, lastSyncError: "token revoked" }), NOW)).toEqual({ kind: "reconnect", reason: "token revoked" })
    expect(quickBooksState(qb({ needsReconnect: true, connected: false, lastSyncError: "x" }), NOW)).toEqual({ kind: "reconnect", reason: "x" })
  })
  it("needs reconnecting when a company is on record but the connection is gone", () => {
    expect(quickBooksState(qb({ connected: false }), NOW)).toEqual({ kind: "reconnect", reason: null })
  })
  it("is off with no company", () => {
    expect(quickBooksState(qb({ connected: false, realmId: null }), NOW)).toEqual({ kind: "off" })
  })
})

describe("gmail", () => {
  it("parses tolerantly", () => {
    expect(parseGmailStatus(undefined)).toEqual({ connected: false, email: null, needsReauth: false })
    expect(parseGmailStatus({ connected: true, email: "a@b.org", needsReauth: true })).toEqual({ connected: true, email: "a@b.org", needsReauth: true })
  })
  it("maps states", () => {
    expect(gmailState({ connected: true, email: "a@b.org", needsReauth: false })).toEqual({ kind: "on", email: "a@b.org" })
    expect(gmailState({ connected: true, email: "a@b.org", needsReauth: true })).toEqual({ kind: "reconnect", email: "a@b.org" })
    expect(gmailState({ connected: false, email: null, needsReauth: false })).toEqual({ kind: "off" })
  })
})

describe("groupEmailState", () => {
  it("own domain wins over the platform address", () => {
    expect(groupEmailState({ platformAddress: "x@mail.vantagedonorai.com", ownDomain: "saltoutreach.org" })).toEqual({
      kind: "set_up",
      from: { kind: "own", domain: "saltoutreach.org" },
    })
  })
  it("falls back to the platform address", () => {
    expect(groupEmailState({ platformAddress: "x@mail.vantagedonorai.com", ownDomain: null })).toEqual({
      kind: "set_up",
      from: { kind: "platform", address: "x@mail.vantagedonorai.com" },
    })
  })
  it("is not set up with neither", () => {
    expect(groupEmailState({ platformAddress: null, ownDomain: null })).toEqual({ kind: "not_set_up" })
  })
})
