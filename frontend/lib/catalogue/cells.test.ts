import { describe, expect, it } from "vitest"

import { mergeValues, type PageValues } from "./cells"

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
