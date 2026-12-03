import { DEFAULT_TOUCHPOINT_KINDS, type TouchpointKind } from "@/lib/meter/rules"

import type { SlippingInput, ThanksCandidate } from "./types"
import { addMonths } from "./week"

/**
 * Pure transformations of rows read by `service.ts`. No database access here,
 * so every rule that decides what Home shows can be unit-tested.
 */

export const THANKS_DONOR_LIMIT = 150
export const UNNAMED_DONOR = "Unnamed donor"

/** A gift as read from `donations`: amount in dollars, date as "YYYY-MM-DD". */
export interface GiftRow {
  id: string
  donorId: string | null
  amount: number
  date: string
}

/** "YYYY-MM-DD" from a date or timestamp string; null when there is none. */
export function toDay(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value)
  return m ? m[1] : null
}

/** Whole cents, so sums of many gifts match a SQL `sum(amount)` to the cent. */
export function toCents(amount: number): number {
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0
}

// ── Thank them ──────────────────────────────────────────────────────────────

export interface PickedThanks {
  donorId: string
  /** The candidate gift: the donor's largest in the window, ties to the most recent. */
  donationId: string
  amount: number
  giftDate: string
  /** Every unacknowledged gift of this donor in the window. */
  donationIds: string[]
}

/** Larger first; on equal amounts the more recent; then by id so the order is stable. */
function biggerGift(a: GiftRow, b: GiftRow): number {
  return b.amount - a.amount || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || a.id.localeCompare(b.id)
}

/**
 * Group the window's unacknowledged gifts by donor. When more than `limit`
 * donors qualify, keep those with the largest candidate gift.
 */
export function pickThanks(windowGifts: readonly GiftRow[], limit: number = THANKS_DONOR_LIMIT): PickedThanks[] {
  const byDonor = new Map<string, GiftRow[]>()
  for (const g of windowGifts) {
    if (!g.donorId) continue
    const list = byDonor.get(g.donorId)
    if (list) list.push(g)
    else byDonor.set(g.donorId, [g])
  }

  const groups = [...byDonor].map(([donorId, gifts]) => ({ donorId, gifts, best: [...gifts].sort(biggerGift)[0] }))
  groups.sort((a, b) => biggerGift(a.best, b.best) || a.donorId.localeCompare(b.donorId))
  return groups.slice(0, limit).map(({ donorId, gifts, best }) => ({
    donorId,
    donationId: best.id,
    amount: best.amount,
    giftDate: best.date,
    donationIds: gifts.map((g) => g.id),
  }))
}

/**
 * Flag each picked donor's gift against their whole gift history.
 * - first gift: no gift dated before it, and no gift at all outside `donationIds`;
 * - largest gift: at least one other gift, and strictly more than every other one.
 */
export function flagThanks(
  picked: readonly PickedThanks[],
  history: readonly GiftRow[],
  names: Record<string, string>
): ThanksCandidate[] {
  const historyByDonor = new Map<string, GiftRow[]>()
  for (const g of history) {
    if (!g.donorId) continue
    const list = historyByDonor.get(g.donorId)
    if (list) list.push(g)
    else historyByDonor.set(g.donorId, [g])
  }

  return picked.map((p) => {
    const inWindow = new Set(p.donationIds)
    const others = (historyByDonor.get(p.donorId) ?? []).filter((g) => g.id !== p.donationId)
    const isFirstGift = others.every((g) => g.date >= p.giftDate && inWindow.has(g.id))
    const isLargestGift = others.length > 0 && others.every((g) => p.amount > g.amount)
    return {
      donorId: p.donorId,
      name: names[p.donorId] ?? UNNAMED_DONOR,
      donationIds: p.donationIds,
      amount: p.amount,
      giftDate: p.giftDate,
      isFirstGift,
      isLargestGift,
    }
  })
}

// ── Slipping away ───────────────────────────────────────────────────────────

export interface SlippingWindow {
  /** Monthly givers who stopped: last gift `>= since` and `< before` (calendar month M−3). */
  monthly: { since: string; before: string }
  /** Annual givers who lapsed: last gift `> after` and `<= through` (today − 24 months, today − 12 months]. */
  annual: { after: string; through: string }
}

/**
 * The only last-gift dates `detectSlipping` can match: a monthly streak must
 * end in month M−3 (nothing in M−2, M−1 or this month), and a lapsed annual
 * giver's last gift falls between 24 and 12 months ago.
 */
export function slippingWindow(today: string): SlippingWindow {
  const firstOfMonth = `${today.slice(0, 7)}-01`
  return {
    monthly: { since: addMonths(firstOfMonth, -3), before: addMonths(firstOfMonth, -2) },
    annual: { after: addMonths(today, -24), through: addMonths(today, -12) },
  }
}

export function buildSlippingInputs(
  donors: ReadonlyArray<{ donorId: string; name: string }>,
  gifts: readonly GiftRow[]
): SlippingInput[] {
  const byDonor = new Map<string, SlippingInput>(
    donors.map((d) => [d.donorId, { donorId: d.donorId, name: d.name, gifts: [] }])
  )
  for (const g of gifts) {
    if (!g.donorId) continue
    byDonor.get(g.donorId)?.gifts.push({ date: g.date, amount: g.amount })
  }
  return [...byDonor.values()]
}

// ── Labels ──────────────────────────────────────────────────────────────────

function sentenceCase(raw: string): string {
  const words = raw.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * A touchpoint's label: the organisation's kind when the row has one it still
 * knows, else the base type's default label.
 */
export function touchpointLabel(
  kinds: readonly TouchpointKind[],
  touchpointType: string | null,
  type: string
): string {
  if (touchpointType) {
    const kind = kinds.find((k) => k.key === touchpointType)
    if (kind) return kind.label
  }
  const base = DEFAULT_TOUCHPOINT_KINDS.find((k) => k.key === type)
  return base ? base.label : sentenceCase(type)
}

/** Same labels as the donations table (components/views/donations-view.tsx). */
const PAYMENT_METHOD_LABELS: Record<string, string> = {
  check: "Check",
  cash: "Cash",
  zelle: "Zelle",
  wire: "Wire",
  venmo: "Venmo",
  daf: "DAF",
  other: "Other",
  quickbooks: "QuickBooks",
}

export function paymentMethodLabel(method: string | null | undefined): string | null {
  if (!method || !method.trim()) return null
  return PAYMENT_METHOD_LABELS[method] ?? sentenceCase(method)
}

const SOURCE_LABELS: Record<string, string> = {
  quickbooks: "QuickBooks",
  manual: "Entered by hand",
  csv_import: "Import",
  sample: "Sample data",
}

export function donationSourceLabel(source: string | null | undefined): string | null {
  return (source && SOURCE_LABELS[source]) || null
}

// ── Recent gifts ────────────────────────────────────────────────────────────

export interface RecentGiftRow {
  id: string
  donorId: string | null
  amount: number
  date: string
  paymentMethod: string | null
  source: string | null
  campaignId: string | null
}

export const RECENT_TOP = 3

/** Count and total over every row (summed in cents); the three largest, ties to the most recent. */
export function summariseRecentGifts(rows: readonly RecentGiftRow[]): {
  count: number
  total: number
  top: RecentGiftRow[]
} {
  const cents = rows.reduce((sum, r) => sum + toCents(r.amount), 0)
  const top = [...rows]
    .sort((a, b) => b.amount - a.amount || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || a.id.localeCompare(b.id))
    .slice(0, RECENT_TOP)
  return { count: rows.length, total: cents / 100, top }
}
