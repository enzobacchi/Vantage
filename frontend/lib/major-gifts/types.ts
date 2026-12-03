/**
 * Experience v2 Major gifts: the shapes shared by the pure rules, the database
 * reads, the server actions and the screen. The rules these describe are in
 * `design-system/vantage/pages/major-gifts.md`. All dates are local
 * "YYYY-MM-DD" strings in the viewer's time zone unless a comment says
 * otherwise.
 */

import type { OwnerOption } from "@/lib/donors-list/types"

export type { OwnerOption }

// ── Who is on the page ──────────────────────────────────────────────────────

/** How the "givers over an amount" rule measures a person's giving. */
export type AmountMeasure = "fiscal_year" | "lifetime" | "single_gift"

export const AMOUNT_MEASURES: readonly AmountMeasure[] = ["fiscal_year", "lifetime", "single_gift"]

/** The organisation's setting. With no saved row the defaults apply. */
export interface MajorGiftRules {
  includeWorking: boolean
  includeAssigned: boolean
  /** Only ever true together with a positive `amount`. */
  includeAmount: boolean
  amount: number | null
  amountMeasure: AmountMeasure
}

/** Which rule put a person on the page. */
export type Reason = "working" | "assigned" | "amount"

/** What the rules need to know about one donor to decide whether they are listed. */
export interface Candidate {
  id: string
  ownerId: string | null
  /** Null when `touchpoint_meter` is off or the meter is unknown. */
  meter: PersonMeter | null
  hasOpenAsk: boolean
  /** The donor is in the amount rule's result (false when that rule is off or could not be read). */
  meetsAmount: boolean
}

// ── People ──────────────────────────────────────────────────────────────────

export interface PersonMeter {
  fill: number
  capacity: number
  /** Someone set the size by hand (`capacity_source = 'manual'`). */
  manual: boolean
  /** ISO instant the current cycle began; null when no ask has ever been recorded. */
  cycleStartedAt: string | null
}

/** The last personal touchpoint: not a task, bulk email or receipt, not in the future. */
export interface LastTouch {
  /** The kind's label as the organisation names it, e.g. "Coffee or meal". */
  label: string
  /** The day it happened. */
  date: string
}

/** Extra detail for a person whose meter is full. */
export interface ReadyDetail {
  /** The day the meter reached full; null when that cannot be told from the touchpoints. */
  filledOn: string | null
  /** The label of the touchpoint that filled it; null with `filledOn`. */
  filledKindLabel: string | null
  /** Personal touchpoints logged in the current cycle. */
  touchpointsSince: number
  /** An ask has been recorded before, so the count is "since the last ask". */
  hadAsk: boolean
}

/** One person on the page, as sent to the browser. No email, phone or address. */
export interface PersonRow {
  id: string
  /** Display name, never empty. */
  name: string
  /** First name for an individual who has one, else `name`. */
  shortName: string
  donorType: string
  /** The team member's user id, or null when no one looks after them. */
  ownerId: string | null
  /** Null when `touchpoint_meter` is off. */
  meter: PersonMeter | null
  lastTouch: LastTouch | null
  lastGift: { amount: number | null; date: string } | null
  /** Never empty. */
  reasons: Reason[]
  openAskId: string | null
  /** Set only when the meter is full. */
  ready: ReadyDetail | null
}

/** In the order the rule checks them, then the meter-off pair. */
export type GroupKey = "ready" | "out_of_touch" | "close" | "building" | "in_touch"

/** One interaction logged in a person's current meter cycle, oldest first. */
export interface CycleTouchpoint {
  /** ISO instant it was logged (the meter counts by this). */
  createdAt: string
  points: number
  /** Base type: email, call, meeting, note, task. */
  type: string
  touchpointType: string | null
}

export interface PortfolioRow {
  userId: string
  name: string
  /** People on the page this team member looks after. */
  people: number
  touchpointsThisWeek: number
  ready: number
  close: number
  outOfTouch: number
}

// ── Asks ────────────────────────────────────────────────────────────────────

/** `opportunities.status`, unchanged from v1. */
export type AskStatus = "identified" | "qualified" | "solicited" | "committed" | "closed_won" | "closed_lost"

/** The stage as the page names it. Planning covers identified and qualified. */
export type AskStage = "planning" | "asked" | "promised" | "received" | "declined"

export interface AskRow {
  id: string
  donorId: string
  donorName: string
  /** Whoever looks after the donor; asks have no owner of their own. */
  ownerId: string | null
  title: string
  amount: number
  status: AskStatus
  expectedDate: string | null
  /** For a closed ask, the day it counts as closed (close date, else expected date, else created); null while open. */
  closedOn: string | null
}

/** The organisation's current fiscal year, inclusive. */
export interface FiscalYearWindow {
  start: string
  end: string
  startsInJanuary: boolean
}
