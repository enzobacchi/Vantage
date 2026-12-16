/**
 * v2 Reports: everything between "ids the engine matched" and "what the page
 * shows". Rows, sorting, paging, every sentence, the saved-report lines and the
 * CSV. Pure: no database, `today` and resolved dates are always passed in.
 * Spec: design-system/vantage/pages/reports-v2.md.
 */

import type { IndexRow } from "@/lib/donors-list/types"
import { longDate, money, monthNameOf, shortDate } from "@/lib/donor-profile/format"

import { fieldClause, fieldLabel, fieldShort, type FieldCondition, type FieldDef } from "./fields"
import { ownerIs, passesLate, type LateFacts } from "./members"
import {
  NO_OWNER,
  type Answer,
  type AmountTest,
  type Compiled,
  type Condition,
  type Criteria,
  type FixedCopy,
  type IsoDate,
  type Lookups,
  type Period,
  type ReportListItem,
  type ReportRow,
  type Sort,
} from "./types"

/** What `resolvePeriod` (criteria.ts) is, as a parameter. */
export type Resolve = (period: Period) => { from: IsoDate; to: IsoDate }

const num = (n: number): string => n.toLocaleString("en-US")
const cents = (n: number): number => Math.round(n * 100)

// ── Rows ─────────────────────────────────────────────────────────────────

export function buildRows(args: {
  matchedIds: string[]
  index: IndexRow[]
  compiled: Compiled
  windowSums: Array<Map<string, number>>
  readyIds: Set<string>
  monthlyMissedIds: Set<string> | null
  /** Needed only with field conditions; without them, any field condition keeps no one or throws. */
  fieldDefs?: ReadonlyMap<string, FieldDef>
  fieldAnswers?: Map<string, Record<string, unknown>> | null
}): ReportRow[] {
  const { matchedIds, index, compiled, windowSums, readyIds, monthlyMissedIds } = args
  if (compiled.monthlyMissed && monthlyMissedIds === null) {
    throw new Error("The monthly givers could not be loaded.")
  }
  const matched = new Set(matchedIds)
  const rows: ReportRow[] = []
  const owners = new Map<string, string | null>()
  for (const row of index) owners.set(row.id, row.assignedTo)
  const facts: LateFacts = {
    windowSums,
    ownerMatches: (id) => compiled.owner !== null && ownerIs(compiled.owner, owners.get(id) ?? null),
    monthlyMissedIds,
    fieldDefs: args.fieldDefs ?? new Map(),
    fieldAnswers: args.fieldAnswers ?? null,
  }

  for (const row of index) {
    if (!matched.has(row.id)) continue
    if (!passesLate(row.id, compiled, facts)) continue

    rows.push({
      id: row.id,
      name: row.name,
      city: row.city,
      state: row.state,
      lastGiftDate: row.lastGiftDate,
      lastGiftAmount: row.lastGiftAmount,
      ownerId: row.assignedTo,
      windowTotal: compiled.windows.length > 0 ? cents(windowSums[0]?.get(row.id) ?? 0) / 100 : null,
      ready: readyIds.has(row.id),
    })
  }
  return rows
}

/** Null when the rows carry no window total. */
export function totalOf(rows: ReportRow[]): number | null {
  let sum = 0
  let any = false
  for (const r of rows) {
    if (r.windowTotal === null) continue
    any = true
    sum += cents(r.windowTotal)
  }
  return any ? sum / 100 : null
}

// ── Sorting and paging ───────────────────────────────────────────────────

export const FIRST_ROWS = 8
export const PAGE_SIZE = 50

export function defaultSort(hasWindow: boolean): Sort {
  return hasWindow ? { key: "window", dir: "desc" } : { key: "lastGift", dir: "desc" }
}

