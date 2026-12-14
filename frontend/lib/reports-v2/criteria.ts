/**
 * v2 Reports: everything about conditions that needs no database.
 * Periods become dates, conditions are validated and compiled to the shared
 * engine's filter rows (lib/reports/filter-schema.ts), and filters stored by
 * v1's builder or Scout's chat tool are read back as conditions.
 * Spec: design-system/vantage/pages/reports-v2.md.
 */

import { z } from "zod"

import { MAX_COLUMNS } from "@/lib/catalogue/parts"
import { fiscalYearOf, fiscalYearRange } from "@/lib/fiscal-year"
import { addDays, addMonths } from "@/lib/home/week"
import { filtersArraySchema } from "@/lib/reports/filter-schema"

import { defaultFieldTest, fieldProblem, type FieldCondition, type FieldDef, type FieldTest } from "./fields"
import {
  AMOUNT_OPS,
  LIFECYCLES,
  MAX_CONDITIONS,
  NO_OWNER,
  PERIOD_PRESETS,
  SINGLE_KINDS,
  type AmountTest,
  type Clock,
  type Compiled,
  type Condition,
  type ConditionKind,
  type Criteria,
  type DateTest,
  type EngineFilter,
  type GiftWindow,
  type IsoDate,
  type Period,
  type PeriodPreset,
  type ReportKind,
  type StoredReport,
  type Visibility,
} from "./types"

// ── Dates ────────────────────────────────────────────────────────────────

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** A real calendar day written YYYY-MM-DD (rejects 2026-02-30). */
function isRealDate(value: unknown): value is IsoDate {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return false
  const [y, m, d] = value.split("-").map(Number)
  const date = new Date(Date.UTC(y, m - 1, d, 12))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

// ── Periods ──────────────────────────────────────────────────────────────

function fiscalMonth(clock: Clock): number {
  const m = clock.fiscalYearStartMonth
  return Number.isInteger(m) && m >= 1 && m <= 12 ? m : 1
}

/** A period as two inclusive dates, worked out from `clock.today` only. */
export function resolvePeriod(period: Period, clock: Clock): { from: IsoDate; to: IsoDate } {
  if (!("preset" in period)) return { from: period.from, to: period.to }

  const today = clock.today
  const year = Number(today.slice(0, 4))
  const monthStart = `${today.slice(0, 7)}-01`

  switch (period.preset) {
    case "this_year":
      return { from: `${today.slice(0, 4)}-01-01`, to: today }
    case "last_year":
      return { from: `${year - 1}-01-01`, to: `${year - 1}-12-31` }
    case "this_month":
      return { from: monthStart, to: today }
    case "last_month": {
      const to = addDays(monthStart, -1)
      return { from: `${to.slice(0, 7)}-01`, to }
    }
    case "last_12_months":
      return { from: addDays(addMonths(today, -12), 1), to: today }
    case "last_year_end":
      return { from: `${year - 1}-10-01`, to: `${year - 1}-12-31` }
    case "this_fiscal_year": {
      const start = fiscalMonth(clock)
      const fy = fiscalYearOf(new Date(`${today}T12:00:00Z`), start)
      return { from: fiscalYearRange(fy, start).start, to: today }
    }
    case "last_fiscal_year": {
      const start = fiscalMonth(clock)
      const fy = fiscalYearOf(new Date(`${today}T12:00:00Z`), start)
      const r = fiscalYearRange(fy - 1, start)
      return { from: r.start, to: r.end }
    }
  }
}

/** The presets a period picker offers; the fiscal two only when the fiscal year is not the calendar year. */
export function periodChoices(fiscalYearStartMonth: number): PeriodPreset[] {
  return PERIOD_PRESETS.filter(
    (p) => fiscalYearStartMonth !== 1 || (p !== "this_fiscal_year" && p !== "last_fiscal_year")
  )
}

// ── Validation ───────────────────────────────────────────────────────────

const isoDateSchema = z.string().refine(isRealDate, "not a real YYYY-MM-DD day")

const periodSchema = z.union([
  z.object({ preset: z.enum(PERIOD_PRESETS) }),
  z.object({ from: isoDateSchema, to: isoDateSchema }).refine((p) => p.from <= p.to, "from is after to"),
])

const amountSchema = z.number().finite().min(0)
const countSchema = z.number().finite().int().min(0)

const amountFields = {
  op: z.enum(AMOUNT_OPS),
  amount: amountSchema,
  amount2: amountSchema.optional(),
}
const countFields = {
  op: z.enum(AMOUNT_OPS),
  amount: countSchema,
  amount2: countSchema.optional(),
}

function dateTest<K extends "last_gift_date" | "first_gift">(kind: K) {
  return [
    z.object({ kind: z.literal(kind), when: z.literal("in"), period: periodSchema }),
    z.object({ kind: z.literal(kind), when: z.enum(["before", "after"]), date: isoDateSchema }),
  ] as const
}

/**
 * A test on one of the organisation's own fields (lib/reports-v2/fields.ts). Numbers are finite (a
 * new row's NaN never parses), dates are real YYYY-MM-DD days, text is 1 to 100 characters and
 * choices 1 to 30 of 1 to 60 characters, all after trimming. Whether the field exists, is the
 * organisation's and is of this kind is checked by the server against its definitions.
 */
const fieldTestSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), op: z.enum(["contains", "is"]), text: z.string().trim().min(1).max(100) }),
  z.object({
    type: z.literal("number"),
    op: z.enum(["eq", "gte", "lte", "between"]),
    value: z.number().finite(),
    value2: z.number().finite().optional(),
  }),
  z.object({
    type: z.literal("date"),
    op: z.enum(["on", "on_or_after", "on_or_before", "between"]),
    date: isoDateSchema,
    date2: isoDateSchema.optional(),
  }),
  z.object({
    type: z.literal("choice"),
    op: z.enum(["one_of", "not_one_of"]),
    choices: z.array(z.string().trim().min(1).max(60)).min(1).max(30),
  }),
  z.object({ type: z.literal("any"), op: z.enum(["filled", "empty"]) }),
])

