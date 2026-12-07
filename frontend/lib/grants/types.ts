/**
 * Grants (Experience v2 slice 10, release 1): the shapes shared by the pure
 * rules, the database reads, the actions and the screen.
 *
 * Days are local "YYYY-MM-DD" strings. Amounts are dollars as numbers.
 * Grant money is not a gift: nothing here feeds Giving, totals or QuickBooks.
 */

export type IsoDate = string

export type GrantKind = "reimbursement" | "award"
export type RepeatCadence = "monthly" | "quarterly"

export interface RepeatRule {
  cadence: RepeatCadence
  /** 1–31; a day past the end of a shorter month means its last day. */
  day: number
  /** What each one is called: "Reimbursement packet". */
  label: string
}

export interface Grant {
  id: string
  funderName: string
  /** A linked donor record in the same organisation, or null. */
  donorId: string | null
  /** The linked donor's display name, for "Linked to …"; null when not linked or not found. */
  donorName: string | null
  purpose: string | null
  kind: GrantKind
  awardedAmount: number
  startsOn: IsoDate
  endsOn: IsoDate | null
  repeat: RepeatRule | null
  note: string | null
}

export interface DueItem {
  id: string
  grantId: string
  title: string
  fromRepeat: boolean
  /** The first day of the period a repeating one covers; null for a one-off. */
  periodStart: IsoDate | null
  dueOn: IsoDate
  /** When it was marked as sent (an instant), or null. */
  sentAt: string | null
  /** The viewer's local day of `sentAt`, or null. */
  sentOn: IsoDate | null
  amountClaimed: number | null
  paymentFollowsAmount: number | null
}

export interface Payment {
  id: string
  grantId: string
  dueItemId: string | null
  amount: number
  receivedOn: IsoDate
  note: string | null
}

/** Per-grant sums from the database (`grant_totals`). */
export interface GrantTotals {
  received: number
  claimed: number
  paymentCount: number
  sentCount: number
  unsentCount: number
  nextDueOn: IsoDate | null
  lastDueOn: IsoDate | null
}

/** A repeating deadline worked out from a rule, before it is saved. */
export interface PlannedRepeat {
  title: string
  periodStart: IsoDate
  dueOn: IsoDate
}

/** An unsent deadline with what the due-soon list and Scout need about its grant. */
export interface DueSoonItem extends DueItem {
  funderName: string
  kind: GrantKind
}

/** One grant as the page shows it. */
export interface GrantView {
  grant: Grant
  totals: GrantTotals
  items: DueItem[]
  payments: Payment[]
}

export interface HistoryRow {
  /** Stable key: "item:<id>" or "payment:<id>". */
  key: string
  type: "sent" | "payment"
  /** The deadline's id for a sent row, the payment's id for a payment row. */
  id: string
  /** The day it is ordered by: sent day or received day. */
  date: IsoDate
  text: string
  note: string | null
}
