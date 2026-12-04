/** Words for how a gift was given and where it came from. Pure. */

import type { MethodTotal, SettableMethod } from "./types"

const METHOD_LABELS: Record<string, string> = {
  check: "Check",
  credit_card: "Credit card",
  debit_card: "Debit card",
  ach: "ACH",
  wire: "Wire",
  bank_transfer: "Bank transfer",
  zelle: "Zelle",
  online: "Online",
  paypal: "PayPal",
  venmo: "Venmo",
  daf: "Donor-advised fund",
  cash: "Cash",
  other: "Other",
  quickbooks: "QuickBooks (no method recorded)",
}

/** "gift_card" -> "Gift card". */
function sentenceCase(text: string): string {
  const spaced = text.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase()
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

function known<T>(table: Record<string, T>, key: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, key) ? table[key] : undefined
}

export function methodLabel(method: string | null | undefined): string {
  const key = (method ?? "").trim()
  if (key === "") return "Other"
  return known(METHOD_LABELS, key) ?? sentenceCase(key)
}

export type MethodGroupKey = "checks" | "cards" | "bank" | "online" | "daf" | "cash" | "other"

/** The fixed order of the groups; also breaks ties between equal totals. */
const GROUP_ORDER: readonly MethodGroupKey[] = ["checks", "cards", "bank", "online", "daf", "cash", "other"]

export const METHOD_GROUP_LABELS: Record<MethodGroupKey, string> = {
  checks: "Checks",
  cards: "Cards",
  bank: "Bank transfers",
  online: "Online",
  daf: "Donor-advised funds",
  cash: "Cash",
  other: "Other",
}

const METHOD_GROUPS: Record<string, MethodGroupKey> = {
  check: "checks",
  credit_card: "cards",
  debit_card: "cards",
  ach: "bank",
  wire: "bank",
  bank_transfer: "bank",
  zelle: "bank",
  online: "online",
  paypal: "online",
  venmo: "online",
  daf: "daf",
  cash: "cash",
  other: "other",
  quickbooks: "other",
}

export function methodGroup(method: string): MethodGroupKey {
  return known(METHOD_GROUPS, method) ?? "other"
}

/** One bar of a ruled breakdown. `share` is against the largest row, 0 to 1. */
export interface BreakdownRow {
  key: string
  label: string
  total: number
  gifts: number
  share: number
}

/** Bar size against the largest row; 0 when that row is not above zero. */
export function shareOf(total: number, largest: number): number {
  if (!(largest > 0)) return 0
  return Math.min(1, Math.max(0, total / largest))
}

export function groupMethodTotals(rows: MethodTotal[]): BreakdownRow[] {
  const sums = new Map<MethodGroupKey, { total: number; gifts: number }>()
  for (const row of rows) {
    const key = methodGroup(row.method)
    const entry = sums.get(key) ?? { total: 0, gifts: 0 }
    entry.total += row.total
    entry.gifts += row.gifts
    sums.set(key, entry)
  }
  const grouped = GROUP_ORDER.filter((k) => (sums.get(k)?.gifts ?? 0) > 0).map((key) => {
    const s = sums.get(key) ?? { total: 0, gifts: 0 }
    return { key, label: METHOD_GROUP_LABELS[key], total: s.total, gifts: s.gifts }
  })
  // Array.prototype.sort is stable, so equal totals keep the fixed group order.
  grouped.sort((a, b) => b.total - a.total)
  const largest = grouped.length > 0 ? grouped[0].total : 0
  return grouped.map((g) => ({ ...g, share: shareOf(g.total, largest) }))
}

const SOURCE_LABELS: Record<string, string> = {
  quickbooks: "QuickBooks",
  manual: "Entered by hand",
  csv_import: "Spreadsheet import",
  voice: "Voice entry",
  sample: "Sample data",
}

export function sourceLabel(source: string | null | undefined): string {
  const key = (source ?? "").trim()
  if (key === "") return "Not recorded"
  return known(SOURCE_LABELS, key) ?? sentenceCase(key)
}

/** The choices in "Change how it was given", in the spec's order. */
export const SETTABLE_METHOD_OPTIONS: { value: SettableMethod; label: string }[] = [
  { value: "check", label: "Check" },
  { value: "cash", label: "Cash" },
  { value: "zelle", label: "Zelle" },
  { value: "wire", label: "Wire" },
  { value: "venmo", label: "Venmo" },
  { value: "daf", label: "Donor-advised fund" },
  { value: "other", label: "Other" },
]
