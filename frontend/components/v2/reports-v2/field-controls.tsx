"use client"

import { CheckRow, DateField, FIELD, NumberField, type InputMarks } from "@/components/v2/reports-v2/conditions-dialog"
import {
  FIELD_WORDS,
  defaultFieldTest,
  fieldProblem,
  readDate,
  testsFor,
  type FieldCondition,
  type FieldDef,
  type FieldTest,
} from "@/lib/reports-v2/fields"

/**
 * The controls of one "Your fields" row in the conditions window: the rule, then its input (a text
 * box, one or two number boxes or dates, or the field's choices as ticks). Words follow
 * design-system/vantage/pages/donor-lists-fields.md → Conditions.
 */

type Op = FieldTest["op"]

/** The rule as the spec's table words it ("is at least"). Each op belongs to one kind, so one table serves all four. */
const RULE_WORDS: Record<Op, string> = {
  contains: "contains",
  is: "is",
  eq: "is",
  gte: "is at least",
  lte: "is at most",
  between: "is between",
  on: "is on",
  on_or_after: "is on or after",
  on_or_before: "is on or before",
  one_of: "is one of",
  not_one_of: "is not one of",
  filled: "is filled in",
  empty: "is empty",
}

/** An input's accessible name: "Pledge amount, at least". */
const inputName = (label: string, op: Op): string => `${label}, ${RULE_WORDS[op].replace(/^is /, "")}`

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * The test after the rule changes to `op`. Filled in / empty need no value; moving to another rule of
 * the same kind keeps what was typed (a second end only for "between"); coming back from filled in /
 * empty starts the kind afresh.
 */
function withOp(test: FieldTest, def: FieldDef, op: Op): FieldTest {
  if (op === "filled" || op === "empty") return { type: "any", op }
  const base = test.type === def.kind ? test : defaultFieldTest(def)
  switch (base.type) {
    case "text":
      return { type: "text", op: op === "is" ? "is" : "contains", text: base.text }
    case "number": {
      const next = op as Extract<FieldTest, { type: "number" }>["op"]
      if (next === "between") return { type: "number", op: next, value: base.value, value2: base.value2 ?? Number.NaN }
      return { type: "number", op: next, value: base.value }
    }
    case "date": {
      const next = op as Extract<FieldTest, { type: "date" }>["op"]
      if (next === "between") return { type: "date", op: next, date: base.date, date2: base.date2 ?? "" }
      return { type: "date", op: next, date: base.date }
    }
    case "choice":
      return { type: "choice", op: op === "not_one_of" ? "not_one_of" : "one_of", choices: base.choices }
    case "any":
      return base
  }
}

/** Which input an unfinished test's line belongs to: the first box, the second end of a "between", or the ticks. */
function wrongInput(test: FieldTest): "first" | "second" | null {
  const problem = fieldProblem(test)
  if (problem === null) return null
  if (test.type === "number") return Number.isFinite(test.value) ? "second" : "first"
  if (test.type === "date") return readDate(test.date) === null ? "first" : "second"
  return "first"
}

export function FieldControls({
  c,
  def,
  onChange,
  errorId,
}: {
  c: FieldCondition
  /** Undefined once the field has been removed: the row then offers only Remove. */
  def: FieldDef | undefined
  onChange: (c: FieldCondition) => void
  /** The id of the row's error line, while it is shown; tied to the wrong input. */
  errorId?: string
}) {
  if (!def) return null

  const test = c.test
  const set = (t: FieldTest) => onChange({ ...c, test: t })
  const wrong = errorId ? wrongInput(test) : null
  /** Props for an input that may be the wrong one; `data-wrong` is where the window puts focus. */
  const mark = (which: "first" | "second"): InputMarks =>
    wrong === which ? { "aria-invalid": true, "aria-describedby": errorId, "data-wrong": "" } : {}

  return (
    <>
      <select aria-label="Rule" value={test.op} onChange={(e) => set(withOp(test, def, e.target.value as Op))} className={FIELD}>
        {testsFor(def.kind).map((op) => (
          <option key={op} value={op}>
            {RULE_WORDS[op]}
          </option>
        ))}
      </select>
      {test.type === "text" && (
        <input
          type="text"
          aria-label={inputName(def.label, test.op)}
          autoComplete="off"
          maxLength={100}
          value={test.text}
          onChange={(e) => set({ ...test, text: e.target.value })}
          className={`${FIELD} w-48`}
          {...mark("first")}
        />
      )}
      {test.type === "number" && (
        // The box, "and" and the second box stay on one line (narrower boxes let the rule fit beside them).
        <span className="inline-flex flex-nowrap items-center gap-2 [&_input]:w-24">
          <NumberField
            label={test.op === "between" ? `${def.label}, from` : inputName(def.label, test.op)}
            value={test.value}
            onChange={(value) => set({ ...test, value })}
            describe={mark("first")}
          />
          {test.op === "between" && (
            <>
              <span className="text-ink-2">and</span>
              <NumberField
                label={`${def.label}, to`}
                value={test.value2 ?? Number.NaN}
                onChange={(value2) => set({ ...test, value2 })}
                describe={mark("second")}
              />
            </>
          )}
        </span>
      )}
      {test.type === "date" && (
        // Both dates move together: never one left alone on a line from 768px.
        <span className="inline-flex min-w-0 max-w-full flex-wrap items-center gap-2 md:flex-nowrap [&_input]:w-40">
          <DateField
            label={test.op === "between" ? `${def.label}, from` : inputName(def.label, test.op)}
            value={test.date}
            onChange={(date) => set({ ...test, date })}
            describe={mark("first")}
          />
          {test.op === "between" && (
            <>
              <span className="text-ink-2">and</span>
              <DateField
                label={`${def.label}, to`}
                value={test.date2 ?? ""}
                onChange={(date2) => set({ ...test, date2 })}
                describe={mark("second")}
              />
            </>
          )}
        </span>
      )}
      {test.type === "choice" && <ChoiceTicks def={def} test={test} onChange={set} errorId={wrong ? errorId : undefined} />}
    </>
  )
}

/** The field's choices as ticks, plus any stored choice it no longer offers (ticked until unticked). */
function ChoiceTicks({
  def,
  test,
  onChange,
  errorId,
}: {
  def: FieldDef
  test: Extract<FieldTest, { type: "choice" }>
  onChange: (t: FieldTest) => void
  errorId?: string
}) {
  const gone = test.choices.filter((x) => !def.choices.some((y) => same(x, y)))
  const ticked = (choice: string) => test.choices.some((x) => same(x, choice))
  const tick = (choice: string, on: boolean) =>
    onChange({
      ...test,
      choices: on ? [...test.choices, choice] : test.choices.filter((x) => !same(x, choice)),
    })

  return (
    <fieldset
      aria-describedby={errorId}
      data-wrong={errorId ? "" : undefined}
      className="m-0 flex w-full min-w-0 flex-wrap gap-x-2 border-0 p-0"
    >
      <legend className="sr-only">{inputName(def.label, test.op)}</legend>
      {def.choices.map((choice) => (
        <CheckRow key={`c-${choice}`} label={choice} checked={ticked(choice)} onChange={(on) => tick(choice, on)} />
      ))}
      {gone.map((choice) => (
        <CheckRow key={`g-${choice}`} label={FIELD_WORDS.notOffered(choice)} checked onChange={(on) => tick(choice, on)} />
      ))}
    </fieldset>
  )
}
