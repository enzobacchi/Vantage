import { describe, expect, it } from "vitest"

import {
  FIELD_WORDS,
  answerOf,
  defaultFieldTest,
  fieldClause,
  fieldConditionOk,
  fieldDefFromRow,
  fieldLabel,
  fieldPasses,
  fieldProblem,
  fieldShort,
  readDate,
  readNumber,
  shortDay,
  testsFor,
  type FieldCondition,
  type FieldDef,
  type FieldKind,
  type FieldTest,
} from "./fields"

const def = (kind: FieldKind, label = "Church", choices: string[] = []): FieldDef => ({
  id: "f1",
  key: "church",
  label,
  kind,
  choices,
})

const has = (d: FieldDef, test: FieldTest, answer: unknown) =>
  fieldPasses(test, d, answer === undefined ? {} : { [d.key]: answer })

const cond = (test: FieldTest): FieldCondition => ({ kind: "field", fieldId: "f1", test })

describe("fieldDefFromRow", () => {
  const row = (field_type: string, options: unknown = null) => ({
    id: "f1",
    key: "church",
    label: "Church",
    field_type,
    options,
  })

  it("maps select to choice", () => {
    expect(fieldDefFromRow(row("select", ["Grace"]))?.kind).toBe("choice")
  })
  it("keeps only string choices, trimmed, with no blanks", () => {
    expect(fieldDefFromRow(row("select", [" Grace ", 4, "", "  ", "Hope", null]))?.choices).toEqual([
      "Grace",
      "Hope",
    ])
  })
  it("returns null for an unknown field_type", () => {
    expect(fieldDefFromRow(row("checkbox"))).toBeNull()
  })
})

describe("readNumber", () => {
  it("reads a plain number", () => expect(readNumber("1250")).toBe(1250))
  it("reads a dollar sign, commas and cents", () => expect(readNumber("$1,250.50")).toBe(1250.5))
  it("reads a negative", () => expect(readNumber("-3")).toBe(-3))
  it("trims", () => expect(readNumber(" 7 ")).toBe(7))
  it("refuses a misplaced comma", () => expect(readNumber("1,25")).toBeNull())
  it("refuses words", () => expect(readNumber("abc")).toBeNull())
  it("refuses an empty string", () => expect(readNumber("")).toBeNull())
  it("refuses trailing words", () => expect(readNumber("12 people")).toBeNull())
})

describe("readDate", () => {
  it("reads YYYY-MM-DD", () => expect(readDate("2024-03-01")).toBe("2024-03-01"))
  it("reads M/D/YYYY", () => expect(readDate("3/1/2024")).toBe("2024-03-01"))
  it("reads MM/DD/YYYY", () => expect(readDate("03/01/2024")).toBe("2024-03-01"))
  it("refuses a day that does not exist", () => expect(readDate("2024-02-30")).toBeNull())
  it("refuses words", () => expect(readDate("March 1")).toBeNull())
  it("refuses an empty string", () => expect(readDate("")).toBeNull())
})

describe("answerOf", () => {
  const d = def("text")
  it("gives null for a missing key", () => expect(answerOf(d, { other: "x" })).toBeNull())
  it("gives null for a non-string", () => expect(answerOf(d, { church: 4 })).toBeNull())
  it("gives null for an empty string", () => expect(answerOf(d, { church: "" })).toBeNull())
  it("gives null for blanks", () => expect(answerOf(d, { church: "   " })).toBeNull())
  it("trims an answer", () => expect(answerOf(d, { church: " Grace " })).toBe("Grace"))
  it("gives null for {}", () => expect(answerOf(d, {})).toBeNull())
  it("gives null for null", () => expect(answerOf(d, null)).toBeNull())
  it("gives null for undefined", () => expect(answerOf(d, undefined)).toBeNull())
})

describe("fieldPasses: text", () => {
  const d = def("text", "Notes")
  it("contains matches inside, ignoring capitals", () => {
    expect(has(d, { type: "text", op: "contains", text: "pray" }, "Prayer team")).toBe(true)
  })
  it("is matches trimmed and ignoring capitals", () => {
    expect(has(d, { type: "text", op: "is", text: "grace" }, " Grace ")).toBe(true)
  })
  it("is does not match a longer answer", () => {
    expect(has(d, { type: "text", op: "is", text: "grace" }, "Grace Church")).toBe(false)
  })
})

