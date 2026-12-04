/**
 * Types shared by the v2 Giving screen (design-system/vantage/pages/giving.md):
 * what the browser asks for, and what the server sends back. No logic here.
 */

import type { GivingPacing } from "@/lib/pacing/service"

/** A local calendar day, "YYYY-MM-DD". */
export type IsoDate = string

/** One part of a screen that loaded or failed on its own. Same shape as Home's. */
export type Section<T> = { ok: true; data: T } | { ok: false }

// ── All gifts ───────────────────────────────────────────────────────────────

/** Every value `donations.payment_method` may hold (the database check constraint). */
export const PAYMENT_METHODS = [
  "check",
  "credit_card",
  "debit_card",
  "ach",
  "wire",
  "bank_transfer",
  "zelle",
  "online",
  "paypal",
  "venmo",
  "daf",
  "cash",
  "other",
  "quickbooks",
] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

/** The methods the existing bulk action accepts when a person sets one by hand. */
export const SETTABLE_METHODS = ["check", "cash", "zelle", "wire", "venmo", "daf", "other"] as const
export type SettableMethod = (typeof SETTABLE_METHODS)[number]

/** "any" (no filter), "none" (the gift has none), or the option's id. */
export type OptionChoice = "any" | "none" | (string & {})

export type DatesFilter =
  | { kind: "any" }
  | { kind: "this_year" }
  | { kind: "last_year" }
  | { kind: "between"; from: IsoDate; to: IsoDate }

export type ThankedFilter = "any" | "yes" | "no"

/** The push states a person can filter by. */
export type QuickBooksFilter = "any" | "synced" | "pending" | "failed"

export type GiftSort = "date_desc" | "date_asc" | "amount_desc" | "amount_asc"

/** What the browser sends to ask for a page of gifts. Validated on the server before use. */
export interface GiftsQuery {
  /** The "Show me" box, as typed. */
  q: string
  dates: DatesFilter
  fund: OptionChoice
  campaign: OptionChoice
  category: OptionChoice
  method: PaymentMethod | "any"
  thanked: ThankedFilter
  quickbooks: QuickBooksFilter
  sort: GiftSort
}

/** A query turned into exact conditions, on the server. */
export interface ResolvedGiftsQuery {
  /** Each must be found in the giver's name. Empty when `amount` is set. */
  nameWords: string[]
  /** Set when the whole of `q` was an amount. */
  amount: number | null
  from: IsoDate | null
  to: IsoDate | null
  fund: OptionChoice
  campaign: OptionChoice
  category: OptionChoice
  method: PaymentMethod | "any"
  thanked: ThankedFilter
  quickbooks: QuickBooksFilter
  sort: GiftSort
}

export type ShortcutKey = "everything" | "not_thanked" | "no_fund" | "quickbooks_failed"

export type QuickBooksState = "failed" | "pending" | "synced" | "from_quickbooks" | "none"

export interface GiftRow {
  id: string
  donorId: string | null
  donorName: string | null
  amount: number | null
  /** The gift's date, a plain calendar day. */
  date: IsoDate | null
  /** `donations.payment_method` as stored. */
  method: string
  fundId: string | null
  fundName: string | null
  campaignId: string | null
  campaignName: string | null
  categoryId: string | null
  categoryName: string | null
  memo: string | null
  notes: string | null
  checkNumber: string | null
  /** `acknowledgment_sent_at`, exactly as the database returns it (Undo matches on it). */
  thankedAt: string | null
  thankedBy: string | null
  /** `donations.source` as stored. */
  source: string
  qbStatus: "pending" | "synced" | "failed" | null
  qbError: string | null
}

export interface GiftsPage {
  rows: GiftRow[]
  /** Gifts matching the query, in the whole organisation. */
  total: number
  /** The page actually returned (0-based); clamped when the one asked for is past the end. */
  page: number
}

export interface GivingOption {
  id: string
  name: string
}

/** Loaded once per visit: what both tabs need before anything else. */
export interface GivingShell {
  funds: GivingOption[]
  campaigns: GivingOption[]
  categories: GivingOption[]
  /** Connected to QuickBooks, or some gift has a push status. */
  showQuickBooks: boolean
  /** Gifts whose push to QuickBooks failed. */
  failedPushes: number
  /** The organisation's earliest gift date; null when it has no dated gift. */
  firstGiftDate: IsoDate | null
  /** 1–12. */
  fiscalYearStartMonth: number
  /** Today in the viewer's time zone, as the server worked it out. */
  today: IsoDate
  /** The viewer's own name, for "Thanked by". Empty when unknown. */
  viewerName: string
}

/** What the tab remembers for the browser tab. */
export interface GivingListState {
  tab: GivingTab
  query: GiftsQuery
  page: number
  year: TrendsYear
}

export type GivingTab = "gifts" | "trends"

// ── Trends ──────────────────────────────────────────────────────────────────

/** "this" for the fiscal year so far, or the start year of an earlier fiscal year. */
export type TrendsYear = "this" | number

export interface TrendsPeriod {
  year: TrendsYear
  /** True for "this": the year is still running and comparisons are "to the same date". */
  current: boolean
  /** Start year of the fiscal year shown. */
  fiscalYear: number
  /** The period shown: the fiscal year's first day to `asOf`. */
  start: IsoDate
  /** Today for "this"; the fiscal year's last day for an earlier year. */
  asOf: IsoDate
  /** The period it is compared with: last fiscal year's first day to the same day a year earlier. */
  lastStart: IsoDate
  lastEnd: IsoDate
  /** How many of the fiscal year's twelve months are finished on `asOf` (0–12). */
  finishedMonths: number
  /** "2026" or "FY 2026–27", for this year, last year and two years ago. */
  labels: { thisYear: string; lastYear: string; twoYearsAgo: string }
}

/** A measure now and in the period it is compared with. */
export interface Pair {
  value: number
  previous: number
}

export interface TrendsPacing {
  /** From `loadGivingPacing`, called with `asOf` as its "today". */
  pacing: GivingPacing
  /** Raised two fiscal years ago up to the same day. */
  twoYearsAgoToDate: number
}

export interface MethodTotal {
  /** `donations.payment_method` as stored. */
  method: string
  total: number
  gifts: number
}

export interface FundTotal {
  /** Null for gifts with no fund. */
  fundId: string | null
  name: string | null
  total: number
  gifts: number
}

export interface MonthlyGivers extends Pair {
  /** First day of the three months counted, oldest first. */
  months: [IsoDate, IsoDate, IsoDate]
}

/**
 * Everything the Trends tab shows for one period. Sections load separately.
 * `null` for a section means its database function is not installed yet: the
 * section is left out quietly instead of showing an error.
 */
export interface TrendsData {
  period: TrendsPeriod
  /** False when the organisation has no gift at all. */
  hasGifts: boolean
  pacing: Section<TrendsPacing>
  newDonors: Section<Pair> | null
  monthlyGivers: Section<MonthlyGivers> | null
  byMethod: Section<MethodTotal[]> | null
  byFund: Section<FundTotal[]> | null
}
