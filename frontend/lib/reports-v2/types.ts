/**
 * v2 Reports: the shared shapes. Spec: design-system/vantage/pages/reports-v2.md.
 *
 * A report is a list of people chosen by up to twelve conditions. Conditions
 * are what Scout answers a question with, what the conditions window edits and
 * what a saved report stores. They compile to the shared engine's filter rows
 * (lib/reports/filter-schema.ts) plus a few checks the engine cannot do.
 */

import type { FieldCondition, FieldDef } from "./fields"

/** A local calendar day, YYYY-MM-DD. */
export type IsoDate = string

// ── Periods ──────────────────────────────────────────────────────────────

export const PERIOD_PRESETS = [
  "this_year",
  "last_year",
  "this_month",
  "last_month",
  "last_12_months",
  "last_year_end",
  "this_fiscal_year",
  "last_fiscal_year",
] as const
export type PeriodPreset = (typeof PERIOD_PRESETS)[number]

/** A named period moves with the calendar; fixed dates do not. Both ends inclusive. */
export type Period = { preset: PeriodPreset } | { from: IsoDate; to: IsoDate }

/** What a named period needs to become dates. */
export type Clock = {
  /** Today in the viewer's time zone. */
  today: IsoDate
  /** 1 to 12. */
  fiscalYearStartMonth: number
}

// ── Conditions ───────────────────────────────────────────────────────────

export const AMOUNT_OPS = ["gte", "gt", "lte", "lt", "eq", "between"] as const
export type AmountOp = (typeof AMOUNT_OPS)[number]

/** `amount2` is required with "between" (inclusive on both ends) and ignored otherwise. */
export type AmountTest = { op: AmountOp; amount: number; amount2?: number }

/** In a period, or strictly before / after one day. */
export type DateTest = { when: "in"; period: Period } | { when: "before" | "after"; date: IsoDate }

export const LIFECYCLES = ["New", "Active", "Lapsed", "Lost"] as const
export type Lifecycle = (typeof LIFECYCLES)[number]

/**
 * The ways of paying a report may name: the values the gifts table holds
 * (lib/giving/methods.ts), without "quickbooks", which means none was recorded.
 */
export const PAY_METHODS = [
  "check",
  "cash",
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
  "other",
] as const

/** Stored for a donor nobody looks after. */
export const NO_OWNER = "none"

export type Condition =
  /** A gift dated inside the period; `total` also tests the sum of those gifts (net of refunds). */
  | { kind: "gave"; period: Period; total?: { op: "gte" | "gt"; amount: number } }
  | { kind: "no_gift"; period: Period }
  | ({ kind: "lifetime" } & AmountTest)
  | ({ kind: "last_gift_amount" } & AmountTest)
  | ({ kind: "last_gift_date" } & DateTest)
  | ({ kind: "first_gift" } & DateTest)
  | ({ kind: "gift_count" } & AmountTest)
  | { kind: "city"; match: "contains" | "is"; text: string }
  | { kind: "state"; code: string }
  | { kind: "zip"; text: string }
  | { kind: "paid_by"; method: string }
  /** Any of these tags. */
  | { kind: "tagged"; tagIds: string[] }
  | { kind: "lifecycle"; status: Lifecycle }
  /** A team member's user id, or NO_OWNER. */
  | { kind: "owner"; who: string }
  | { kind: "monthly_missed" }
  /** One of the organisation's own fields (lib/reports-v2/fields.ts). At most one per field. */
  | FieldCondition

export type ConditionKind = Condition["kind"]

/** Kinds that may appear only once in a report. */
export const SINGLE_KINDS: readonly ConditionKind[] = [
  "city",
  "state",
  "zip",
  "paid_by",
  "tagged",
  "gift_count",
  "first_gift",
  "lifecycle",
  "owner",
  "monthly_missed",
]

export const MAX_CONDITIONS = 12

export type Criteria = { conditions: Condition[] }

// ── Compiling for the engine ─────────────────────────────────────────────

/** One row of the shared engine's filter list. */
export type EngineFilter = {
  field: string
  operator: string
  value: string | number | string[]
  value2?: string | number
}

/** A resolved window whose gifts must be read: for the "Gave" column and for a `total` test. */
export type GiftWindow = {
  from: IsoDate
  to: IsoDate
  total?: { op: "gte" | "gt"; amount: number }
}

