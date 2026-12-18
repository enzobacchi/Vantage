import { describe, expect, it } from "vitest"

import {
  streetOnly,
  addressesEqual,
  changedParts,
  mergeMark,
  partOf,
  qbToVantage,
  splitProtected,
  vantageToQb,
  type DonorAddressRow,
  type VantageAddress,
} from "@/lib/quickbooks/address-rules"

const FARGO = { city: "Fargo", state: "ND", zip: "58102" }

function row(over: Partial<DonorAddressRow> = {}): DonorAddressRow {
  return {
    billing_address: "12 Oak St, Fargo, ND, 58102, USA",
    city: "Fargo",
    state: "ND",
    zip: "58102",
    mailing_address: null,
    mailing_city: null,
    mailing_state: null,
    mailing_zip: null,
    ...over,
  }
}

function roundTrips(next: VantageAddress, tails: { city: string | null; state: string | null; zip: string | null }[], current: { Country?: string } | null) {
  const qb = vantageToQb(next, tails, current)
  return addressesEqual(next, qbToVantage(qb))
}

describe("vantageToQb", () => {
  it("drops the old zip from the street when only the Zip box changed", () => {
    const next = { street: "12 Oak St, Fargo, ND, 58102, USA", city: "Fargo", state: "ND", zip: "58103" }
    const qb = vantageToQb(next, [FARGO], { Country: "USA" })
    expect(qb.Line1).toBe("12 Oak St")
    expect(qb.PostalCode).toBe("58103")
    expect(qb.City).toBe("Fargo")
    expect(qb.CountrySubDivisionCode).toBe("ND")
    expect(qb.Country).toBe("USA")
    expect(roundTrips(next, [FARGO], { Country: "USA" })).toBe(true)
  })

  it("drops the old city from the street when only the City box changed", () => {
    const next = { street: "12 Oak St, Fargo, ND, 58102, USA", city: "West Fargo", state: "ND", zip: "58102" }
    const qb = vantageToQb(next, [FARGO], { Country: "USA" })
    expect(qb.Line1).toBe("12 Oak St")
    expect(qb.City).toBe("West Fargo")
    // Vantage's own row keeps the stale "Fargo" until the next sync brings this address back.
    expect(addressesEqual(qbToVantage(qb), { street: "12 Oak St", city: "West Fargo", state: "ND", zip: "58102" })).toBe(true)
  })

  it("drops the old state from the street when only the State box changed", () => {
    const next = { street: "12 Oak St, Fargo, ND, 58102, USA", city: "Fargo", state: "MN", zip: "58102" }
    const qb = vantageToQb(next, [FARGO], { Country: "USA" })
    expect(qb.Line1).toBe("12 Oak St")
    expect(qb.CountrySubDivisionCode).toBe("MN")
    expect(addressesEqual(qbToVantage(qb), { street: "12 Oak St", city: "Fargo", state: "MN", zip: "58102" })).toBe(true)
  })

  it("drops a retyped tail that matches the new city, state and zip", () => {
    const next = { street: "9 Elm Ave, Moorhead, MN 56560", city: "Moorhead", state: "MN", zip: "56560" }
    const qb = vantageToQb(next, [], null)
    expect(qb.Line1).toBe("9 Elm Ave")
    expect(qb.Country).toBeUndefined()
    expect(roundTrips(next, [], null)).toBe(true)
  })

  it("keeps a street with no tail whole and clears the other lines", () => {
    const qb = vantageToQb({ street: "PO Box 44", city: "Fargo", state: "ND", zip: "58102" }, [], null)
    expect(qb.Line1).toBe("PO Box 44")
    expect([qb.Line2, qb.Line3, qb.Line4, qb.Line5]).toEqual(["", "", "", ""])
  })

  it("keeps a city name that is part of the street itself", () => {
    const qb = vantageToQb({ street: "1 Fargo Rd, Fargo, ND", city: "Fargo", state: "ND", zip: null }, [], null)
    expect(qb.Line1).toBe("1 Fargo Rd")
    expect(qb.PostalCode).toBe("")
  })

  it("never strips the first piece of the street", () => {
    const qb = vantageToQb({ street: "Fargo", city: "Fargo", state: null, zip: null }, [], null)
    expect(qb.Line1).toBe("Fargo")
  })
})

describe("addressesEqual", () => {
  it("ignores case, punctuation and spacing", () => {
    expect(
      addressesEqual(
        { street: "12 OAK  ST.", city: "fargo", state: "nd", zip: "58102" },
        { street: "12 Oak St", city: "Fargo", state: "ND", zip: "58102" }
      )
    ).toBe(true)
  })

  it("treats the flattened QuickBooks street and the bare street as the same", () => {
    expect(
      addressesEqual(
        { street: "12 Oak St", city: "Fargo", state: "ND", zip: "58102" },
        { street: "12 Oak St, Fargo, ND, 58102, USA", city: "Fargo", state: "ND", zip: "58102" }
      )
    ).toBe(true)
  })

  it("sees a different zip", () => {
    expect(
      addressesEqual(
        { street: "12 Oak St", city: "Fargo", state: "ND", zip: "58103" },
        { street: "12 Oak St", city: "Fargo", state: "ND", zip: "58102" }
      )
    ).toBe(false)
  })

  it("calls two empty addresses equal", () => {
    expect(
      addressesEqual({ street: null, city: null, state: null, zip: null }, { street: "", city: " ", state: null, zip: "" })
    ).toBe(true)
  })
})

