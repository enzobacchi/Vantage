export type NeedReason = "ready_to_ask" | "follow_up_due" | "thank_them" | "slipping_away"

export const NEED_REASON_ORDER: readonly NeedReason[] = [
  "ready_to_ask",
  "follow_up_due",
  "thank_them",
  "slipping_away",
]

export interface MeterReading {
  fill: number
  capacity: number
}

// Candidates (inputs). All dates are local "YYYY-MM-DD" strings.
export interface ReadyCandidate {
  donorId: string
  name: string
  fill: number
  capacity: number
  lastGiftAmount: number | null
  lastGiftDate: string | null
}

export interface TaskCandidate {
  taskId: string
  donorId: string
  name: string
  dueDate: string
  text: string | null
}

export interface ThanksCandidate {
  donorId: string
  name: string
  donationIds: string[]
  amount: number
  giftDate: string
  isFirstGift: boolean
  isLargestGift: boolean
}

export interface GiftRecord {
  date: string
  amount: number
}

/** Gifts from roughly the last 36 months, in any order. */
export interface SlippingInput {
  donorId: string
  name: string
  gifts: GiftRecord[]
}

export type SlippingKind = "monthly_stopped" | "annual_lapsed"

export interface SlippingCandidate {
  donorId: string
  name: string
  kind: SlippingKind
  /** Monthly only, else 0. */
  streakMonths: number
  /** English month names, monthly only. */
  missedMonths: [string, string] | null
  lastGiftDate: string
  recentTotal: number
}

// Output rows
export interface NeedRow {
  /** `${reason}:${donorId}`; follow_up_due uses the taskId instead of the donorId. */
  key: string
  reason: NeedReason
  donorId: string
  name: string
  /** Scout's sentence, built only from numbers supplied. */
  scoutLine: string
  /** follow_up_due: the task's own text (trimmed, null if empty); otherwise null. */
  detail: string | null
  /** ready_to_ask: its own fill/capacity; others: from the optional meters map, else null. */
  meter: MeterReading | null
  /** follow_up_due */
  taskId?: string
  /** thank_them */
  donationIds?: string[]
}

export interface NeedsYou {
  rows: NeedRow[]
  more: Record<NeedReason, NeedRow[]>
  /** How many people each reason has beyond `rows`, before the MORE_CAP cut. */
  moreCounts: Record<NeedReason, number>
  total: number
}
