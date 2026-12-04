/**
 * The "Show me" query of the All gifts tab: parsing what the browser sends,
 * turning it into exact conditions, shortcuts and the removable chips. Pure.
 */

import { fiscalYearOf, fiscalYearRange } from "@/lib/fiscal-year"

import { methodLabel } from "./methods"
import { quickBooksWords } from "./quickbooks-state"
import {
  PAYMENT_METHODS,
  type DatesFilter,
  type GiftSort,
  type GiftsQuery,
  type GivingOption,
  type IsoDate,
  type OptionChoice,
  type PaymentMethod,
  type QuickBooksFilter,
  type ResolvedGiftsQuery,
  type ShortcutKey,
  type ThankedFilter,
} from "./types"

const MAX_Q = 100
const MAX_WORDS = 8

export const DEFAULT_QUERY: GiftsQuery = {
  q: "",
  dates: { kind: "any" },
  fund: "any",
  campaign: "any",
  category: "any",
  method: "any",
  thanked: "any",
  quickbooks: "any",
  sort: "date_desc",
}

// ── Parsing ─────────────────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DAY = /^\d{4}-\d{2}-\d{2}$/
const THANKED: readonly ThankedFilter[] = ["any", "yes", "no"]
const QUICKBOOKS: readonly QuickBooksFilter[] = ["any", "synced", "pending", "failed"]
const SORTS: readonly GiftSort[] = ["date_desc", "date_asc", "amount_desc", "amount_asc"]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return allowed.find((a) => a === value) ?? fallback
}

function optionChoice(value: unknown): OptionChoice {
  if (typeof value === "string" && (value === "any" || value === "none" || UUID.test(value))) return value
  return "any"
}

