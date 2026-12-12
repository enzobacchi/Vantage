import { describe, expect, it } from "vitest"

import { autoMapColumns, hasRequiredColumns } from "./columns"

describe("autoMapColumns", () => {
  it("matches a Bloomerang-style donor export", () => {
    const headers = [
      "Account Number",
      "Name",
      "First Name",
      "Last Name",
      "Primary Email Address",
      "Primary Phone Number",
      "Primary Street",
      "Primary City",
      "Primary State",
      "Primary ZIP Code",
      "Type",
    ]
    expect(autoMapColumns(headers, "donors", [])).toEqual({
      0: "external_id",
      1: "display_name",
      2: "first_name",
      3: "last_name",
      4: "email",
      5: "phone",
      6: "billing_address",
      7: "city",
      8: "state",
      9: "zip",
      10: "donor_type",
    })
  })

  it("matches a Bloomerang-style gift export", () => {
    const headers = ["Account Number", "Name", "Date", "Amount", "Fund", "Campaign", "Appeal", "Method", "Note"]
    expect(autoMapColumns(headers, "donations", [])).toEqual({
      0: "external_id",
      1: "display_name",
      2: "date",
      3: "amount",
      4: "fund",
      5: "campaign",
      7: "payment_method",
      8: "memo",
    })
  })

  it("ignores capitals, underscores, stray spaces and a byte-order mark", () => {
    expect(autoMapColumns(["﻿Donor_Name ", "  EMAIL  address", "Gift   Amount"], "donors", [])).toEqual({
      0: "display_name",
      1: "email",
      2: "amount",
    })
  })

  it("gives a field to the first column that matches and leaves later ones for the user", () => {
    expect(autoMapColumns(["Email", "Email Address"], "donors", [])).toEqual({ 0: "email" })
  })

  it("leaves out fields the mode does not have", () => {
    expect(autoMapColumns(["Fund", "Phone"], "donors", [])).toEqual({ 1: "phone" })
    expect(autoMapColumns(["Fund", "Phone"], "donations", [])).toEqual({ 0: "fund" })
  })

  it("matches the organisation's own fields by their label, in donors mode only", () => {
    const custom = [{ key: "spouse", label: "Spouse Name" }]
    expect(autoMapColumns(["spouse name"], "donors", custom)).toEqual({ 0: "cf:spouse" })
    expect(autoMapColumns(["spouse name"], "donations", custom)).toEqual({})
  })
})

describe("hasRequiredColumns", () => {
  it("donors need a name, or a first or last name to build one from", () => {
    expect(hasRequiredColumns("donors", { 0: "display_name" })).toBe(true)
    expect(hasRequiredColumns("donors", { 0: "first_name", 1: "last_name" })).toBe(true)
    expect(hasRequiredColumns("donors", { 0: "last_name" })).toBe(true)
    expect(hasRequiredColumns("donors", { 0: "email" })).toBe(false)
  })

  it("gifts need an amount, a date and some way to find the person", () => {
    expect(hasRequiredColumns("donations", { 0: "amount", 1: "date", 2: "email" })).toBe(true)
    expect(hasRequiredColumns("donations", { 0: "amount", 1: "date", 2: "display_name" })).toBe(true)
    expect(hasRequiredColumns("donations", { 0: "amount", 1: "date" })).toBe(false)
    expect(hasRequiredColumns("donations", { 0: "amount", 2: "external_id" })).toBe(false)
  })
})