const conditionSchema = z.union([
  z.object({
    kind: z.literal("gave"),
    period: periodSchema,
    total: z.object({ op: z.enum(["gte", "gt"]), amount: amountSchema }).optional(),
  }),
  z.object({ kind: z.literal("no_gift"), period: periodSchema }),
  z.object({ kind: z.literal("lifetime"), ...amountFields }),
  z.object({ kind: z.literal("last_gift_amount"), ...amountFields }),
  ...dateTest("last_gift_date"),
  ...dateTest("first_gift"),
  z.object({ kind: z.literal("gift_count"), ...countFields }),
  z.object({ kind: z.literal("city"), match: z.enum(["contains", "is"]), text: z.string().trim().min(1).max(100) }),
  z.object({
    kind: z.literal("state"),
    code: z
      .string()
      .regex(/^[A-Za-z]{2}$/)
      .transform((s) => s.toUpperCase()),
  }),
  z.object({ kind: z.literal("zip"), text: z.string().trim().min(1).max(100) }),
  z.object({ kind: z.literal("paid_by"), method: z.string().trim().toLowerCase().min(1).max(40) }),
  z.object({
    kind: z.literal("tagged"),
    tagIds: z
      .array(z.string().uuid())
      .min(1)
      .max(50)
      .transform((ids) => [...new Set(ids)]),
  }),
  z.object({ kind: z.literal("lifecycle"), status: z.enum(LIFECYCLES) }),
  z.object({ kind: z.literal("owner"), who: z.union([z.literal(NO_OWNER), z.string().uuid()]) }),
  z.object({ kind: z.literal("monthly_missed") }),
  z.object({ kind: z.literal("field"), fieldId: z.string().uuid(), test: fieldTestSchema }),
])

/** "Ignored otherwise": drop a stray `amount2` unless the test is "between". */
function withoutStrayAmount2<T extends AmountTest>(c: T): T {
  if (c.op === "between" || c.amount2 === undefined) return c
  const copy = { ...c }
  delete copy.amount2
  return copy
}

