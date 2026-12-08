/**
 * Experience v2 donor profile: the shapes shared by the reads, the rules and the screen.
 *
 * "Input" shapes are what the service reads from the database, already scoped to
 * one donor in the session's organisation. "View" shapes are what the screen draws;
 * every sentence in them is built by the pure rules in this folder from those inputs.
 *
 * Dates: a field ending in `At` is an ISO instant. A field named `date`, or ending
 * in `Date`, is a local "YYYY-MM-DD" day unless its comment says otherwise.
 */

import type { DonorMeter } from "@/lib/meter/service"

// ── Inputs ──────────────────────────────────────────────────────────────────

export interface ProfileDonor {
  id: string
  /** `display_name`, else "Unnamed donor". */
  name: string
  /** First name for a person, else `name`. Used in "Reach Vanessa". */
  shortName: string
  donorType: "individual" | "corporate" | "school" | "church"
  firstName: string | null
  lastName: string | null
  /** The raw `display_name` (may be null), for the edit window. */
  displayName: string | null
  email: string | null
  phone: string | null
  billingAddress: string | null
  city: string | null
  state: string | null
  zip: string | null
  mailingAddress: string | null
  mailingCity: string | null
  mailingState: string | null
  mailingZip: string | null
  externalId: string | null
  acquisitionSource: string | null
  assignedTo: string | null
  customFields: Record<string, string> | null
  /** The free-text `donors.notes` column (read-only, often from an import). */
  recordNotes: string | null
}

export interface GiftInput {
  id: string
  /** `donations.date`; null when the gift has no date. */
  date: string | null
  amount: number
  paymentMethod: string | null
  source: string | null
  memo: string | null
  /** Campaign name, else fund name, else null. */
  designation: string | null
  /** `acknowledgment_sent_at`; null when not marked thanked. */
  thankedAt: string | null
}

export interface InteractionInput {
  id: string
  /** email | call | meeting | note | task */
  type: string
  touchpointType: string | null
  subject: string | null
  content: string | null
  /** ISO instant: when it happened; for a task, when it is due. */
  date: string
  status: string | null
  points: number
  createdBy: string | null
  /** Who a follow-up is for; null for no one, or when the owner column does not exist yet. */
  assignedTo?: string | null
}

export interface AskInput {
  id: string
  askedAt: string
  /** gave_full | gave_partial | declined_lower_meter | declined_raise_capacity */
  outcome: string
  amountAsked: number | null
  amountGiven: number | null
  fillBefore: number
  capacityBefore: number
  fillAfter: number
  capacityAfter: number
  note: string | null
  recordedBy: string | null
}

export interface NoteInput {
  id: string
  note: string
  createdAt: string
}

/** An opportunity that is not closed. */
export interface OpenAskInput {
  id: string
  title: string
  amount: number
  expectedDate: string | null
}

export interface PledgeInput {
  id: string
  amount: number
  /** one_time | monthly | quarterly | annual */
  frequency: string
  status: string
}

// ── Views ───────────────────────────────────────────────────────────────────

export type TimelineKind = "touchpoint" | "gift" | "ask"
export type TimelineFilter = "all" | "touchpoints" | "gifts" | "asks"

export interface TimelineRow {
  /** `${kind}:${id}` */
  key: string
  kind: TimelineKind
  /** Local day; null for a gift with no date. */
  date: string | null
  /** "Nov 18" this year, "Dec 19, 2025" otherwise, "No date" when unknown. */
  dateLabel: string
  /** "Text", "Gift of $15,000", "Asked for $15,000". */
  title: string
  /** Who logged it, or how a gift arrived ("Check · arrived through QuickBooks"). */
  who: string | null
  /** A touchpoint's own subject, when it says more than the title. */
  subject: string | null
  note: string | null
  /** "+10", "$15,000", "Yes". */
  effect: string | null
}

export interface Timeline {
  /** Newest first. */
  rows: TimelineRow[]
  /** Year of the oldest dated row; null when there are none. */
  sinceYear: number | null
  counts: Record<TimelineFilter, number>
}

export interface FollowUp {
  id: string
  text: string
  dueDate: string
  /** "Due today", "Due tomorrow", "Due December 12", "Was due November 4". */
  dueLabel: string
  overdue: boolean
  /** The user id the follow-up is for, or null. */
  ownerId: string | null
  /** "For you", "For Seho", "Added by Sam", or null when nothing should show. */
  ownerLabel: string | null
}

export interface YearBar {
  year: number
  total: number
  /** "25k", "1.2m", "250", "0". */
  label: string
  /** 0–100, relative to the tallest bar. */
  heightPct: number
  current: boolean
}

export interface GivingView {
  total: number
  giftCount: number
  firstGiftYear: number | null
  /** "Across six years, eight gifts"; null when there are no gifts. */
  spanLine: string | null
  /** Oldest first; empty when no gift falls in the six years ending this year. */
  bars: YearBar[]
  /** The chart in words, for screen readers; null when `bars` is empty. */
  barsSummary: string | null
  /** "$250 on March 3, 2026"; null when there are no gifts. */
  lastGift: string | null
  /** "In December", "Every month"; null when no pattern is there. */
  usuallyGives: string | null
  /** "Year-end gift, $200,000" */
  openAsks: { id: string; label: string }[]
  /** "$500 a month" */
  pledges: { id: string; label: string }[]
}

export interface MeterSegment {
  key: string
  /** "50 left after the June ask", "Text +10". */
  label: string
  points: number
  /** Share of the track, 0–100. */
  widthPct: number
  carried: boolean
}

export interface MeterView {
  /** Never above `capacity`. */
  fill: number
  capacity: number
  ready: boolean
  toGo: number
  /** "100 of 150", or "150 of 150 · Ready". */
  countLabel: string
  /** Carried-over points first, then touchpoints oldest to newest. */
  segments: MeterSegment[]
  ariaLabel: string
  /** "50 to go. A coffee or meal or a visit fills it."; null when full. */
  hint: string | null
  capacitySource: "suggested" | "manual"
  suggestedCapacity: number
  /** What the record-an-ask window needs. */
  ask: Pick<DonorMeter, "status" | "cycleStartedAt">
}

export interface StandingView {
  /** Scout's summary: one to three sentences. */
  summary: string
  /** null when `touchpoint_meter` is off. */
  meter: MeterView | null
}

export interface NoteView {
  id: string
  text: string
  /** "Added November 4", or "From the donor record". */
  sourceLabel: string
}