describe("fieldPasses: number", () => {
  const d = def("number", "Pledge amount")
  it("gte matches a dollar answer", () => {
    expect(has(d, { type: "number", op: "gte", value: 500 }, "$1,250")).toBe(true)
  })
  it("gte does not match an unreadable answer", () => {
    expect(has(d, { type: "number", op: "gte", value: 500 }, "abc")).toBe(false)
  })
  it("between includes both ends", () => {
    const t: FieldTest = { type: "number", op: "between", value: 100, value2: 500 }
    expect([has(d, t, "100"), has(d, t, "500"), has(d, t, "99.99"), has(d, t, "500.01")]).toEqual([
      true,
      true,
      false,
      false,
    ])
  })
  it("eq matches 3.00 to 3", () => {
    expect(has(d, { type: "number", op: "eq", value: 3 }, "3.00")).toBe(true)
  })
})

describe("fieldPasses: date", () => {
  const d = def("date", "Joined")
  it("on_or_after matches a US date", () => {
    expect(has(d, { type: "date", op: "on_or_after", date: "2024-03-01" }, "3/1/2024")).toBe(true)
  })
  it("between includes both ends", () => {
    const t: FieldTest = { type: "date", op: "between", date: "2024-03-01", date2: "2024-03-31" }
    expect([has(d, t, "2024-03-01"), has(d, t, "3/31/2024"), has(d, t, "2024-04-01")]).toEqual([
      true,
      true,
      false,
    ])
  })
  it("an unreadable answer matches nothing except filled", () => {
    expect(has(d, { type: "date", op: "on", date: "2024-03-01" }, "soon")).toBe(false)
    expect(has(d, { type: "date", op: "on_or_before", date: "2030-01-01" }, "soon")).toBe(false)
    expect(has(d, { type: "any", op: "filled" }, "soon")).toBe(true)
  })
})

describe("fieldPasses: choice", () => {
  const d = def("choice", "Church", ["Grace", "Hope", "Calvary"])
  it("one_of matches ignoring capitals", () => {
    expect(has(d, { type: "choice", op: "one_of", choices: ["Grace", "Hope"] }, "hope")).toBe(true)
  })
  it("not_one_of matches another choice", () => {
    expect(has(d, { type: "choice", op: "not_one_of", choices: ["Grace"] }, "Hope")).toBe(true)
  })
  it("not_one_of matches no answer", () => {
    expect(has(d, { type: "choice", op: "not_one_of", choices: ["Grace"] }, undefined)).toBe(true)
  })
  it("not_one_of matches an answer outside the field's choices", () => {
    expect(has(d, { type: "choice", op: "not_one_of", choices: ["Grace"] }, "Zion")).toBe(true)
  })
  it("not_one_of does not match a listed choice in other capitals", () => {
    expect(has(d, { type: "choice", op: "not_one_of", choices: ["Grace"] }, "grace")).toBe(false)
  })
})

describe("fieldPasses: any", () => {
  const d = def("number")
  it("filled matches an unreadable but present answer", () => {
    expect(has(d, { type: "any", op: "filled" }, "abc")).toBe(true)
  })
  it("empty matches no answer", () => {
    expect(has(d, { type: "any", op: "empty" }, undefined)).toBe(true)
  })
  it("empty matches blanks", () => {
    expect(has(d, { type: "any", op: "empty" }, "  ")).toBe(true)
  })
})

describe("fieldConditionOk", () => {
  const defs = new Map<string, FieldDef>([
    ["f1", def("text")],
    ["f2", def("choice", "Church", ["Grace", "Hope"])],
  ])
  it("is false for a missing def", () => {
    expect(
      fieldConditionOk({ kind: "field", fieldId: "nope", test: { type: "any", op: "filled" } }, defs),
    ).toBe(false)
  })
  it("is false for a number test on a text field", () => {
    expect(fieldConditionOk(cond({ type: "number", op: "eq", value: 1 }), defs)).toBe(false)
  })
  it("is false for a choice the def no longer has", () => {
    const c: FieldCondition = {
      kind: "field",
      fieldId: "f2",
      test: { type: "choice", op: "one_of", choices: ["Grace", "Zion"] },
    }
    expect(fieldConditionOk(c, defs)).toBe(false)
  })
  it("is true for a choice the def has, ignoring capitals", () => {
    const c: FieldCondition = {
      kind: "field",
      fieldId: "f2",
      test: { type: "choice", op: "one_of", choices: ["grace"] },
    }
    expect(fieldConditionOk(c, defs)).toBe(true)
  })
  it("is true for any on any kind", () => {
    expect(fieldConditionOk(cond({ type: "any", op: "empty" }), defs)).toBe(true)
    expect(
      fieldConditionOk({ kind: "field", fieldId: "f2", test: { type: "any", op: "filled" } }, defs),
    ).toBe(true)
  })
})

describe("testsFor", () => {
  it("lists choice rules", () => {
    expect(testsFor("choice")).toEqual(["one_of", "not_one_of", "filled", "empty"])
  })
  it("lists text rules", () => {
    expect(testsFor("text")).toEqual(["contains", "is", "filled", "empty"])
  })
  it("lists number rules", () => {
    expect(testsFor("number")).toEqual(["eq", "gte", "lte", "between", "filled", "empty"])
  })
  it("lists date rules", () => {
    expect(testsFor("date")).toEqual(["on", "on_or_after", "on_or_before", "between", "filled", "empty"])
  })
})