/** A field test without a stray second value (unless "between") or a repeated choice. */
function normaliseFieldTest(t: FieldTest): FieldTest {
  if (t.type === "number" && t.op !== "between" && t.value2 !== undefined) {
    const copy = { ...t }
    delete copy.value2
    return copy
  }
  if (t.type === "date" && t.op !== "between" && t.date2 !== undefined) {
    const copy = { ...t }
    delete copy.date2
    return copy
  }
  if (t.type === "choice") {
    // Answers are matched ignoring capitals, so "Grace" and "grace" are one choice; the first is kept.
    const seen = new Set<string>()
    const choices = t.choices.filter((choice) => {
      const k = choice.toLowerCase()
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    return { ...t, choices }
  }
  return t
}

function normalise(c: Condition): Condition {
  switch (c.kind) {
    case "lifetime":
    case "last_gift_amount":
    case "gift_count":
      return withoutStrayAmount2(c)
    case "field":
      return { ...c, test: normaliseFieldTest(c.test) }
    default:
      return c
  }
}

/** Strict: anything it does not know is refused; extra keys are dropped. */
export const criteriaSchema = z
  .object({ conditions: z.array(conditionSchema).max(MAX_CONDITIONS) })
  .superRefine((value, ctx) => {
    const seen = new Set<ConditionKind>()
    const fieldIds = new Set<string>()
    value.conditions.forEach((c, index) => {
      if (c.kind === "field") {
        if (fieldIds.has(c.fieldId)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["conditions", index], message: "a field may appear once" })
        }
        fieldIds.add(c.fieldId)
        // The window's own rule, so what it lets through is exactly what parses: a "between" needs
        // a second end that is not smaller (numbers compared in cents) or earlier.
        const problem = fieldProblem(c.test)
        if (problem !== null) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["conditions", index, "test"], message: `field test: ${problem}` })
        }
      }
      if (SINGLE_KINDS.includes(c.kind)) {
        if (seen.has(c.kind)) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["conditions", index], message: `${c.kind} may appear once` })
        }
        seen.add(c.kind)
      }
      if (c.kind === "lifetime" || c.kind === "last_gift_amount" || c.kind === "gift_count") {
        if (c.op === "between" && (c.amount2 === undefined || c.amount2 < c.amount)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["conditions", index],
            message: "between needs a second amount that is not smaller",
          })
        }
      }
    })
  })
  .transform((value): Criteria => ({ conditions: value.conditions.map(normalise) }))

