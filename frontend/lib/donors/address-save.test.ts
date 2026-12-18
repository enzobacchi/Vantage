import { describe, expect, it } from "vitest"

import { rowFrom, touchesAddress } from "@/lib/donors/address-save"

describe("rowFrom", () => {
  it("takes keys present in the update, including a cleared one, and keeps the rest", () => {
    const existing = { billing_address: "12 Oak St", city: "Fargo", state: "ND", zip: "58102", mailing_zip: "1", email: "x" }
    expect(rowFrom({ zip: "58103", city: null }, existing)).toEqual({
      billing_address: "12 Oak St",
      city: null,
      state: "ND",
      zip: "58103",
      mailing_address: null,
      mailing_city: null,
      mailing_state: null,
      mailing_zip: "1",
    })
  })
})

describe("touchesAddress", () => {
  it("is true for any of the eight address keys and false otherwise", () => {
    expect(touchesAddress({ mailing_state: null })).toBe(true)
    expect(touchesAddress({ phone: "1", email: null })).toBe(false)
  })
})
