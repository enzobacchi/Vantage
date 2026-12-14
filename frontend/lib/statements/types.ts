/**
 * What the Year-end statements tab receives from the server.
 */

import type { MailingLimits } from "@/lib/mailings/caps"
import type { MailingStatus, RecipientCounts } from "@/lib/mailings/types"

import type { StatementPerson } from "./rules"

/** One statement send, as listed on the tab. */
export interface StatementSend {
  id: string
  year: number
  /** "2026 year-end statements". */
  title: string
  status: MailingStatus
  counts: RecipientCounts
  updatedAt: string
  finishedAt: string | null
  sentByName: string | null
}

export interface StatementsData {
  /** False until the database migration is there; the tab then says so and shows nothing else. */
  setUp: boolean
  /** This server can send (mail domain, app address, transport). */
  configured: boolean
  /** Owners and admins. Members can look and send themselves a test. */
  canSend: boolean
  /** Last calendar year first. */
  years: number[]
  year: number
  /** Everyone who gave in `year`, by name. */
  people: StatementPerson[]
  subject: string
  /** The name statements come from; null until the sending details are filled in. */
  fromName: string | null
  missingTaxId: boolean
  limits: MailingLimits
  /** Emails this organisation has sent this calendar month (UTC). */
  sentThisMonth: number
  /** Sends still going (or paused), newest first. */
  active: StatementSend[]
  /** Finished or stopped sends, newest first. */
  sent: StatementSend[]
  /** The server's clock when this was read, for "Sent January 12". */
  nowIso: string
}