export type Compiled = {
  /** Checked against `filtersArraySchema` before it reaches the engine. */
  filters: EngineFilter[]
  /** One per "gave" condition, in order. The first one is the list's "Gave" column. */
  windows: GiftWindow[]
  /** A user id, NO_OWNER, or null for no owner test. */
  owner: string | null
  monthlyMissed: boolean
  /**
   * True when something narrows after the engine's 5,000-row cut (gift count,
   * first gift, a window total, an owner, monthly givers), so a larger
   * organisation's count could be short.
   */
  narrowsLate: boolean
  /** Field conditions, in order: checked after the engine's cut, so each sets `narrowsLate`. */
  fields: FieldCondition[]
}

// ── Stored reports ───────────────────────────────────────────────────────

export type Visibility = "private" | "shared" | "specific"

/** What the list query reads of one `saved_reports` row. Never the stored table. */
export type StoredReport = {
  id: string
  title: string
  type: string | null
  createdAt: string
  createdBy: string | null
  visibility: Visibility
  folderId: string | null
  /** `filter_criteria->>'reportSource'` */
  source: string | null
  /** `filter_criteria->'filters'`, as stored. */
  filters: unknown
  /** `filter_criteria->'v2'`, as stored. */
  v2: unknown
  /** `filter_criteria->'selectedColumns'`, as stored. */
  selectedColumns: unknown
  /**
   * `filter_criteria->'listColumns'`, as stored: the columns a list shows on
   * Donors (lib/catalogue). Not the export columns above, which v1 and the
   * phone app read.
   */
  listColumns: unknown
}

/**
 * What a stored report turns out to be: "live" has conditions and is run again
 * each time; "copy" is a stored table (an upload, a saved ready-made result, a
 * map selection, an older report); "list" is a v1 donor-list or route report,
 * which the existing report route rebuilds itself.
 */
export type ReportKind = { kind: "live"; criteria: Criteria } | { kind: "copy" } | { kind: "list" }

export type ReportListItem = {
  id: string
  title: string
  createdAt: string
  /** Null when no maker is on record. */
  madeBy: { userId: string; name: string | null } | null
  mine: boolean
  /** The viewer may rename, share, delete and save changes (the maker, or anyone when there is no maker). */
  canManage: boolean
  visibility: Visibility
  /** For "specific": how many people it is shared with. */
  sharedWithCount: number
  sharedWith: string[]
  folderId: string | null
  kind: ReportKind["kind"]
}

export type Teammate = { userId: string; name: string }
export type TagOption = { id: string; name: string }
export type FolderOption = { id: string; name: string }

/** Everything the page needs before a question is asked. */
export type ReportsHome = {
  viewerId: string
  /** Today in the viewer's time zone. */
  today: IsoDate
  /** False when the reports themselves could not be read: `saved` and `shared` are then empty. */
  listsOk: boolean
  /** Reports the viewer made, or that have no maker on record. */
  saved: ReportListItem[]
  /** Reports made by someone else that the viewer can see. */
  shared: ReportListItem[]
  folders: FolderOption[]
  /** The whole team, the viewer included. */
  team: Teammate[]
  teamSize: number
  tags: TagOption[]
  fiscalYearStartMonth: number
  features: { touchpointMeter: boolean }
  /** The organisation's own fields, in their own order. */
  fields: FieldDef[]
}

// ── Answers ──────────────────────────────────────────────────────────────

export type ReportRow = {
  id: string
  name: string
  city: string | null
  state: string | null
  lastGiftDate: IsoDate | null
  lastGiftAmount: number | null
  /** A user id, or null. */
  ownerId: string | null
  /** Sum of gifts in the first window; null when the report has no "gave" condition. */
  windowTotal: number | null
  ready: boolean
}

export type Answer = {
  criteria: Criteria
  rows: ReportRow[]
  /** The first window, resolved, or null. */
  window: { from: IsoDate; to: IsoDate } | null
  /** Sum of `windowTotal` over the rows; null without a window. */
  total: number | null
  /** See `Compiled.narrowsLate`: true only when the organisation is over the engine's cap. */
  mayBeIncomplete: boolean
  today: IsoDate
}

export type SortKey = "name" | "window" | "lastGift"
export type Sort = { key: SortKey; dir: "asc" | "desc" }

/** Names the sentences need. */
export type Lookups = {
  viewerId: string
  team: Teammate[]
  tags: TagOption[]
  clock: Clock
  /** The organisation's own fields, for field conditions' words. */
  fields: readonly FieldDef[]
}

// ── Asking ───────────────────────────────────────────────────────────────

/** What the question pipeline concludes. */
export type AskOutcome =
  | { kind: "list"; criteria: Criteria }
  | { kind: "not_a_list"; aboutCampaign: boolean }
  | { kind: "unclear" }

