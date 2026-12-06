/**
 * Major gifts: who is on the page, which group each person is in, and the owner
 * pills. Pure; `today` is always passed in. Rules:
 * `design-system/vantage/pages/major-gifts.md` → "Who is on the page", "The groups".
 */

import { isReadyOrClose } from "@/lib/donors-list/stand"
import { daysBetween } from "@/lib/home/week"

import {
  AMOUNT_MEASURES,
  type AmountMeasure,
  type Candidate,
  type GroupKey,
  type MajorGiftRules,
  type OwnerOption,
  type PersonRow,
  type PortfolioRow,
  type Reason,
} from "./types"

export const DEFAULT_RULES: MajorGiftRules = {
  includeWorking: true,
  includeAssigned: true,
  includeAmount: false,
  amount: null,
  amountMeasure: "fiscal_year",
}

/** The largest amount the rule accepts. */
export const MAX_AMOUNT = 1_000_000_000
/** A touchpoint this many days ago or more is out of touch. */
export const OUT_OF_TOUCH_DAYS = 60
/** Ready cards shown before "Show all". */
export const READY_CAP = 3
/** Rows per group before "Show all". */
export const GROUP_CAP = 10
/** Asks per stage before "Show all". */
export const STAGE_CAP = 5

// ── The setting ─────────────────────────────────────────────────────────────

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function validAmount(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null
  if (typeof value === "string" && value.trim() === "") return null
  const n = Number(value)
  return Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT ? n : null
}

function isMeasure(value: unknown): value is AmountMeasure {
  return typeof value === "string" && (AMOUNT_MEASURES as readonly string[]).includes(value)
}

/** The organisation's setting from its database row; anything invalid falls back to the default. */
export function parseRulesRow(row: unknown): MajorGiftRules {
  if (!isRecord(row)) return DEFAULT_RULES
  const flag = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback)
  const amount = validAmount(row.amount)
  return {
    includeWorking: flag(row.include_working, DEFAULT_RULES.includeWorking),
    includeAssigned: flag(row.include_assigned, DEFAULT_RULES.includeAssigned),
    includeAmount: row.include_amount === true && amount !== null,
    amount,
    amountMeasure: isMeasure(row.amount_measure) ? row.amount_measure : DEFAULT_RULES.amountMeasure,
  }
}

// ── Who is listed ───────────────────────────────────────────────────────────

/** Every rule that brings this person in, in a fixed order. Empty = not on the page. */
export function reasonsFor(c: Candidate, rules: MajorGiftRules, opts: { meterOn: boolean }): Reason[] {
  const reasons: Reason[] = []
  if (rules.includeWorking) {
    const byMeter = opts.meterOn && c.meter !== null && (isReadyOrClose(c.meter) || c.meter.manual)
    if (c.hasOpenAsk || byMeter) reasons.push("working")
  }
  if (rules.includeAssigned && c.ownerId !== null) reasons.push("assigned")
  if (rules.includeAmount && c.meetsAmount) reasons.push("amount")
  return reasons
}

// ── Groups ──────────────────────────────────────────────────────────────────

export function isOutOfTouch(lastTouchDate: string | null, today: string): boolean {
  return lastTouchDate === null || daysBetween(lastTouchDate, today) >= OUT_OF_TOUCH_DAYS
}

export function groupOf(p: PersonRow, today: string, opts: { meterOn: boolean }): GroupKey {
  const m = opts.meterOn ? p.meter : null
  if (m && m.capacity > 0 && m.fill >= m.capacity) return "ready"
  if (isOutOfTouch(p.lastTouch?.date ?? null, today)) return "out_of_touch"
  // With the meter off, or for someone without one (the organisation chooses who has a meter).
  if (!opts.meterOn || p.meter === null) return "in_touch"
  return isReadyOrClose(m) ? "close" : "building"
}

const byName = (a: PersonRow, b: PersonRow): number => a.name.localeCompare(b.name, "en") || a.id.localeCompare(b.id)

const toGo = (p: PersonRow): number => (p.meter ? p.meter.capacity - p.meter.fill : 0)
const fullness = (p: PersonRow): number => (p.meter && p.meter.capacity > 0 ? p.meter.fill / p.meter.capacity : 0)

function byOutOfTouch(a: PersonRow, b: PersonRow): number {
  const ad = a.lastTouch?.date ?? null
  const bd = b.lastTouch?.date ?? null
  if (ad !== null && bd !== null) return (ad < bd ? -1 : ad > bd ? 1 : 0) || byName(a, b)
  if (ad !== null) return -1
  if (bd !== null) return 1
  const aa = a.lastGift?.amount ?? null
  const ba = b.lastGift?.amount ?? null
  if (aa !== null && ba !== null) return ba - aa || byName(a, b)
  if (aa !== null) return -1
  if (ba !== null) return 1
  return byName(a, b)
}

const ORDER: Record<GroupKey, (a: PersonRow, b: PersonRow) => number> = {
  ready: (a, b) => (b.meter?.capacity ?? 0) - (a.meter?.capacity ?? 0) || byName(a, b),
  close: (a, b) => toGo(a) - toGo(b) || byName(a, b),
  building: (a, b) => fullness(b) - fullness(a) || byName(a, b),
  out_of_touch: byOutOfTouch,
  in_touch: (a, b) => {
    const ad = a.lastTouch?.date ?? ""
    const bd = b.lastTouch?.date ?? ""
    return (ad < bd ? 1 : ad > bd ? -1 : 0) || byName(a, b)
  },
}

export function buildGroups(
  rows: readonly PersonRow[],
  today: string,
  opts: { meterOn: boolean }
): Record<GroupKey, PersonRow[]> {
  const groups: Record<GroupKey, PersonRow[]> = { ready: [], out_of_touch: [], close: [], building: [], in_touch: [] }
  for (const row of rows) groups[groupOf(row, today, opts)].push(row)
  for (const key of Object.keys(groups) as GroupKey[]) groups[key].sort(ORDER[key])
  return groups
}

// ── Owner pills and portfolios ──────────────────────────────────────────────

/** `null` means everyone. */
export function filterByOwner<T extends { ownerId: string | null }>(rows: readonly T[], owner: string | null): T[] {
  return owner === null ? [...rows] : rows.filter((r) => r.ownerId === owner)
}

/** The address's `?owner=`: a current team member's id, anything else is ignored. */
export function parseOwnerParam(value: string | null | undefined, team: readonly OwnerOption[]): string | null {
  if (!value) return null
  return team.some((t) => t.userId === value) ? value : null
}

export function showOwnerPills(team: readonly OwnerOption[]): boolean {
  return team.length >= 2
}

export function portfolios(
  rows: readonly PersonRow[],
  team: readonly OwnerOption[],
  weekCounts: Readonly<Record<string, number>>,
  today: string,
  opts: { meterOn: boolean }
): PortfolioRow[] {
  const result: PortfolioRow[] = []
  for (const member of team) {
    const mine = rows.filter((r) => r.ownerId === member.userId)
    if (mine.length === 0) continue
    const counts: Record<GroupKey, number> = { ready: 0, out_of_touch: 0, close: 0, building: 0, in_touch: 0 }
    for (const p of mine) counts[groupOf(p, today, opts)] += 1
    result.push({
      userId: member.userId,
      name: member.name,
      people: mine.length,
      touchpointsThisWeek: Object.prototype.hasOwnProperty.call(weekCounts, member.userId) ? weekCounts[member.userId] : 0,
      ready: counts.ready,
      close: counts.close,
      outOfTouch: counts.out_of_touch,
    })
  }
  return result
}