/** The conditions in `raw`, or null for anything that is not a valid set. Never throws. */
export function parseCriteria(raw: unknown): Criteria | null {
  try {
    const parsed = criteriaSchema.safeParse(raw)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * Every tag is one of `tagIds` and every owner is NO_OWNER or one of `memberIds`:
 * the caller passes the organisation's own. Conditions that name anything else
 * are refused by every action, and shown as "needs attention" on a stored list.
 */
export function belongsToOrg(
  criteria: Criteria,
  tagIds: ReadonlySet<string>,
  memberIds: ReadonlySet<string>
): boolean {
  for (const c of criteria.conditions) {
    if (c.kind === "tagged" && !c.tagIds.every((id) => tagIds.has(id))) return false
    if (c.kind === "owner" && c.who !== NO_OWNER && !memberIds.has(c.who)) return false
  }
  return true
}

// ── Compiling ────────────────────────────────────────────────────────────

function amountRow(field: string, t: AmountTest): EngineFilter {
  if (t.op === "between" && t.amount2 !== undefined) {
    return { field, operator: "between", value: t.amount, value2: t.amount2 }
  }
  return { field, operator: t.op, value: t.amount }
}

function dateRow(field: string, t: DateTest, clock: Clock): EngineFilter {
  if (t.when === "in") {
    const { from, to } = resolvePeriod(t.period, clock)
    return { field, operator: "between", value: from, value2: to }
  }
  // The engine's before / after are strict. Never gte / lte: the engine ignores them for first_donation_date.
  return { field, operator: t.when, value: t.date }
}

/**
 * Conditions as engine filter rows plus the checks the engine cannot do.
 * Throws when the rows fail the engine's own schema: that is a bug here, or
 * (for a window that has not finished editing) a "tagged" with no tag, which the
 * conditions window must not let through.
 */
export function compile(criteria: Criteria, clock: Clock): Compiled {
  const filters: EngineFilter[] = []
  const windows: GiftWindow[] = []
  let owner: string | null = null
  let monthlyMissed = false
  let narrowsLate = false
  const fields: FieldCondition[] = []

  for (const c of criteria.conditions) {
    switch (c.kind) {
      case "gave": {
        const { from, to } = resolvePeriod(c.period, clock)
        filters.push({ field: "donation_activity", operator: "gave_between", value: from, value2: to })
        windows.push(c.total ? { from, to, total: { op: c.total.op, amount: c.total.amount } } : { from, to })
        if (c.total) narrowsLate = true
        break
      }
      case "no_gift": {
        const { from, to } = resolvePeriod(c.period, clock)
        filters.push({ field: "donation_activity", operator: "no_gift_between", value: from, value2: to })
        break
      }
      case "lifetime":
        filters.push(amountRow("total_lifetime_value", c))
        break
      case "last_gift_amount":
        filters.push(amountRow("last_donation_amount", c))
        break
      case "gift_count":
        filters.push(amountRow("gift_count", c))
        narrowsLate = true
        break
      case "last_gift_date":
        filters.push(dateRow("last_donation_date", c, clock))
        break
      case "first_gift":
        filters.push(dateRow("first_donation_date", c, clock))
        narrowsLate = true
        break
      case "city":
        filters.push({ field: "city", operator: c.match === "is" ? "eq" : "contains", value: c.text })
        break
      case "state":
        filters.push({ field: "state", operator: "is_exactly", value: c.code })
        break
      case "zip":
        filters.push({ field: "zip", operator: "contains", value: c.text })
        break
      case "paid_by":
        filters.push({ field: "payment_method", operator: "eq", value: c.method })
        break
      case "tagged":
        filters.push({ field: "tags", operator: "in", value: [...c.tagIds] })
        break
      case "lifecycle":
        filters.push({ field: "lifecycle_status", operator: "eq", value: c.status })
        break
      case "owner":
        owner = c.who
        narrowsLate = true
        break
      case "monthly_missed":
        monthlyMissed = true
        narrowsLate = true
        break
      case "field":
        // Answers live in `donors.custom_fields`, which the engine cannot read: checked afterwards.
        fields.push(c)
        narrowsLate = true
        break
    }
  }

  const check = filtersArraySchema.safeParse(filters)
  if (!check.success) {
    throw new Error(`reports-v2 compiled filters the engine rejects: ${check.error.message}`)
  }
  return { filters, windows, owner, monthlyMissed, narrowsLate, fields }
}

// ── Reading engine filters back ──────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}

/** A finite number, or a string that is one (builders and models send both). */
function asNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function asText(v: unknown): string | null {
  return typeof v === "string" ? v : null
}

function amountTest(op: string, value: unknown, value2: unknown): AmountTest | null {
  if (!(AMOUNT_OPS as readonly string[]).includes(op)) return null
  const amount = asNumber(value)
  if (amount === null) return null
  if (op === "between") {
    const amount2 = asNumber(value2)
    if (amount2 === null) return null
    return { op: "between", amount, amount2 }
  }
  return { op: op as AmountTest["op"], amount }
}

function dateTestFrom(op: string, value: unknown, value2: unknown): DateTest | null {
  if (!isRealDate(value)) return null
  switch (op) {
    case "between":
      return isRealDate(value2) ? { when: "in", period: { from: value, to: value2 } } : null
    case "before":
    case "after":
      return { when: op, date: value }
    case "gte":
      return { when: "after", date: addDays(value, -1) }
    case "lte":
      return { when: "before", date: addDays(value, 1) }
    default:
      return null
  }
}

function conditionFromRow(row: Record<string, unknown>): Condition | null {
  const field = asText(row.field)
  const op = asText(row.operator)
  if (field === null || op === null) return null
  const { value, value2 } = row

  switch (field) {
    case "donation_activity": {
      if (op !== "gave_between" && op !== "no_gift_between") return null
      if (!isRealDate(value) || !isRealDate(value2)) return null
      const period = { from: value, to: value2 }
      return op === "gave_between" ? { kind: "gave", period } : { kind: "no_gift", period }
    }
    case "total_lifetime_value": {
      const t = amountTest(op, value, value2)
      return t && { kind: "lifetime", ...t }
    }
    case "last_donation_amount": {
      const t = amountTest(op, value, value2)
      return t && { kind: "last_gift_amount", ...t }
    }
    case "gift_count": {
      const t = amountTest(op, value, value2)
      return t && { kind: "gift_count", ...t }
    }
    case "last_donation_date": {
      const t = dateTestFrom(op, value, value2)
      return t && { kind: "last_gift_date", ...t }
    }
    case "first_donation_date": {
      const t = dateTestFrom(op, value, value2)
      return t && { kind: "first_gift", ...t }
    }
    case "city": {
      const text = asText(value)
      if (text === null || (op !== "contains" && op !== "eq")) return null
      return { kind: "city", match: op === "eq" ? "is" : "contains", text }
    }
    case "state": {
      const code = asText(value)
      if (code === null || (op !== "is_exactly" && op !== "eq")) return null
      return { kind: "state", code }
    }
    case "zip": {
      if (op !== "contains" && op !== "eq") return null
      const text = typeof value === "number" && Number.isFinite(value) ? String(value) : asText(value)
      return text === null ? null : { kind: "zip", text }
    }
    case "payment_method": {
      const method = asText(value)
      return op === "eq" && method !== null ? { kind: "paid_by", method } : null
    }
    case "tags": {
      if (op !== "in" || !Array.isArray(value)) return null
      const ids = value.filter((v): v is string => typeof v === "string")
      return ids.length === value.length ? { kind: "tagged", tagIds: ids } : null
    }
    case "lifecycle_status": {
      const status = LIFECYCLES.find((s) => s === value)
      return op === "eq" && status ? { kind: "lifecycle", status } : null
    }
    default:
      return null
  }
}

/**
 * Filters saved by v1's builder or Scout's chat tool, read as conditions.
 * All or nothing: one row that is not understood, or a result that breaks a
 * rule (two "number of gifts", over twelve), gives null.
 */
export function fromEngineFilters(filters: unknown): Criteria | null {
  if (!Array.isArray(filters) || filters.length === 0) return null
  const conditions: Condition[] = []
  for (const row of filters) {
    if (!isRecord(row)) return null
    const c = conditionFromRow(row)
    if (c === null) return null
    conditions.push(c)
  }
  return parseCriteria({ conditions })
}

// ── Stored reports ───────────────────────────────────────────────────────

export function classifyStored(report: StoredReport): ReportKind {
  const type = typeof report.type === "string" ? report.type.toLowerCase() : null
  if (type === "crm" || type === "route") return { kind: "list" }

  const stored = parseCriteria(report.v2)
  if (stored && stored.conditions.length > 0) return { kind: "live", criteria: stored }
  // No conditions means everyone. Only a list (a report that carries columns for Donors) may say that.
  if (stored && Array.isArray(report.listColumns)) return { kind: "live", criteria: stored }

  if (report.source === "generate" || report.source === "ai_chat") {
    const read = fromEngineFilters(report.filters)
    if (read && read.conditions.length > 0) return { kind: "live", criteria: read }
  }
  return { kind: "copy" }
}

/**
 * The `filter_criteria` object a saved v2 report stores. No stored table: it is run again each time.
 * This is the only writer, and it writes the object whole: a key it is not given is gone after the
 * next save. `listColumns` (a list's columns on Donors) is written only when given, so a report
 * that is not a list keeps exactly the keys it had.
 */
export function buildFilterCriteria(args: {
  criteria: Criteria
  compiled: Compiled
  rowCount: number
  summary: string
  visibility: Visibility
  exportColumns: string[]
  listColumns?: string[]
}): Record<string, unknown> {
  return {
    type: "CSV",
    summary: args.summary,
    row_count: args.rowCount,
    reportSource: "v2",
    filters: args.compiled.filters,
    selectedColumns: args.exportColumns,
    visibility: args.visibility,
    v2: args.criteria,
    ...(args.listColumns === undefined ? {} : { listColumns: args.listColumns }),
  }
}

/**
 * A stored `listColumns` to write back unchanged when a save does not choose columns: its
 * strings, in order, at most eight. Ids this version does not know are kept (a newer version
 * may have written them; the reader leaves them out and says so). Undefined when the report
 * carries none, so the key is not invented for a report that is not a list.
 */
export function storedListColumns(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw.filter((c): c is string => typeof c === "string").slice(0, MAX_COLUMNS)
}

/**
 * The list columns a rewrite of `filter_criteria` stores: the ones just chosen, else the
 * stored ones as they are. Reports' "Save changes" and its export column choice choose
 * none, so a list stays a list through both.
 */
export function listColumnsToWrite(chosen: string[] | undefined, stored: unknown): string[] | undefined {
  return chosen ?? storedListColumns(stored)
}

// ── Suggestions ──────────────────────────────────────────────────────────

export const SUGGESTIONS: ReadonlyArray<{ id: string; label: string; criteria: Criteria }> = [
  {
    id: "year_end_not_yet",
    label: "Who gave last year-end but not yet this year?",
    criteria: {
      conditions: [
        { kind: "gave", period: { preset: "last_year_end" } },
        { kind: "no_gift", period: { preset: "this_year" } },
      ],
    },
  },
  {
    id: "first_gift_this_month",
    label: "Who gave for the first time this month?",
    criteria: { conditions: [{ kind: "first_gift", when: "in", period: { preset: "this_month" } }] },
  },
  {
    id: "monthly_missed",
    label: "Which monthly givers missed a gift?",
    criteria: { conditions: [{ kind: "monthly_missed" }] },
  },
]

// ── The conditions window ────────────────────────────────────────────────

/** Kinds that are not one of the organisation's own fields: those have their own menu group. */
type BuiltInKind = Exclude<ConditionKind, "field">

/** The spec's table order. */
const KIND_ORDER: readonly BuiltInKind[] = [
  "gave",
  "no_gift",
  "lifetime",
  "last_gift_amount",
  "last_gift_date",
  "first_gift",
  "gift_count",
  "city",
  "state",
  "zip",
  "paid_by",
  "tagged",
  "lifecycle",
  "owner",
  "monthly_missed",
]

/** Kinds the "Add a condition" menu may still offer. */
export function addableKinds(criteria: Criteria, opts: { teamSize: number }): BuiltInKind[] {
  if (criteria.conditions.length >= MAX_CONDITIONS) return []
  const present = new Set(criteria.conditions.map((c) => c.kind))
  return KIND_ORDER.filter((kind) => {
    if (kind === "owner" && opts.teamSize < 2) return false
    if (SINGLE_KINDS.includes(kind) && present.has(kind)) return false
    return true
  })
}

/**
 * A starting value for a newly added condition. Four kinds cannot have a
 * sensible one: "tagged" starts with no tags, and "city", "state" and "zip"
 * start with empty text. None of those validates (or compiles) until the person
 * picks a tag or types a value, so the window must collect that before it
 * enables "Show these people".
 */
export function defaultCondition(kind: BuiltInKind, opts: { viewerId: string }): Condition {
  switch (kind) {
    case "gave":
      return { kind, period: { preset: "this_year" } }
    case "no_gift":
      return { kind, period: { preset: "this_year" } }
    case "lifetime":
      return { kind, op: "gte", amount: 1000 }
    case "last_gift_amount":
      return { kind, op: "gte", amount: 100 }
    case "last_gift_date":
      return { kind, when: "in", period: { preset: "this_year" } }
    case "first_gift":
      return { kind, when: "in", period: { preset: "this_year" } }
    case "gift_count":
      return { kind, op: "gte", amount: 2 }
    case "city":
      return { kind, match: "contains", text: "" }
    case "state":
      return { kind, code: "" }
    case "zip":
      return { kind, text: "" }
    case "paid_by":
      return { kind, method: "check" }
    case "tagged":
      return { kind, tagIds: [] }
    case "lifecycle":
      return { kind, status: "Lapsed" }
    case "owner":
      return { kind, who: opts.viewerId }
    case "monthly_missed":
      return { kind }
  }
}

/** The organisation's fields the "Your fields" menu group may still offer: each once, none at the limit. */
export function addableFields(criteria: Criteria, defs: readonly FieldDef[]): FieldDef[] {
  if (criteria.conditions.length >= MAX_CONDITIONS) return []
  const used = new Set(criteria.conditions.flatMap((c) => (c.kind === "field" ? [c.fieldId] : [])))
  return defs.filter((def) => !used.has(def.id))
}

/** A newly added field's row: its kind's first rule, unfinished, so it does not parse until filled in. */
export function defaultFieldCondition(def: FieldDef): FieldCondition {
  return { kind: "field", fieldId: def.id, test: defaultFieldTest(def) }
}

// ── Comparing ────────────────────────────────────────────────────────────

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`
  if (isRecord(v)) {
    return `{${Object.keys(v)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
      .join(",")}}`
  }
  return JSON.stringify(v) ?? "null"
}

/**
 * Tags and a field's choices are "any of", so their order does not matter; condition order does
 * (the first "gave" is the Gave column).
 */
function comparable(c: Criteria): string {
  return canonical({
    conditions: c.conditions.map((x) => {
      if (x.kind === "tagged") return { ...x, tagIds: [...x.tagIds].sort() }
      if (x.kind === "field" && x.test.type === "choice") {
        return { ...x, test: { ...x.test, choices: [...x.test.choices].sort() } }
      }
      return x
    }),
  })
}

/** Same conditions after normalisation. False when either side is not valid. */
export function sameCriteria(a: Criteria, b: Criteria): boolean {
  const pa = parseCriteria(a)
  const pb = parseCriteria(b)
  if (!pa || !pb) return false
  return comparable(pa) === comparable(pb)
}