// ── Fixed copies ─────────────────────────────────────────────────────────

/** A stored table shown as it is. */
export type FixedCopy = {
  headers: string[]
  rows: string[][]
}

// ── Export ───────────────────────────────────────────────────────────────

/** Ids from `REPORT_COLUMN_CONFIG` (lib/reports/run-filter-query.ts). */
export type ExportColumns = string[]

/**
 * The columns an export can hold, in the engine's order, with the engine's labels.
 * A copy, so the export window does not pull the engine (and the database client it
 * imports) into the browser; `types.test.ts` keeps it equal to `REPORT_COLUMN_CONFIG`.
 */
export const EXPORT_COLUMNS: ReadonlyArray<{ id: string; label: string }> = [
  { id: "first_name", label: "First Name" },
  { id: "last_name", label: "Last Name" },
  { id: "display_name", label: "Display Name" },
  { id: "email", label: "Email" },
  { id: "phone", label: "Phone" },
  { id: "street_address", label: "Street Address" },
  { id: "city", label: "City" },
  { id: "state", label: "State" },
  { id: "zip", label: "Zip" },
  { id: "mailing_street", label: "Mailing Street" },
  { id: "mailing_city", label: "Mailing City" },
  { id: "mailing_state", label: "Mailing State" },
  { id: "mailing_zip", label: "Mailing Zip" },
  { id: "lifetime_value", label: "Donation Amount" },
  { id: "donation_date", label: "Donation Date" },
  { id: "last_gift_date", label: "Last Donation Date" },
  { id: "last_gift_amount", label: "Last Donation Amount" },
]

export const DEFAULT_EXPORT_COLUMNS: ExportColumns = [
  "first_name",
  "last_name",
  "email",
  "street_address",
  "city",
  "state",
  "zip",
  "lifetime_value",
  "last_gift_date",
  "last_gift_amount",
]

// ── Action results ───────────────────────────────────────────────────────

export type Refusal = "unauthorized" | "disabled" | "error"

export type Result<T, Extra extends string = never> =
  | { ok: true; data: T }
  | { ok: false; reason: Refusal | Extra }

/** A report that is not live is read by the page from the existing `GET /api/reports/[id]`. */
export type OpenedReport =
  | { item: ReportListItem; kind: "live"; answer: Answer; exportColumns: ExportColumns }
  | { item: ReportListItem; kind: "copy" | "list" }

export type AskResult =
  | { kind: "list"; answer: Answer }
  | { kind: "not_a_list"; aboutCampaign: boolean }
  | { kind: "unclear" }

/**
 * Why a question was not answered: "invalid" (empty or too long), "busy" (too
 * many questions this minute), "limit" (the plan's monthly Scout allowance is
 * used up), "unavailable" (the names could not be hidden, or the model did not
 * answer; nothing was sent, or nothing came back).
 */
export type AskRefusal = "invalid" | "busy" | "limit" | "unavailable"

/** A table ready to download: header labels and text cells. */
export type ExportTable = { headers: string[]; rows: string[][] }

// ── The actions (app/actions/reports-v2.ts) ──────────────────────────────

export type ReportsV2Actions = {
  getReportsV2(input: { timeZone: string }): Promise<Result<ReportsHome>>
  runReportV2(input: { criteria: unknown; timeZone: string }): Promise<Result<Answer, "invalid">>
  openReportV2(input: { reportId: string; timeZone: string }): Promise<Result<OpenedReport, "not_found">>
  askReportV2(input: { question: string; timeZone: string }): Promise<Result<AskResult, AskRefusal>>
  /** `reportId`: the saved report being exported, if any. Only a saved list may have no conditions. */
  exportReportV2(input: {
    criteria: unknown
    columns: string[]
    timeZone: string
    reportId?: string
  }): Promise<Result<ExportTable, "invalid">>
  /**
   * A new report, private to its maker. With `listColumns` it is a list for
   * Donors, and may then have no conditions (everyone).
   */
  saveReportV2(input: {
    criteria: unknown
    title: string
    timeZone: string
    listColumns?: unknown
  }): Promise<Result<ReportListItem, "invalid">>
  /**
   * Maker only. Also how a saved report remembers its export columns. Without
   * `listColumns` the stored ones are written back as they are.
   */
  updateReportCriteriaV2(input: {
    reportId: string
    criteria: unknown
    exportColumns?: string[]
    timeZone: string
    listColumns?: unknown
  }): Promise<Result<ReportListItem, "invalid" | "not_found" | "forbidden">>
}