describe("changedParts", () => {
  it("names only the mailing address when only the mailing zip changed", () => {
    const before = row({ mailing_address: "PO Box 1", mailing_city: "Fargo", mailing_state: "ND", mailing_zip: "58102" })
    const after = { ...before, mailing_zip: "58107" }
    expect(changedParts(before, after)).toEqual(["mailing"])
  })

  it("names a fix of capitals: it is a real fix", () => {
    const before = row()
    expect(changedParts(before, { ...before, billing_address: "12 OAK ST, FARGO, ND, 58102, USA" })).toEqual(["billing"])
  })

  it("names nothing when only the spacing changed", () => {
    const before = row()
    const spaced = { ...before, billing_address: `  ${before.billing_address}  `.replace(", ", ",  ") }
    expect(changedParts(before, spaced)).toEqual([])
  })

  it("keeps a street piece shaped like a zip unless it is a real state and zip", () => {
    expect(streetOnly("Smith Farm, PO 12345", [])).toBe("Smith Farm, PO 12345")
    expect(streetOnly("12 Oak St, ND 58102", [])).toBe("12 Oak St")
    expect(streetOnly("Smith Farm, 12345", [])).toBe("Smith Farm, 12345")
    expect(streetOnly("Smith Farm, 12345", [], null, true)).toBe("Smith Farm")
  })

  it("names both when both changed", () => {
    const before = row()
    expect(changedParts(before, { ...before, zip: "58103", mailing_address: "PO Box 9" })).toEqual(["billing", "mailing"])
  })
})

describe("partOf", () => {
  it("reads the mailing fields for mailing", () => {
    expect(partOf(row({ mailing_address: "PO Box 1", mailing_zip: "1" }), "mailing")).toEqual({
      street: "PO Box 1",
      city: null,
      state: null,
      zip: "1",
    })
  })
})

describe("mergeMark", () => {
  it("keeps the first edit's before-values for a part already waiting and adds the new part", () => {
    const first = mergeMark(null, ["billing"], row(), "2026-12-18T10:00:00Z", "user-1", "realm-1")
    expect(first.before).toEqual({ billing: FARGO })
    const second = mergeMark(first, ["billing", "mailing"], row({ zip: "58103", mailing_city: "Moorhead" }), "2026-12-18T10:05:00Z", "user-2", "realm-1")
    expect(second.parts).toEqual(["billing", "mailing"])
    expect(second.before.billing).toEqual(FARGO)
    expect(second.before.mailing).toEqual({ city: "Moorhead", state: null, zip: null })
    expect(second.changedAt).toBe("2026-12-18T10:05:00Z")
    expect(second.changedBy).toBe("user-2")
  })

  it("starts afresh when the waiting mark was for another company", () => {
    const first = mergeMark(null, ["mailing"], row(), "t1", "u", "realm-old")
    const second = mergeMark(first, ["billing"], row(), "t2", "u", "realm-new")
    expect(second.parts).toEqual(["billing"])
    expect(second.before.mailing).toBeUndefined()
  })
})

describe("splitProtected", () => {
  const KEYS = [
    "billing_address",
    "city",
    "state",
    "zip",
    "mailing_address",
    "mailing_city",
    "mailing_state",
    "mailing_zip",
    "location_lat",
    "location_lng",
  ]

  it("takes every address and pin key off protected rows and leaves the others alone", () => {
    const rows = [
      { qb_customer_id: "1", display_name: "A", billing_address: "x", city: "c", location_lat: 1, location_lng: 2 },
      { qb_customer_id: "2", display_name: "B", billing_address: "y", mailing_zip: "z" },
      { qb_customer_id: "3", display_name: "C", zip: "9" },
    ]
    const { normal, protectedRows } = splitProtected(rows, new Set(["2", "3"]))
    expect(normal).toEqual([rows[0]])
    expect(protectedRows.map((r) => r.qb_customer_id)).toEqual(["2", "3"])
    for (const r of protectedRows) for (const k of KEYS) expect(k in r).toBe(false)
    expect(protectedRows[0].display_name).toBe("B")
  })

  it("returns everything as normal when nothing is protected", () => {
    const rows = [{ qb_customer_id: "1", zip: "1" }]
    expect(splitProtected(rows, new Set())).toEqual({ normal: rows, protectedRows: [] })
  })
})
