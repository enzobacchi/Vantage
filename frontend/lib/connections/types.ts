/**
 * Experience v2 Connections (`design-system/vantage/pages/connections.md`).
 * Types only. Nothing here touches the database or the browser.
 */

/** The values of `donations.source` this page knows by name. Anything else is "Other". */
export const KNOWN_SOURCES = ["quickbooks", "manual", "voice", "csv_import"] as const
export type KnownSource = (typeof KNOWN_SOURCES)[number]

/** One source's gifts: how many were added to Vantage in the window, and when the newest ever was added. */
export interface SourceArrivals {
  count: number
  /** ISO instant of the newest gift ever added from this source; null when there has never been one. */
  lastAddedAt: string | null
}

/** Gifts added to Vantage, counted in the database for the session's organisation. */
export interface Arrivals {
  /** Every gift added in the window, whatever its source. */
  windowTotal: number
  /** Every gift the organisation has, ever. */
  allTimeTotal: number
  bySource: Record<KnownSource, SourceArrivals>
}

/** What `GET /api/quickbooks/status` answers (the fields this page reads). */
export interface QuickBooksStatus {
  connected: boolean
  needsReconnect: boolean
  lastSyncError: string | null
  lastSyncedAt: string | null
  /** Present whenever a company is on record, even when the connection itself is gone. */
  realmId: string | null
  /** Owners and admins. True when the answer did not say (the server enforces the role). */
  canManage: boolean
}

export type QuickBooksState =
  | { kind: "on" }
  /** Connected, but the last successful check is more than 48 hours old. `days` is at least 2. */
  | { kind: "stale"; days: number }
  | { kind: "reconnect"; reason: string | null }
  | { kind: "off" }

/** What `GET /api/gmail/status` answers, for the signed-in person only. */
export interface GmailStatus {
  connected: boolean
  email: string | null
  needsReauth: boolean
}

export type GmailState = { kind: "on"; email: string | null } | { kind: "reconnect"; email: string | null } | { kind: "off" }

/** Group email's sending details, read through Mailings' own reader. */
export interface GroupEmailFacts {
  /** The organisation's address on the Vantage mail domain, e.g. "salt-outreach@mail.vantagedonorai.com"; null until set up. */
  platformAddress: string | null
  /** The organisation's own verified mail domain, e.g. "saltoutreach.org"; else null. */
  ownDomain: string | null
}

export type GroupEmailState =
  | { kind: "set_up"; from: { kind: "platform"; address: string } | { kind: "own"; domain: string } }
  | { kind: "not_set_up" }

/** One lane of the "How gifts reach Vantage" picture. */
export type Lane =
  | { kind: "quickbooks"; state: QuickBooksState; lastSyncedAt: string | null; count: number | null }
  | { kind: "hand" | "spreadsheet"; count: number; lastAddedAt: string | null }
  | { kind: "other"; count: number }

export interface Picture {
  lanes: Lane[]
  /** True when the organisation has no gifts at all. */
  empty: boolean
}
