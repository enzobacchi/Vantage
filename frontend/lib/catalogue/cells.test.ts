import { describe, expect, it } from "vitest"

import type { FieldDef } from "@/lib/reports-v2/fields"

import { cellText, fieldCellText, mergeValues, tagChips, type PageValues } from "./cells"

describe("mergeValues", () => {
  it("keeps the ids already held and adds the new ones, part by part", () => {
    const a: PageValues = { given_this_year: { a: 100 }, email: { a: "a@example.test" } }
    const b: PageValues = { given_this_year: { b: 250 }, phone: { b: null } }
    expect(mergeValues(a, b)).toEqual({
      given_this_year: { a: 100, b: 250 },
      email: { a: "a@example.test" },
      phone: { b: null },
    })
  })

  it("overwrites the same id in the same part with the newer value", () => {
    const a: PageValues = { lifetime: { a: 100, b: 5 }, tags: { a: ["Board"] } }
    const b: PageValues = { lifetime: { a: null }, tags: { a: [] } }
    expect(mergeValues(a, b)).toEqual({ lifetime: { a: null, b: 5 }, tags: { a: [] } })
  })

  it("changes neither argument", () => {
    const a: PageValues = { given_this_year: { a: 1 } }
    const b: PageValues = { given_this_year: { b: 2 } }
    mergeValues(a, b)
    expect(a).toEqual({ given_this_year: { a: 1 } })
    expect(b).toEqual({ given_this_year: { b: 2 } })
  })

  it("gives back nothing for nothing", () => {
    expect(mergeValues({}, {})).toEqual({})
  })

  it("keeps a first gift with its date and amount", () => {
    const a: PageValues = { first_gift: { a: { date: "2019-03-03", amount: 250 } } }
    expect(mergeValues(a, { first_gift: { b: null } })).toEqual({
      first_gift: { a: { date: "2019-03-03", amount: 250 }, b: null },
    })
  })
})

const TODAY = "2026-12-13"

describe("tagChips", () => {
  it("shows two names, then how many more", () => {
    expect(tagChips(["Board", "Alumni", "Monthly"])).toEqual({ shown: ["Board", "Alumni"], more: 1 })
    expect(tagChips(["Board", "Alumni", "Monthly", "Local"])).toEqual({ shown: ["Board", "Alumni"], more: 2 })
  })

  it("shows one or two names with nothing more, and nothing for none", () => {
    expect(tagChips(["Board"])).toEqual({ shown: ["Board"], more: 0 })
    expect(tagChips(["Board", "Alumni"])).toEqual({ shown: ["Board", "Alumni"], more: 0 })
    expect(tagChips([])).toEqual({ shown: [], more: 0 })
  })
})

describe("cellText", () => {
  it("writes lifetime giving as money, and nothing when there is no gift on record", () => {
    expect(cellText("lifetime", "a", { lifetime: { a: 12400 } }, TODAY)).toBe("$12,400")
    expect(cellText("lifetime", "a", { lifetime: { a: 12400.5 } }, TODAY)).toBe("$12,400.50")
    expect(cellText("lifetime", "a", { lifetime: { a: 0 } }, TODAY)).toBe("")
    expect(cellText("lifetime", "a", { lifetime: { a: null } }, TODAY)).toBe("")
  })

  it("writes the first gift as amount and day, with the year when it is not this one", () => {
    expect(cellText("first_gift", "a", { first_gift: { a: { date: "2019-03-03", amount: 250 } } }, TODAY)).toBe(
      "$250 · Mar 3, 2019"
    )
    expect(cellText("first_gift", "a", { first_gift: { a: { date: "2026-02-01", amount: 40 } } }, TODAY)).toBe(
      "$40 · Feb 1"
    )
    expect(cellText("first_gift", "a", { first_gift: { a: { date: "2019-03-03", amount: null } } }, TODAY)).toBe(
      "Mar 3, 2019"
    )
    expect(cellText("first_gift", "a", { first_gift: { a: null } }, TODAY)).toBe("")
  })

  it("writes given this year as money, zero included", () => {
    expect(cellText("given_this_year", "a", { given_this_year: { a: 600 } }, TODAY)).toBe("$600")
    expect(cellText("given_this_year", "a", { given_this_year: { a: 0 } }, TODAY)).toBe("$0")
  })

  it("joins tags with a semicolon", () => {
    expect(cellText("tags", "a", { tags: { a: ["Board", "Alumni"] } }, TODAY)).toBe("Board; Alumni")
    expect(cellText("tags", "a", { tags: { a: [] } }, TODAY)).toBe("")
  })

  it("writes email and phone as stored, and nothing for none", () => {
    expect(cellText("email", "a", { email: { a: "ada@example.test" } }, TODAY)).toBe("ada@example.test")
    expect(cellText("phone", "a", { phone: { a: "701 555 0100" } }, TODAY)).toBe("701 555 0100")
    expect(cellText("phone", "a", { phone: { a: null } }, TODAY)).toBe("")
  })

  it("writes nothing for a figure that is not loaded, and for a column that is not fetched for the page", () => {
    expect(cellText("lifetime", "b", { lifetime: { a: 5 } }, TODAY)).toBe("")
    expect(cellText("email", "a", {}, TODAY)).toBe("")
    expect(cellText("owner", "a", { email: { a: "ada@example.test" } }, TODAY)).toBe("")
    expect(cellText("last_gift", "a", {}, TODAY)).toBe("")
  })
})

describe("fieldCellText", () => {
  const f = (kind: FieldDef["kind"]): FieldDef => ({ id: "f1", key: "k", label: "L", kind, choices: [] })
  it("shows a number with thousands commas", () => {
    expect(fieldCellText(f("number"), { k: "1250" })).toBe("1,250")
    expect(fieldCellText(f("number"), { k: "$1,250" })).toBe("1,250")
  })
  it("shows a date as Mar 3, 2019, whichever form it was stored in", () => {
    expect(fieldCellText(f("date"), { k: "2019-03-03" })).toBe("Mar 3, 2019")
    expect(fieldCellText(f("date"), { k: "3/3/2019" })).toBe("Mar 3, 2019")
  })
  it("shows an answer that does not read as typed", () => {
    expect(fieldCellText(f("number"), { k: "12 people" })).toBe("12 people")
    expect(fieldCellText(f("date"), { k: "next spring" })).toBe("next spring")
  })
  it("shows text and a choice trimmed", () => {
    expect(fieldCellText(f("text"), { k: "  Grace Church " })).toBe("Grace Church")
    expect(fieldCellText(f("choice"), { k: "Gold" })).toBe("Gold")
  })
  it("is empty for no answer, never the words Not filled in", () => {
    expect(fieldCellText(f("text"), {})).toBe("")
    expect(fieldCellText(f("number"), undefined)).toBe("")
    expect(fieldCellText(f("date"), { k: "  " })).toBe("")
    expect(fieldCellText(f("choice"), { k: 4 })).toBe("")
  })
  it("merges field answers by donor id", () => {
    const a: PageValues = { fields: { a: { k: "1" } } }
    const b: PageValues = { fields: { b: { k: "2" } } }
    expect(mergeValues(a, b)).toEqual({ fields: { a: { k: "1" }, b: { k: "2" } } })
  })
})