const byId = (a: ReportRow, b: ReportRow): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** Missing values go last whichever way the column runs; ties are broken by id. */
function byValue<V extends string | number>(
  get: (r: ReportRow) => V | null,
  compare: (a: V, b: V) => number,
  dir: 1 | -1
) {
  return (a: ReportRow, b: ReportRow): number => {
    const x = get(a)
    const y = get(b)
    if (x === null && y === null) return byId(a, b)
    if (x === null) return 1
    if (y === null) return -1
    return compare(x, y) * dir || byId(a, b)
  }
}

const text = (a: string, b: string): number => a.localeCompare(b, "en", { sensitivity: "base" })
const plain = (a: number | string, b: number | string): number => (a < b ? -1 : a > b ? 1 : 0)

export function sortRows(rows: ReportRow[], sort: Sort): ReportRow[] {
  const dir = sort.dir === "asc" ? 1 : -1
  const compare =
    sort.key === "name"
      ? byValue((r) => r.name, text, dir)
      : sort.key === "window"
        ? byValue((r) => r.windowTotal, plain, dir)
        : byValue((r) => r.lastGiftDate, plain, dir)
  return [...rows].sort(compare)
}

/** `page` is 0-based and clamped; `from` / `to` are 1-based positions, 0 when empty. */
export function pageOf<T>(
  rows: T[],
  page: number,
  size: number
): { rows: T[]; page: number; from: number; to: number; pages: number } {
  if (rows.length === 0) return { rows: [], page: 0, from: 0, to: 0, pages: 0 }
  const pages = Math.ceil(rows.length / size)
  const clamped = Number.isInteger(page) && page > 0 ? Math.min(page, pages - 1) : 0
  const start = clamped * size
  return {
    rows: rows.slice(start, start + size),
    page: clamped,
    from: start + 1,
    to: Math.min(rows.length, start + size),
    pages,
  }
}

export function showingLine(shown: number, total: number): string {
  return `Showing ${num(shown)} of ${num(total)}`
}

export function showingRange(from: number, to: number, total: number): string {
  return `Showing ${num(from)}–${num(to)} of ${num(total)}`
}

// ── Wording: periods, amounts, names ─────────────────────────────────────

const PRESET_AFTER = {
  this_year: "this year",
  last_year: "last year",
  this_month: "this month",
  last_month: "last month",
  last_12_months: "in the last 12 months",
  last_year_end: "last year-end",
  this_fiscal_year: "this fiscal year",
  last_fiscal_year: "last fiscal year",
} as const

function dayParts(date: IsoDate): { year: number; month: number; day: number } {
  const [year, month, day] = date.split("-").map(Number)
  return { year, month, day }
}

/** "March 1" or "Mar 1", with the year only when asked for. */
function monthDay(date: IsoDate, short: boolean, withYear: boolean): string {
  const d = dayParts(date)
  const month = short ? monthNameOf(d.month).slice(0, 3) : monthNameOf(d.month)
  return withYear ? `${month} ${d.day}, ${d.year}` : `${month} ${d.day}`
}

/** `clock` and `resolve` are part of the signature for symmetry; words for a named period never need dates. */
export function periodPhrase(
  period: Period,
  _clock: Lookups["clock"],
  _resolve: Resolve
): { after: string; heading: string } {
  if ("preset" in period) {
    const after = PRESET_AFTER[period.preset]
    return { after, heading: `Gave ${after}` }
  }
  const { from, to } = period
  if (from === to) {
    return { after: `on ${monthDay(from, false, true)}`, heading: `Gave on ${monthDay(from, true, true)}` }
  }
  const sameYear = dayParts(from).year === dayParts(to).year
  if (sameYear) {
    return {
      after: `between ${monthDay(from, false, false)} and ${monthDay(to, false, true)}`,
      heading: `Gave ${monthDay(from, true, false)} to ${monthDay(to, true, true)}`,
    }
  }
  return {
    after: `between ${monthDay(from, false, true)} and ${monthDay(to, false, true)}`,
    heading: `Gave ${monthDay(from, true, true)} to ${monthDay(to, true, true)}`,
  }
}

