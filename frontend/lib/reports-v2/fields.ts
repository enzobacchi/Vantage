import { fullDate } from "@/lib/donor-profile/format"

import type { IsoDate } from "./types"

/**
 * Rules for conditions on an organisation's own custom fields. Pure: no database, no
 * browser. Words follow design-system/vantage/pages/donor-lists-fields.md.
 */

export type FieldKind = "text" | "number" | "date" | "choice"

/** One of the organisation's custom fields. `kind` "choice" is field_type "select". */
export type FieldDef = { id: string; key: string; label: string; kind: FieldKind; choices: string[] }

export type FieldTest =
  | { type: "text"; op: "contains" | "is"; text: string }
  | { type: "number"; op: "eq" | "gte" | "lte" | "between"; value: number; value2?: number }
  | { type: "date"; op: "on" | "on_or_after" | "on_or_before" | "between"; date: IsoDate; date2?: IsoDate }
  | { type: "choice"; op: "one_of" | "not_one_of"; choices: string[] }
  | { type: "any"; op: "filled" | "empty" }

export type FieldCondition = { kind: "field"; fieldId: string; test: FieldTest }

type Problem = "text" | "number" | "date" | "choice" | "number_order" | "date_order"

export const FIELD_WORDS: {
  group: "Your fields"
  problems: Record<Problem, string>
  gone: string
  goneInClause: string
  notOffered: (choice: string) => string
  notFilled: "Not filled in"
} = {
  group: "Your fields",
  problems: {
    text: "Enter some text.",
    number: "Enter a number.",
    date: "Enter a date.",
    choice: "Tick at least one choice.",
    number_order: "The second number can't be smaller.",
    date_order: "The second date can't be earlier.",
  },
  gone: "a field that was removed",
  /** The same, inside Reports' sentence: "whose removed field is Grace". */
  goneInClause: "removed field",
  notOffered: (choice) => `${choice} (no longer offered)`,
  notFilled: "Not filled in",
}

const KINDS: Record<string, FieldKind> = { text: "text", number: "number", date: "date", select: "choice" }

export function fieldDefFromRow(row: {
  id: string
  key: string
  label: string
  field_type: string
  options: unknown
}): FieldDef | null {
  const kind = KINDS[row.field_type]
  if (!kind) return null
  const choices = Array.isArray(row.options)
    ? row.options
        .filter((o): o is string => typeof o === "string")
        .map((o) => o.trim())
        .filter((o) => o !== "")
    : []
  return { id: row.id, key: row.key, label: row.label, kind, choices }
}

/** Compared in cents, as members.ts does, so 0.1 + 0.2 style noise never decides a match. */
const cents = (n: number): number => Math.round(n * 100)

const PLAIN_NUMBER = /^-?\$?(\d+)(\.\d+)?$/
const COMMA_NUMBER = /^-?\$?\d{1,3}(,\d{3})+(\.\d+)?$/

/** "1250", "$1,250.50", "-3" read; "1,25", "abc", "12 people" do not. */
export function readNumber(raw: string): number | null {
  const text = raw.trim()
  if (!PLAIN_NUMBER.test(text) && !COMMA_NUMBER.test(text)) return null
  const n = Number(text.replace(/[$,]/g, ""))
  return Number.isFinite(n) ? n : null
}

function validDay(year: number, month: number, day: number): IsoDate | null {
  const d = new Date(Date.UTC(year, month - 1, day))
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null
  const p = (n: number, w: number) => String(n).padStart(w, "0")
  return `${p(year, 4)}-${p(month, 2)}-${p(day, 2)}`
}

/** "2024-03-01", "3/1/2024" and "03/01/2024" read; anything else does not. */
export function readDate(raw: string): IsoDate | null {
  const text = raw.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (iso) return validDay(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text)
  if (us) return validDay(Number(us[3]), Number(us[1]), Number(us[2]))
  return null
}

type Answers = Record<string, unknown> | null | undefined

