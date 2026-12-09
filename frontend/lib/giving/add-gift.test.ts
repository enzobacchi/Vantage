import { describe, expect, it } from "vitest"

import {
  ADD_GIFT_HREF,
  addedMessage,
  checkDraft,
  emptyDraft,
  isGiftDate,
  nextDraft,
  parseAmount,
  type AddGiftDraft,
} from "./add-gift"

const DONOR = "3e7e6337-5ddd-40fd-af61-dd14d426b6e6"
const TODAY = "2026-12-09"

function draft(over: Partial<AddGiftDraft> = {}): AddGiftDraft {
  return { ...emptyDraft(TODAY), donorId: DONOR, amount: "50", ...over }
}

describe("parseAmount", () => {
  it("reads plain, dollar-signed and comma-grouped amounts", () => {
    expect(parseAmount("50")).toBe(50)
    expect(parseAmount(" $1,250.50 ")).toBe(1250.5)
    expect(parseAmount("0.01")).toBe(0.01)
    expect(parseAmount("12.")).toBe(12)
    expect(parseAmount(".5")).toBe(0.5)
    expect(parseAmount("1,234.5")).toBe(1234.5)
    expect(parseAmount("1,234,567.89")).toBe(1234567.89)
  })

  it("refuses nothing, zero, negatives, words and more than two decimals", () => {
    for (const text of ["", "  ", "0", "0.00", "-5", "abc", "12.345", "1e3", "5 5", "$", "1,2,3.4.5", "Infinity", "$$5", "0.001"]) {
      expect(parseAmount(text), text).toBeNull()
    }
  })

  it("refuses an amount too large to be a real gift", () => {
    expect(parseAmount("100000000")).toBe(100_000_000)
    expect(parseAmount("100000000.01")).toBeNull()
  })
})

describe("isGiftDate", () => {
  it("accepts real days from 1900 to a year ahead", () => {
    expect(isGiftDate("2026-12-09", TODAY)).toBe(true)
    expect(isGiftDate("1900-01-01", TODAY)).toBe(true)
    expect(isGiftDate("2027-12-09", TODAY)).toBe(true)
    expect(isGiftDate("2024-02-29", TODAY)).toBe(true)
  })

  it("refuses days that do not exist, other shapes and days too far off", () => {
    expect(isGiftDate("2029-02-28", "2028-02-29")).toBe(true)
    for (const text of ["0000-01-01", "202612-09-01", "", "2026-02-30", "2025-02-29", "2026-13-01", "12/09/2026", "2026-1-5", "1899-12-31", "2027-12-10"]) {
      expect(isGiftDate(text, TODAY), text).toBe(false)
    }
  })
})

describe("emptyDraft", () => {
  it("starts on the viewer's own today, by check, with nothing else chosen", () => {
    expect(emptyDraft(TODAY)).toEqual({
      donorId: null,
      amount: "",
      date: TODAY,
      method: "check",
      fundId: null,
      campaignId: null,
      categoryId: null,
      note: "",
    })
  })
})

describe("checkDraft", () => {
  it("turns a complete draft into what is saved", () => {
    const result = checkDraft(draft({ amount: "$1,000", note: "  Christmas offering  ", fundId: "f" }), TODAY)
    expect(result).toEqual({
      ok: true,
      gift: {
        donorId: DONOR,
        amount: 1000,
        date: TODAY,
        method: "check",
        fundId: "f",
        campaignId: null,
        categoryId: null,
        note: "Christmas offering",
      },
    })
  })

  it("saves an empty note as none", () => {
    const result = checkDraft(draft({ note: "   " }), TODAY)
    expect(result.ok && result.gift.note).toBeNull()
  })

  it("names every problem and which field to go to first, in screen order", () => {
    const result = checkDraft(draft({ donorId: null, amount: "0", date: "2026-02-30" }), TODAY)
    expect(result).toEqual({
      ok: false,
      first: "person",
      errors: {
        person: "Choose who gave it.",
        amount: "Enter an amount above zero, like 50 or 1,250.00.",
        date: "Choose the day it was given.",
      },
    })
    const amountOnly = checkDraft(draft({ amount: "" }), TODAY)
    expect(amountOnly.ok === false && amountOnly.first).toBe("amount")
    const dateOnly = checkDraft(draft({ date: "" }), TODAY)
    expect(dateOnly.ok === false && dateOnly.first).toBe("date")
  })

  it("refuses a note longer than 500 characters", () => {
    const result = checkDraft(draft({ note: "x".repeat(501) }), TODAY)
    expect(result.ok === false && result.errors.note).toBe("Keep the note under 500 characters.")
    expect(result.ok === false && result.first).toBe("note")
  })
})

describe("nextDraft", () => {
  it("keeps the day, the method and the labels for the next gift in the stack, and clears the rest", () => {
    const before = draft({ amount: "75", date: "2026-12-01", method: "cash", fundId: "f", campaignId: "c", categoryId: "k", note: "n" })
    expect(nextDraft(before)).toEqual({
      donorId: null,
      amount: "",
      date: "2026-12-01",
      method: "cash",
      fundId: "f",
      campaignId: "c",
      categoryId: "k",
      note: "",
    })
  })
})

describe("addedMessage", () => {
  it("says the amount and who, with cents only when there are some", () => {
    expect(addedMessage(50, "Jane Smith")).toBe("Added $50 from Jane Smith")
    expect(addedMessage(1250.5, "Grace Church")).toBe("Added $1,250.50 from Grace Church")
  })
})

describe("ADD_GIFT_HREF", () => {
  it("opens Giving with the sheet asked for", () => {
    expect(ADD_GIFT_HREF).toBe("/dashboard?view=donations&add=1")
  })
})