function amountWords(t: AmountTest): string {
  switch (t.op) {
    case "gte":
      return `${money(t.amount)} or more`
    case "gt":
      return `more than ${money(t.amount)}`
    case "lte":
      return `${money(t.amount)} or less`
    case "lt":
      return `less than ${money(t.amount)}`
    case "eq":
      return `exactly ${money(t.amount)}`
    case "between":
      return `between ${money(t.amount)} and ${money(t.amount2 ?? t.amount)}`
  }
}

const times = (n: number): string => (n === 1 ? "once" : `${num(n)} times`)

function timesWords(t: AmountTest): string {
  switch (t.op) {
    case "gte":
      return `${num(t.amount)} or more times`
    case "gt":
      return `more than ${times(t.amount)}`
    case "lte":
      return `${num(t.amount)} or fewer times`
    case "lt":
      return `fewer than ${times(t.amount)}`
    case "eq":
      return `exactly ${times(t.amount)}`
    case "between":
      return `between ${num(t.amount)} and ${num(t.amount2 ?? t.amount)} times`
  }
}

const THIS_PRESETS = new Set(["this_year", "this_month", "this_fiscal_year"])
const isThis = (p: Period): boolean => "preset" in p && THIS_PRESETS.has(p.preset)

const TAG_GONE = "a tag that was removed"
const MISSING_OWNER = "someone who has left the team"

function joinOr(names: string[]): string {
  if (names.length <= 1) return names[0] ?? TAG_GONE
  return `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`
}

function tagNames(ids: string[], lookups: Lookups): string {
  return joinOr(ids.map((id) => lookups.tags.find((t) => t.id === id)?.name ?? TAG_GONE))
}

/** "you", a teammate's first name, or the words for someone who has left. */
function ownerWho(who: string, lookups: Lookups): string {
  if (who === lookups.viewerId) return "you"
  const first = lookups.team.find((t) => t.userId === who)?.name.trim().split(/\s+/)[0]
  return first ? first : MISSING_OWNER
}

/** The condition's field, or undefined once it has been removed (its words then say so). */
function fieldOf(c: FieldCondition, lookups: Lookups): FieldDef | undefined {
  return lookups.fields.find((f) => f.id === c.fieldId)
}

/** A date test as the words after "last gave" / "first gave": "this month", "before March 1, 2025". */
function dateTest(c: { when: "in"; period: Period } | { when: "before" | "after"; date: IsoDate }, lookups: Lookups, resolve: Resolve): string {
  if (c.when === "in") return periodPhrase(c.period, lookups.clock, resolve).after
  return `${c.when} ${longDate(c.date, lookups.clock.today)}`
}

// ── Wording: clauses ─────────────────────────────────────────────────────

/** A stored payment method in a sentence: "credit_card" reads "credit card". */
const PAY_WORDS: Record<string, string> = {
  ach: "ACH",
  zelle: "Zelle",
  paypal: "PayPal",
  venmo: "Venmo",
  daf: "a donor-advised fund",
  other: "another way",
  quickbooks: "QuickBooks, with no method recorded",
}

export function payWords(method: string): string {
  const key = method.trim().toLowerCase()
  if (Object.prototype.hasOwnProperty.call(PAY_WORDS, key)) return PAY_WORDS[key]
  return key.replace(/[_-]+/g, " ")
}

