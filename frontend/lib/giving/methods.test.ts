import { describe, expect, it } from "vitest"

import { PAYMENT_METHODS, SETTABLE_METHODS } from "./types"
import {
  METHOD_GROUP_LABELS,
  SETTABLE_METHOD_OPTIONS,
  groupMethodTotals,
  methodGroup,
  methodLabel,
  sourceLabel,
} from "./methods"

describe("methodLabel", () => {
  const table: [string, string][] = [
    ["check", "Check"],
    ["credit_card", "Credit card"],
    ["debit_card", "Debit card"],
    ["ach", "ACH"],
    ["wire", "Wire"],
    ["bank_transfer", "Bank transfer"],
    ["zelle", "Zelle"],
    ["online", "Online"],
    ["paypal", "PayPal"],
    ["venmo", "Venmo"],
    ["daf", "Donor-advised fund"],
    ["cash", "Cash"],
    ["other", "Other"],
    ["quickbooks", "QuickBooks (no method recorded)"],
  ]
  it.each(table)("%s -> %s", (stored, label) => {
    expect(methodLabel(stored)).toBe(label)
  })

  it("has a label for every stored method", () => {
    for (const m of PAYMENT_METHODS) expect(methodLabel(m)).not.toBe("")
  })

  it("sentence-cases anything unknown", () => {
    expect(methodLabel("gift_card")).toBe("Gift card")
    expect(methodLabel("STOCK")).toBe("Stock")
    expect(methodLabel("  crypto-currency ")).toBe("Crypto currency")
  })

  it("calls an empty value Other", () => {
    expect(methodLabel("")).toBe("Other")
    expect(methodLabel("   ")).toBe("Other")
    expect(methodLabel(null)).toBe("Other")
    expect(methodLabel(undefined)).toBe("Other")
  })
})

describe("methodGroup", () => {
  const table: [string, string][] = [
    ["check", "checks"],
    ["credit_card", "cards"],
    ["debit_card", "cards"],
    ["ach", "bank"],
    ["wire", "bank"],
    ["bank_transfer", "bank"],
    ["zelle", "bank"],
    ["online", "online"],
    ["paypal", "online"],
    ["venmo", "online"],
    ["daf", "daf"],
    ["cash", "cash"],
    ["other", "other"],
    ["quickbooks", "other"],
    ["gift_card", "other"],
    ["", "other"],
  ]
  it.each(table)("%s -> %s", (stored, group) => {
    expect(methodGroup(stored)).toBe(group)
  })

  it("labels the groups", () => {
    expect(METHOD_GROUP_LABELS).toEqual({
      checks: "Checks",
      cards: "Cards",
      bank: "Bank transfers",
      online: "Online",
      daf: "Donor-advised funds",
      cash: "Cash",
      other: "Other",
    })
  })
})

describe("groupMethodTotals", () => {
  it("adds methods into their groups, largest first", () => {
    const rows = groupMethodTotals([
      { method: "credit_card", total: 1000, gifts: 10 },
      { method: "debit_card", total: 500, gifts: 5 },
      { method: "check", total: 3000, gifts: 12 },
      { method: "zelle", total: 100, gifts: 1 },
    ])
    expect(rows.map((r) => [r.key, r.label, r.total, r.gifts])).toEqual([
      ["checks", "Checks", 3000, 12],
      ["cards", "Cards", 1500, 15],
      ["bank", "Bank transfers", 100, 1],
    ])
  })

  it("sizes the bars against the largest group", () => {
    const rows = groupMethodTotals([
      { method: "check", total: 400, gifts: 1 },
      { method: "cash", total: 100, gifts: 1 },
    ])
    expect(rows.map((r) => r.share)).toEqual([1, 0.25])
  })

  it("drops groups with no gifts", () => {
    const rows = groupMethodTotals([
      { method: "check", total: 0, gifts: 0 },
      { method: "cash", total: 50, gifts: 2 },
    ])
    expect(rows.map((r) => r.key)).toEqual(["cash"])
  })

  it("breaks ties by the fixed group order", () => {
    const rows = groupMethodTotals([
      { method: "other", total: 100, gifts: 1 },
      { method: "cash", total: 100, gifts: 1 },
      { method: "venmo", total: 100, gifts: 1 },
      { method: "check", total: 100, gifts: 1 },
    ])
    expect(rows.map((r) => r.key)).toEqual(["checks", "online", "cash", "other"])
  })

  it("puts unknown methods under Other", () => {
    const rows = groupMethodTotals([
      { method: "gift_card", total: 10, gifts: 1 },
      { method: "quickbooks", total: 5, gifts: 1 },
    ])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ key: "other", total: 15, gifts: 2 })
  })

  it("gives share 0 when the largest total is not above zero, and clamps to 0-1", () => {
    expect(groupMethodTotals([{ method: "check", total: -20, gifts: 1 }])[0].share).toBe(0)
    const rows = groupMethodTotals([
      { method: "check", total: 100, gifts: 1 },
      { method: "cash", total: -50, gifts: 1 },
    ])
    expect(rows.map((r) => r.share)).toEqual([1, 0])
  })

  it("returns nothing for nothing", () => {
    expect(groupMethodTotals([])).toEqual([])
  })
})

describe("sourceLabel", () => {
  it("names the known sources", () => {
    expect(sourceLabel("quickbooks")).toBe("QuickBooks")
    expect(sourceLabel("manual")).toBe("Entered by hand")
    expect(sourceLabel("csv_import")).toBe("Spreadsheet import")
    expect(sourceLabel("voice")).toBe("Voice entry")
    expect(sourceLabel("sample")).toBe("Sample data")
  })
  it("sentence-cases others and handles empty", () => {
    expect(sourceLabel("stripe_checkout")).toBe("Stripe checkout")
    expect(sourceLabel("")).toBe("Not recorded")
    expect(sourceLabel(null)).toBe("Not recorded")
    expect(sourceLabel(undefined)).toBe("Not recorded")
  })
})

describe("SETTABLE_METHOD_OPTIONS", () => {
  it("is in the spec's order and covers the settable methods exactly", () => {
    expect(SETTABLE_METHOD_OPTIONS.map((o) => o.label)).toEqual([
      "Check",
      "Cash",
      "Zelle",
      "Wire",
      "Venmo",
      "Donor-advised fund",
      "Other",
    ])
    expect(SETTABLE_METHOD_OPTIONS.map((o) => o.value)).toEqual([...SETTABLE_METHODS])
  })
})