describe("clauses", () => {
  const church = def("choice", "Church", ["Grace", "Hope"])
  const oneOf = cond({ type: "choice", op: "one_of", choices: ["Grace", "Hope"] })
  it("one_of", () => {
    expect(fieldClause(oneOf, church, 2)).toBe("whose Church is Grace or Hope")
  })
  it("not_one_of", () => {
    expect(fieldClause(cond({ type: "choice", op: "not_one_of", choices: ["Grace", "Hope"] }), church, 2)).toBe(
      "whose Church is not Grace or Hope (or not filled in)",
    )
  })
  it("number gte", () => {
    expect(fieldClause(cond({ type: "number", op: "gte", value: 500 }), def("number", "Pledge amount"), 2)).toBe(
      "whose Pledge amount is 500 or more",
    )
  })
  it("number between", () => {
    expect(
      fieldClause(
        cond({ type: "number", op: "between", value: 100, value2: 500 }),
        def("number", "Pledge amount"),
        2,
      ),
    ).toBe("whose Pledge amount is between 100 and 500")
  })
  it("date on_or_after", () => {
    expect(
      fieldClause(cond({ type: "date", op: "on_or_after", date: "2024-03-01" }), def("date", "Joined"), 2),
    ).toBe("whose Joined is on or after Mar 1, 2024")
  })
  it("filled, plural", () => {
    expect(fieldClause(cond({ type: "any", op: "filled" }), def("text", "Board member"), 2)).toBe(
      "who have Board member filled in",
    )
  })
  it("empty, plural", () => {
    expect(fieldClause(cond({ type: "any", op: "empty" }), church, 2)).toBe("who have no Church filled in")
  })
  it("filled, singular", () => {
    expect(fieldClause(cond({ type: "any", op: "filled" }), def("text", "Board member"), 1)).toBe(
      "who has Board member filled in",
    )
  })
  it("fieldLabel reads as the clause without its lead", () => {
    expect(fieldLabel(oneOf, church)).toBe("Church is Grace or Hope")
  })
  it("fieldShort reads the same", () => {
    expect(fieldShort(oneOf, church)).toBe("Church is Grace or Hope")
  })
  it("a gone def reads as the removed-field words", () => {
    expect(FIELD_WORDS.gone).toBe("a field that was removed")
    expect(fieldLabel(oneOf, undefined)).toBe("a field that was removed is Grace or Hope")
    expect(FIELD_WORDS.goneInClause).toBe("removed field")
    expect(fieldClause(oneOf, undefined, 2)).toBe("whose removed field is Grace or Hope")
    const anyGone = (op: "filled" | "empty"): FieldCondition => ({ kind: "field", fieldId: oneOf.fieldId, test: { type: "any", op } })
    expect(fieldClause(anyGone("filled"), undefined, 1)).toBe("who has a removed field filled in")
    expect(fieldClause(anyGone("filled"), undefined, 2)).toBe("who have a removed field filled in")
    expect(fieldClause(anyGone("empty"), undefined, 1)).toBe("who has no removed field filled in")
    expect(fieldClause(anyGone("empty"), undefined, 2)).toBe("who have no removed field filled in")
  })
})

describe("fieldProblem", () => {
  it("text for empty text", () => {
    expect(fieldProblem({ type: "text", op: "contains", text: "  " })).toBe("text")
  })
  it("number_order for between 500..100", () => {
    expect(fieldProblem({ type: "number", op: "between", value: 500, value2: 100 })).toBe("number_order")
  })
  it("choice for no choices", () => {
    expect(fieldProblem({ type: "choice", op: "one_of", choices: [] })).toBe("choice")
  })
  it("null for a finished test", () => {
    expect(fieldProblem({ type: "number", op: "between", value: 100, value2: 500 })).toBeNull()
    expect(fieldProblem({ type: "any", op: "empty" })).toBeNull()
  })
})

describe("shortDay", () => {
  it("shortens the month", () => {
    expect(shortDay("2019-03-03")).toBe("Mar 3, 2019")
  })
})

describe("defaults and words", () => {
  it("each default test starts unfinished, except any", () => {
    for (const kind of ["text", "number", "date", "choice"] as const) {
      expect(fieldProblem(defaultFieldTest(def(kind)))).toBe(kind)
    }
  })
  it("words", () => {
    expect(FIELD_WORDS.notOffered("Grace")).toBe("Grace (no longer offered)")
    expect(FIELD_WORDS.problems.date_order).toBe("The second date can't be earlier.")
    expect(FIELD_WORDS.group).toBe("Your fields")
  })
})