/** One condition as a clause of Scout's sentence; the verb agrees with `count`. */
export function conditionClause(condition: Condition, count: number, lookups: Lookups, resolve: Resolve): string {
  const many = count !== 1
  const c = condition
  const after = (p: Period): string => periodPhrase(p, lookups.clock, resolve).after

  switch (c.kind) {
    case "gave":
      return c.total
        ? `gave ${amountWords({ op: c.total.op, amount: c.total.amount })} ${after(c.period)}`
        : `gave ${after(c.period)}`
    case "no_gift":
      return isThis(c.period)
        ? `${many ? "have" : "has"} not given yet ${after(c.period)}`
        : `did not give ${after(c.period)}`
    case "lifetime":
      return `${many ? "have" : "has"} given ${amountWords(c)} in all`
    case "last_gift_amount":
      return `last gave ${amountWords(c)}`
    case "last_gift_date":
      return `last gave ${dateTest(c, lookups, resolve)}`
    case "first_gift":
      return c.when === "in"
        ? `gave for the first time ${after(c.period)}`
        : `first gave ${dateTest(c, lookups, resolve)}`
    case "gift_count":
      return `${many ? "have" : "has"} given ${timesWords(c)}`
    case "city":
      return c.match === "is"
        ? `${many ? "live" : "lives"} in ${c.text}`
        : `${many ? "live" : "lives"} in a city containing ${c.text}`
    case "state":
      return `${many ? "live" : "lives"} in ${c.code}`
    case "zip":
      return `${many ? "have" : "has"} a zip code containing ${c.text}`
    case "paid_by":
      return `${many ? "have" : "has"} given by ${payWords(c.method)}`
    case "tagged":
      return `${many ? "are" : "is"} tagged ${tagNames(c.tagIds, lookups)}`
    case "lifecycle":
      return `${many ? "are" : "is"} ${c.status.toLowerCase()}`
    case "owner":
      return c.who === NO_OWNER
        ? `${many ? "have" : "has"} no one looking after them`
        : `${many ? "are" : "is"} looked after by ${ownerWho(c.who, lookups)}`
    case "monthly_missed":
      return `${many ? "give" : "gives"} monthly and missed a gift`
    case "field":
      return fieldClause(c, fieldOf(c, lookups), count)
  }
}

/** "a", "a and b", "a, b, and c". */
function joinClauses(clauses: string[]): string {
  if (clauses.length <= 2) return clauses.join(" and ")
  return `${clauses.slice(0, -1).join(", ")}, and ${clauses[clauses.length - 1]}`
}

const INCOMPLETE_NOTE = "This list may be incomplete: Vantage reads 5,000 people at a time for this kind of question."

export function answerSentence(
  answer: Answer,
  lookups: Lookups,
  resolve: Resolve
): { sentence: string; total: string | null; note: string | null } {
  const n = answer.rows.length
  const conditions = answer.criteria.conditions
  const note = answer.mayBeIncomplete && conditions.length > 0 ? INCOMPLETE_NOTE : null

  if (n === 0) return { sentence: "No one matches that.", total: null, note }

  if (conditions.length === 0) {
    return {
      sentence: n === 1 ? "The 1 person on your list." : `All ${num(n)} people on your list.`,
      total: null,
      note: null,
    }
  }

  const incomplete = answer.mayBeIncomplete
  const clauses = joinClauses(conditions.map((c) => conditionClause(c, incomplete ? 2 : n, lookups, resolve)))
  const sentence = incomplete ? `These people ${clauses}.` : `${num(n)} ${n === 1 ? "person" : "people"} ${clauses}.`

  let total: string | null = null
  if (answer.total !== null) {
    total = n === 1 ? `They gave ${money(answer.total)} then.` : `Together they gave ${money(answer.total)} then.`
  }
  return { sentence, total, note }
}

// ── Wording: short labels ────────────────────────────────────────────────

/**
 * The short form shared by the understood line and the proposed name. `line`
 * splits an amount from its period ("gave last year-end", "more than $500
 * then"); `name` folds them together and says "not yet" for a period still open.
 */