/** A real calendar day written YYYY-MM-DD (so not 2026-02-30). */
function isRealDay(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !DAY.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

function parseDates(value: unknown): DatesFilter {
  if (!isRecord(value)) return { kind: "any" }
  if (value.kind === "this_year") return { kind: "this_year" }
  if (value.kind === "last_year") return { kind: "last_year" }
  if (value.kind === "between" && isRealDay(value.from) && isRealDay(value.to)) {
    return value.from <= value.to
      ? { kind: "between", from: value.from, to: value.to }
      : { kind: "between", from: value.to, to: value.from }
  }
  return { kind: "any" }
}

/** Turns any untrusted value into a valid query, field by field. */
export function parseQuery(raw: unknown): GiftsQuery {
  if (!isRecord(raw)) return { ...DEFAULT_QUERY, dates: { kind: "any" } }
  const method: PaymentMethod | "any" = PAYMENT_METHODS.find((m) => m === raw.method) ?? "any"
  return {
    q: typeof raw.q === "string" ? raw.q.trimStart().slice(0, MAX_Q) : "",
    dates: parseDates(raw.dates),
    fund: optionChoice(raw.fund),
    campaign: optionChoice(raw.campaign),
    category: optionChoice(raw.category),
    method,
    thanked: pick(THANKED, raw.thanked, "any"),
    quickbooks: pick(QUICKBOOKS, raw.quickbooks, "any"),
    sort: pick(SORTS, raw.sort, "date_desc"),
  }
}

const AMOUNT = /^\$?(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/

/** The whole text as an amount ("500", "$1,000", "250.50"), or null. */
export function parseAmount(text: string): number | null {
  const t = text.trim()
  if (!AMOUNT.test(t)) return null
  const n = Number(t.replace(/[$,]/g, ""))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Words to find in a giver's name: cleaned of LIKE characters, two letters or more, at most eight. */
export function nameWords(text: string): string[] {
  return text
    .split(/\s+/)
    .map((w) => w.replace(/[%_\\*(),"]/g, "").toLowerCase())
    .filter((w) => w.length >= 2)
    .slice(0, MAX_WORDS)
}

/** `%word%` for a word already cleaned by `nameWords`. */
export function likePattern(word: string): string {
  return `%${word}%`
}

function startMonthOf(value: number): number {
  return Number.isInteger(value) && value >= 1 && value <= 12 ? value : 1
}

export function resolveQuery(
  query: GiftsQuery,
  ctx: { today: IsoDate; fiscalYearStartMonth: number }
): ResolvedGiftsQuery {
  const amount = parseAmount(query.q)
  const start = startMonthOf(ctx.fiscalYearStartMonth)
  const fy = fiscalYearOf(new Date(`${ctx.today}T00:00:00Z`), start)
  let from: IsoDate | null = null
  let to: IsoDate | null = null
  switch (query.dates.kind) {
    case "this_year": {
      const r = fiscalYearRange(fy, start)
      from = r.start
      to = r.end
      break
    }
    case "last_year": {
      const r = fiscalYearRange(fy - 1, start)
      from = r.start
      to = r.end
      break
    }
    case "between":
      from = query.dates.from
      to = query.dates.to
      break
    case "any":
      break
  }
  return {
    nameWords: amount === null ? nameWords(query.q) : [],
    amount,
    from,
    to,
    fund: query.fund,
    campaign: query.campaign,
    category: query.category,
    method: query.method,
    thanked: query.thanked,
    quickbooks: query.quickbooks,
    sort: query.sort,
  }
}

// ── Shortcuts ───────────────────────────────────────────────────────────────

export const SHORTCUTS: readonly ShortcutKey[] = ["everything", "not_thanked", "no_fund", "quickbooks_failed"]

export const SHORTCUT_LABELS: Record<ShortcutKey, string> = {
  everything: "Everything",
  not_thanked: "Not thanked yet",
  no_fund: "No fund yet",
  quickbooks_failed: "Didn't reach QuickBooks",
}

/** The query with every filter off; the words and the sort are kept. */
function withoutFilters(query: GiftsQuery): GiftsQuery {
  return { ...DEFAULT_QUERY, dates: { kind: "any" }, q: query.q, sort: query.sort }
}

export function applyShortcut(query: GiftsQuery, key: ShortcutKey): GiftsQuery {
  const base = withoutFilters(query)
  switch (key) {
    case "everything":
      return { ...base, q: "" }
    case "not_thanked":
      return { ...base, thanked: "no" }
    case "no_fund":
      return { ...base, fund: "none" }
    case "quickbooks_failed":
      return { ...base, quickbooks: "failed" }
  }
}

/** The shortcut whose preset the filters equal exactly (words and sort aside), or null. */
export function shortcutOf(query: GiftsQuery): ShortcutKey | null {
  return SHORTCUTS.find((key) => filtersEqual(query, applyShortcut(query, key))) ?? null
}

// ── Chips ───────────────────────────────────────────────────────────────────

export type FilterKey = "dates" | "fund" | "campaign" | "category" | "method" | "thanked" | "quickbooks"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function dayParts(day: IsoDate): { year: number; month: number; date: number } {
  const [year, month, date] = day.split("-").map(Number)
  return { year, month, date }
}

function rangeLabel(from: IsoDate, to: IsoDate): string {
  const a = dayParts(from)
  const b = dayParts(to)
  const left = `${MONTHS[a.month - 1]} ${a.date}`
  const right = `${MONTHS[b.month - 1]} ${b.date}, ${b.year}`
  return a.year === b.year ? `${left} – ${right}` : `${left}, ${a.year} – ${right}`
}

function optionLabel(prefix: string, none: string, choice: OptionChoice, options: GivingOption[]): string {
  if (choice === "none") return `${prefix}: ${none}`
  const found = options.find((o) => o.id.toLowerCase() === choice.toLowerCase())
  return `${prefix}: ${found ? found.name : "no longer exists"}`
}

export function activeFilters(
  query: GiftsQuery,
  names: {
    funds: GivingOption[]
    campaigns: GivingOption[]
    categories: GivingOption[]
    fiscalYearStartMonth: number
    today: IsoDate
  }
): { key: FilterKey; label: string }[] {
  const out: { key: FilterKey; label: string }[] = []
  const fiscal = startMonthOf(names.fiscalYearStartMonth) !== 1
  switch (query.dates.kind) {
    case "this_year":
      out.push({ key: "dates", label: fiscal ? "This fiscal year" : "This year" })
      break
    case "last_year":
      out.push({ key: "dates", label: fiscal ? "Last fiscal year" : "Last year" })
      break
    case "between":
      out.push({ key: "dates", label: rangeLabel(query.dates.from, query.dates.to) })
      break
    case "any":
      break
  }
  if (query.fund !== "any") {
    out.push({ key: "fund", label: optionLabel("Fund", "No fund yet", query.fund, names.funds) })
  }
  if (query.campaign !== "any") {
    out.push({ key: "campaign", label: optionLabel("Campaign", "No campaign", query.campaign, names.campaigns) })
  }
  if (query.category !== "any") {
    out.push({ key: "category", label: optionLabel("Category", "No category", query.category, names.categories) })
  }
  if (query.method !== "any") out.push({ key: "method", label: `Given by: ${methodLabel(query.method)}` })
  if (query.thanked !== "any") {
    out.push({ key: "thanked", label: query.thanked === "yes" ? "Thanked" : "Not thanked yet" })
  }
  if (query.quickbooks !== "any") out.push({ key: "quickbooks", label: quickBooksWords(query.quickbooks) })
  return out
}

export function clearFilter(query: GiftsQuery, key: FilterKey): GiftsQuery {
  switch (key) {
    case "dates":
      return { ...query, dates: { kind: "any" } }
    case "fund":
      return { ...query, fund: "any" }
    case "campaign":
      return { ...query, campaign: "any" }
    case "category":
      return { ...query, category: "any" }
    case "method":
      return { ...query, method: "any" }
    case "thanked":
      return { ...query, thanked: "any" }
    case "quickbooks":
      return { ...query, quickbooks: "any" }
  }
}

// ── Equality ────────────────────────────────────────────────────────────────

function datesEqual(a: DatesFilter, b: DatesFilter): boolean {
  if (a.kind !== b.kind) return false
  if (a.kind === "between" && b.kind === "between") return a.from === b.from && a.to === b.to
  return true
}

/** Every filter equal; the words and the sort are not compared. */
function filtersEqual(a: GiftsQuery, b: GiftsQuery): boolean {
  return (
    datesEqual(a.dates, b.dates) &&
    a.fund === b.fund &&
    a.campaign === b.campaign &&
    a.category === b.category &&
    a.method === b.method &&
    a.thanked === b.thanked &&
    a.quickbooks === b.quickbooks
  )
}

export function queriesEqual(a: GiftsQuery, b: GiftsQuery): boolean {
  return a.q === b.q && a.sort === b.sort && filtersEqual(a, b)
}