/** The trimmed answer, or null for no answer (missing, not text, or blank). */
export function answerOf(def: FieldDef, answers: Answers): string | null {
  const v = answers?.[def.key]
  if (typeof v !== "string") return null
  const t = v.trim()
  return t === "" ? null : t
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

export function fieldPasses(test: FieldTest, def: FieldDef, answers: Answers): boolean {
  const answer = answerOf(def, answers)

  if (test.type === "any") return test.op === "filled" ? answer !== null : answer === null

  if (test.type === "choice") {
    const listed = answer !== null && test.choices.some((c) => same(c, answer))
    return test.op === "one_of" ? listed : !listed
  }

  if (answer === null) return false

  if (test.type === "text") {
    const want = test.text.trim().toLowerCase()
    return test.op === "is" ? answer.toLowerCase() === want : answer.toLowerCase().includes(want)
  }

  if (test.type === "number") {
    const n = readNumber(answer)
    if (n === null) return false
    const have = cents(n)
    const a = cents(test.value)
    if (test.op === "eq") return have === a
    if (test.op === "gte") return have >= a
    if (test.op === "lte") return have <= a
    return test.value2 !== undefined && have >= a && have <= cents(test.value2)
  }

  const day = readDate(answer)
  if (day === null) return false
  if (test.op === "on") return day === test.date
  if (test.op === "on_or_after") return day >= test.date
  if (test.op === "on_or_before") return day <= test.date
  return test.date2 !== undefined && day >= test.date && day <= test.date2
}

/** Whether a condition can be checked at all: its field exists, is of the same kind, and still offers every named choice. */
export function fieldConditionOk(c: FieldCondition, defs: ReadonlyMap<string, FieldDef>): boolean {
  const def = defs.get(c.fieldId)
  if (!def) return false
  if (c.test.type === "any") return true
  if (c.test.type !== def.kind) return false
  if (c.test.type === "choice") return c.test.choices.every((x) => def.choices.some((y) => same(x, y)))
  return true
}

const TESTS: Record<FieldKind, Array<FieldTest["op"]>> = {
  text: ["contains", "is", "filled", "empty"],
  number: ["eq", "gte", "lte", "between", "filled", "empty"],
  date: ["on", "on_or_after", "on_or_before", "between", "filled", "empty"],
  choice: ["one_of", "not_one_of", "filled", "empty"],
}

export function testsFor(kind: FieldKind): Array<FieldTest["op"]> {
  return [...TESTS[kind]]
}

/** A new row's test: the kind's first rule, with nothing filled in yet (`fieldProblem` says so). */
export function defaultFieldTest(def: FieldDef): FieldTest {
  switch (def.kind) {
    case "text":
      return { type: "text", op: "contains", text: "" }
    case "number":
      return { type: "number", op: "eq", value: Number.NaN }
    case "date":
      return { type: "date", op: "on", date: "" }
    case "choice":
      return { type: "choice", op: "one_of", choices: [] }
  }
}

/** What is missing from a test, or null when it is finished. */
export function fieldProblem(test: FieldTest): Problem | null {
  switch (test.type) {
    case "any":
      return null
    case "text":
      return test.text.trim() === "" ? "text" : null
    case "choice":
      return test.choices.length === 0 ? "choice" : null
    case "number": {
      if (!Number.isFinite(test.value)) return "number"
      if (test.op !== "between") return null
      if (test.value2 === undefined || !Number.isFinite(test.value2)) return "number"
      return cents(test.value2) < cents(test.value) ? "number_order" : null
    }
    case "date": {
      if (readDate(test.date) === null) return "date"
      if (test.op !== "between") return null
      if (test.date2 === undefined || readDate(test.date2) === null) return "date"
      return test.date2 < test.date ? "date_order" : null
    }
  }
}

const num = (n: number): string => n.toLocaleString("en-US")

/** "Mar 1, 2024". */
export const shortDay = (date: IsoDate): string => fullDate(date).replace(/^([A-Za-z]{3})[A-Za-z]*/, "$1")
const when = shortDay

const orList = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`

/** The part of a clause after the field's label, e.g. "is Grace or Hope". Null for the two "any" rules. */
function predicate(test: FieldTest): string | null {
  switch (test.type) {
    case "any":
      return null
    case "text":
      return test.op === "is" ? `is ${test.text.trim()}` : `contains ${test.text.trim()}`
    case "choice":
      return test.op === "one_of"
        ? `is ${orList(test.choices)}`
        : `is not ${orList(test.choices)} (or not filled in)`
    case "number":
      if (test.op === "eq") return `is ${num(test.value)}`
      if (test.op === "gte") return `is ${num(test.value)} or more`
      if (test.op === "lte") return `is ${num(test.value)} or less`
      return `is between ${num(test.value)} and ${num(test.value2 ?? Number.NaN)}`
    case "date":
      if (test.op === "on") return `is on ${when(test.date)}`
      if (test.op === "on_or_after") return `is on or after ${when(test.date)}`
      if (test.op === "on_or_before") return `is on or before ${when(test.date)}`
      return `is between ${when(test.date)} and ${when(test.date2 ?? "")}`
  }
}

const nameOf = (def: FieldDef | undefined): string => def?.label ?? FIELD_WORDS.gone

/** A clause in Reports' sentence: "whose Church is Grace or Hope", "who has Board member filled in". */
export function fieldClause(c: FieldCondition, def: FieldDef | undefined, count: number): string {
  const name = def?.label ?? FIELD_WORDS.goneInClause
  if (c.test.type === "any") {
    const who = count === 1 ? "who has" : "who have"
    // A removed field has no name of its own, so it takes an article: "who has a removed field filled in".
    const filled = def ? name : `a ${name}`
    return c.test.op === "filled" ? `${who} ${filled} filled in` : `${who} no ${name} filled in`
  }
  return `whose ${name} ${predicate(c.test)}`
}

/** A condition's row or a list's name: "Church is Grace or Hope". */
export function fieldLabel(c: FieldCondition, def: FieldDef | undefined): string {
  const name = nameOf(def)
  if (c.test.type === "any") return c.test.op === "filled" ? `${name} is filled in` : `${name} is empty`
  return `${name} ${predicate(c.test)}`
}

export function fieldShort(c: FieldCondition, def: FieldDef | undefined): string {
  return fieldLabel(c, def)
}