function shortParts(c: Condition, lookups: Lookups, resolve: Resolve, mode: "line" | "name"): string[] {
  const after = (p: Period): string => periodPhrase(p, lookups.clock, resolve).after

  switch (c.kind) {
    case "gave":
      if (!c.total) return [`gave ${after(c.period)}`]
      return mode === "line"
        ? [`gave ${after(c.period)}`, `${amountWords({ op: c.total.op, amount: c.total.amount })} then`]
        : [`gave ${amountWords({ op: c.total.op, amount: c.total.amount })} ${after(c.period)}`]
    case "no_gift":
      if (isThis(c.period)) return [mode === "line" ? `no gift ${after(c.period)} so far` : `not yet ${after(c.period)}`]
      return [mode === "line" ? `no gift ${after(c.period)}` : `did not give ${after(c.period)}`]
    case "lifetime":
      return [`lifetime giving ${amountWords(c)}`]
    case "last_gift_amount":
      return [`last gift ${amountWords(c)}`]
    case "last_gift_date":
      return [`last gift ${dateTest(c, lookups, resolve)}`]
    case "first_gift":
      return [`first gift ${dateTest(c, lookups, resolve)}`]
    case "gift_count":
      return [`given ${timesWords(c)}`]
    case "city":
      return [c.match === "is" ? `in ${c.text}` : `city containing ${c.text}`]
    case "state":
      return [`in ${c.code}`]
    case "zip":
      return [`zip code containing ${c.text}`]
    case "paid_by":
      return [`paid by ${payWords(c.method)}`]
    case "tagged":
      return [`tagged ${tagNames(c.tagIds, lookups)}`]
    case "lifecycle":
      return [c.status.toLowerCase()]
    case "owner":
      return [c.who === NO_OWNER ? "no one looking after them" : `looked after by ${ownerWho(c.who, lookups)}`]
    case "monthly_missed":
      return ["monthly givers who missed a gift"]
    case "field":
      return [fieldShort(c, fieldOf(c, lookups))]
  }
}

export function understoodLine(criteria: Criteria, lookups: Lookups, resolve: Resolve): string {
  if (criteria.conditions.length === 0) return "Showing: everyone"
  const parts = criteria.conditions.flatMap((c) => shortParts(c, lookups, resolve, "line"))
  return `Showing: ${parts.join(" · ")}`
}

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

/** One readable line for a condition: the conditions window and screen readers. */
export function conditionLabel(condition: Condition, lookups: Lookups, resolve: Resolve): string {
  const c = condition
  const after = (p: Period): string => periodPhrase(p, lookups.clock, resolve).after

  switch (c.kind) {
    case "gave":
      return c.total
        ? `Gave ${after(c.period)}, ${amountWords({ op: c.total.op, amount: c.total.amount })} in that time`
        : `Gave ${after(c.period)}`
    case "no_gift":
      return isThis(c.period) ? `Did not give ${after(c.period)} so far` : `Did not give ${after(c.period)}`
    case "lifetime":
      return `Lifetime giving: ${amountWords(c)}`
    case "last_gift_amount":
      return `Last gift amount: ${amountWords(c)}`
    case "last_gift_date":
      return `Last gift ${dateTest(c, lookups, resolve)}`
    case "first_gift":
      return `First gift ${dateTest(c, lookups, resolve)}`
    case "gift_count":
      return `Number of gifts: ${timesWords(c)}`
    case "city":
      return `City ${c.match === "is" ? "is" : "contains"} ${c.text}`
    case "state":
      return `State: ${c.code}`
    case "zip":
      return `Zip code contains ${c.text}`
    case "paid_by":
      return `Paid by ${payWords(c.method)}`
    case "tagged":
      return `Tagged ${tagNames(c.tagIds, lookups)}`
    case "lifecycle":
      return `Lifecycle: ${c.status.toLowerCase()}`
    case "owner":
      return c.who === NO_OWNER ? "Looked after by no one" : `Looked after by ${ownerWho(c.who, lookups)}`
    case "monthly_missed":
      return "Monthly givers who missed a gift"
    case "field":
      return capitalise(fieldLabel(c, fieldOf(c, lookups)))
  }
}

const NAME_MAX = 120

/** A name for a report nobody named yet: the sentence without its count. At most 120 characters. */
export function proposedName(criteria: Criteria, lookups: Lookups, resolve: Resolve): string {
  if (criteria.conditions.length === 0) return "Everyone"
  const parts = criteria.conditions.flatMap((c) => shortParts(c, lookups, resolve, "name"))
  let name = ""
  for (const part of parts) {
    const next = name === "" ? part : `${name}, ${part}`
    if (next.length > NAME_MAX) break
    name = next
  }
  if (name === "") name = parts[0].slice(0, NAME_MAX).trimEnd()
  return capitalise(name)
}

// ── Saved reports ────────────────────────────────────────────────────────

export function visibilityLabel(item: ReportListItem): string {
  if (item.visibility === "private") return "Only me"
  if (item.visibility === "shared") return "Team"
  return item.sharedWithCount === 1 ? "1 person" : `${num(item.sharedWithCount)} people`
}

/** The local date part of a stored timestamp. */
const dayOf = (createdAt: string): IsoDate => createdAt.slice(0, 10)

export function madeByLine(item: ReportListItem, today: IsoDate, shared: boolean): string {
  const date = shortDate(dayOf(item.createdAt), today)
  if (!item.madeBy) return date
  if (item.mine && !shared) return `Made by you · ${date}`
  const first = item.madeBy.name?.trim().split(/\s+/)[0]
  if (!first) return date
  return `${shared ? "Shared" : "Made"} by ${first} · ${date}`
}

/** Always with the year: "A fixed copy from Mar 11, 2026". */
export function fixedCopyLine(kind: "copy" | "list", createdAt: string): string {
  const d = dayParts(dayOf(createdAt))
  const date = `${monthNameOf(d.month).slice(0, 3)} ${d.day}, ${d.year}`
  return `${kind === "copy" ? "A fixed copy" : "A saved list"} from ${date}`
}

// ── CSV ──────────────────────────────────────────────────────────────────

/** Text a spreadsheet would run as a formula gets a leading single quote. Only the first character is checked. */
const guard = (value: string): string => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value)

/**
 * The guard for the stored copy that v1's preview and the phone app show as
 * text (and v1's download saves as is). Softer than `guard`: a cell starting
 * with + or - is left alone when it is only a number or a phone number, so
 * "+1 555 123 4567" and "-50" don't show a stray quote there.
 */
export function storedCell(value: string): string {
  if (/^[=@\t\r]/.test(value)) return `'${value}`
  if (/^[+-]/.test(value) && !/^[+-][\d\s().,$-]*$/.test(value)) return `'${value}`
  return value
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

const csvCell = (value: string): string => quote(guard(value))

export function buildCsv(headers: string[], rows: string[][]): string {
  return [headers, ...rows].map((line) => line.map(csvCell).join(",")).join("\r\n")
}

export function parseCsv(text: string): FixedCopy {
  const source = text.startsWith("\uFEFF") ? text.slice(1) : text
  const records: string[][] = []
  let record: string[] = []
  let field = ""
  let inQuotes = false
  /** Something (a character, a comma or a quote) has been read on this line. */
  let started = false

  const endField = (): void => {
    record.push(field)
    field = ""
  }
  const endRecord = (): void => {
    if (started) {
      endField()
      records.push(record)
    }
    record = []
    field = ""
    started = false
  }

  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
      continue
    }
    if (ch === '"') {
      inQuotes = true
      started = true
    } else if (ch === ",") {
      started = true
      endField()
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++
      endRecord()
    } else {
      started = true
      field += ch
    }
  }
  endRecord()

  if (records.length === 0) return { headers: [], rows: [] }
  const [headers, ...rest] = records
  return {
    headers,
    rows: rest.map((r) => (r.length < headers.length ? [...r, ...Array<string>(headers.length - r.length).fill("")] : r)),
  }
}

export function csvFileName(title: string, today: IsoDate): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "")
  return `${slug === "" ? "report" : slug}-${today}.csv`
}
