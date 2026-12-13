import { describe, expect, it } from "vitest"

import { checkAmount, checkDate, parseAmount, parseDate, parseDonorType, parseMethod } from "./values"

const TODAY = "2026-12-11"

describe("parseAmount", () => {
  it("reads the way Bloomerang and Excel write money (the amounts SALT's import called invalid)", () => {
    expect(parseAmount("$1,234.56")).toEqual({ ok: true, amount: 1234.56 })
    expect(parseAmount("$50.00")).toEqual({ ok: true, amount: 50 })
    expect(parseAmount("1,000")).toEqual({ ok: true, amount: 1000 })
    expect(parseAmount("$ 25")).toEqual({ ok: true, amount: 25 })
    expect(parseAmount("  $1,250,000.5 ")).toEqual({ ok: true, amount: 1250000.5 })
  })

  it("reads plain numbers", () => {
    expect(parseAmount("50")).toEqual({ ok: true, amount: 50 })
    expect(parseAmount("0.01")).toEqual({ ok: true, amount: 0.01 })
    expect(parseAmount(".5")).toEqual({ ok: true, amount: 0.5 })
    expect(parseAmount("1234.5")).toEqual({ ok: true, amount: 1234.5 })
  })

  it("reads a currency word before or after the number", () => {
    expect(parseAmount("USD 40.00")).toEqual({ ok: true, amount: 40 })
    expect(parseAmount("40.00 USD")).toEqual({ ok: true, amount: 40 })
    expect(parseAmount("US$40")).toEqual({ ok: true, amount: 40 })
  })

  it("accepts extra decimal places only when they are zeros", () => {
    expect(parseAmount("50.000")).toEqual({ ok: true, amount: 50 })
    expect(parseAmount("12.345")).toEqual({ ok: false, problem: "decimals" })
  })

  it("names a refund or negative amount, however it is written", () => {
    for (const text of ["-50", "-$50.00", "$-50.00", "($50.00)", "(50)", "50-", "−50"]) {
      expect(parseAmount(text), text).toEqual({ ok: false, problem: "negative" })
    }
  })

  it("names an empty cell, a zero and a number that is too large", () => {
    expect(parseAmount("")).toEqual({ ok: false, problem: "empty" })
    expect(parseAmount("   ")).toEqual({ ok: false, problem: "empty" })
    expect(parseAmount(null)).toEqual({ ok: false, problem: "empty" })
    expect(parseAmount("0")).toEqual({ ok: false, problem: "zero" })
    expect(parseAmount("$0.00")).toEqual({ ok: false, problem: "zero" })
    expect(parseAmount("100,000,001")).toEqual({ ok: false, problem: "too_large" })
  })

  it("refuses anything that is not clearly an amount, rather than guess", () => {
    for (const text of ["abc", "$", "12abc", "1,23", "1.234,56", "1 000", "12.34.56", "1e3", "Infinity", "$$5", "five"]) {
      expect(parseAmount(text), text).toEqual({ ok: false, problem: "not_a_number" })
    }
  })
})

describe("checkAmount (the server's check of a number sent by the browser)", () => {
  it("passes a positive amount in cents", () => {
    expect(checkAmount(1234.56)).toEqual({ ok: true, amount: 1234.56 })
  })

  it("refuses what is not a usable number", () => {
    expect(checkAmount(Number.NaN)).toEqual({ ok: false, problem: "not_a_number" })
    expect(checkAmount("50")).toEqual({ ok: false, problem: "not_a_number" })
    expect(checkAmount(null)).toEqual({ ok: false, problem: "not_a_number" })
    expect(checkAmount(Number.POSITIVE_INFINITY)).toEqual({ ok: false, problem: "not_a_number" })
    expect(checkAmount(0)).toEqual({ ok: false, problem: "zero" })
    expect(checkAmount(-5)).toEqual({ ok: false, problem: "negative" })
    expect(checkAmount(1.005)).toEqual({ ok: false, problem: "decimals" })
    expect(checkAmount(100_000_001)).toEqual({ ok: false, problem: "too_large" })
  })
})

describe("parseDate", () => {
  it("reads US dates with a four-digit year", () => {
    expect(parseDate("3/5/2024", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
    expect(parseDate("03/05/2024", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
    expect(parseDate("12-31-2023", TODAY)).toEqual({ ok: true, date: "2023-12-31" })
    expect(parseDate("1.2.2020", TODAY)).toEqual({ ok: true, date: "2020-01-02" })
  })

  it("reads a two-digit year as this century, unless that would be past next year", () => {
    expect(parseDate("1/5/24", TODAY)).toEqual({ ok: true, date: "2024-01-05" })
    expect(parseDate("1/5/27", TODAY)).toEqual({ ok: true, date: "2027-01-05" })
    expect(parseDate("1/5/98", TODAY)).toEqual({ ok: true, date: "1998-01-05" })
  })

  it("reads year-first dates", () => {
    expect(parseDate("2024-03-05", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
    expect(parseDate("2024/3/5", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
  })

  it("reads month names", () => {
    expect(parseDate("Jan 5, 2024", TODAY)).toEqual({ ok: true, date: "2024-01-05" })
    expect(parseDate("January 5 2024", TODAY)).toEqual({ ok: true, date: "2024-01-05" })
    expect(parseDate("5 Jan 2024", TODAY)).toEqual({ ok: true, date: "2024-01-05" })
    expect(parseDate("5-Sep-24", TODAY)).toEqual({ ok: true, date: "2024-09-05" })
    expect(parseDate("Sept. 5, 2024", TODAY)).toEqual({ ok: true, date: "2024-09-05" })
  })

  it("ignores a time after the date and never shifts the day", () => {
    expect(parseDate("3/5/2024 12:00:00 AM", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
    expect(parseDate("2024-03-05T23:59:59Z", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
    expect(parseDate("2024-03-05 00:00", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
    expect(parseDate("12/31/2023 11:30 PM", TODAY)).toEqual({ ok: true, date: "2023-12-31" })
  })

  it("refuses a day that does not exist", () => {
    expect(parseDate("2/30/2024", TODAY)).toEqual({ ok: false, problem: "not_a_date" })
    expect(parseDate("2023-02-29", TODAY)).toEqual({ ok: false, problem: "not_a_date" })
    expect(parseDate("13/45/2024", TODAY)).toEqual({ ok: false, problem: "not_a_date" })
  })

  it("refuses day-first dates rather than read some rows as month-first", () => {
    expect(parseDate("25/12/2024", TODAY)).toEqual({ ok: false, problem: "not_a_date" })
  })

  it("refuses text that is not a date", () => {
    for (const text of ["yesterday", "45296", "2024", "3/2024", "Q1 2024", "abc"]) {
      expect(parseDate(text, TODAY), text).toEqual({ ok: false, problem: "not_a_date" })
    }
  })

  it("names an empty cell", () => {
    expect(parseDate("", TODAY)).toEqual({ ok: false, problem: "empty" })
    expect(parseDate(undefined, TODAY)).toEqual({ ok: false, problem: "empty" })
  })

  it("refuses a day before 1900 or more than a year ahead", () => {
    expect(parseDate("1/1/1899", TODAY)).toEqual({ ok: false, problem: "out_of_range" })
    expect(parseDate("12/12/2027", TODAY)).toEqual({ ok: false, problem: "out_of_range" })
    expect(parseDate("12/11/2027", TODAY)).toEqual({ ok: true, date: "2027-12-11" })
  })
})

describe("checkDate (the server's check of a day sent by the browser)", () => {
  it("passes a real day in range and nothing else", () => {
    expect(checkDate("2024-03-05", TODAY)).toEqual({ ok: true, date: "2024-03-05" })
    expect(checkDate("3/5/2024", TODAY)).toEqual({ ok: false, problem: "not_a_date" })
    expect(checkDate("2024-02-30", TODAY)).toEqual({ ok: false, problem: "not_a_date" })
    expect(checkDate(20240305, TODAY)).toEqual({ ok: false, problem: "not_a_date" })
    expect(checkDate("2099-01-01", TODAY)).toEqual({ ok: false, problem: "out_of_range" })
  })
})

describe("parseMethod", () => {
  it("keeps the database's own words", () => {
    for (const method of ["check", "cash", "zelle", "wire", "venmo", "daf", "credit_card", "debit_card", "paypal", "ach", "bank_transfer", "online", "other"]) {
      expect(parseMethod(method), method).toBe(method)
    }
  })

  it("reads how other systems write them", () => {
    expect(parseMethod("Credit Card")).toBe("credit_card")
    expect(parseMethod("Visa")).toBe("credit_card")
    expect(parseMethod("AMEX")).toBe("credit_card")
    expect(parseMethod("Debit Card")).toBe("debit_card")
    expect(parseMethod("Check #1042")).toBe("check")
    expect(parseMethod("Cheque")).toBe("check")
    expect(parseMethod("eCheck")).toBe("ach")
    expect(parseMethod("ACH")).toBe("ach")
    expect(parseMethod("EFT")).toBe("ach")
    expect(parseMethod("Direct Debit")).toBe("ach")
    expect(parseMethod("Bank Transfer")).toBe("bank_transfer")
    expect(parseMethod("Wire Transfer")).toBe("wire")
    expect(parseMethod("PayPal")).toBe("paypal")
    expect(parseMethod("Online")).toBe("online")
    expect(parseMethod("Give Lively")).toBe("online")
    expect(parseMethod("Stripe")).toBe("online")
    expect(parseMethod("Donor Advised Fund")).toBe("daf")
    expect(parseMethod("Donor-Advised Fund")).toBe("daf")
    expect(parseMethod("Cash")).toBe("cash")
  })

  it("files anything else, and QuickBooks' own marker, under other", () => {
    expect(parseMethod("In Kind")).toBe("other")
    expect(parseMethod("Stock")).toBe("other")
    expect(parseMethod("quickbooks")).toBe("other")
    expect(parseMethod("")).toBe("other")
    expect(parseMethod(null)).toBe("other")
  })
})

describe("parseDonorType", () => {
  it("reads the four kinds and their common names", () => {
    expect(parseDonorType("Individual")).toBe("individual")
    expect(parseDonorType("Organization")).toBe("corporate")
    expect(parseDonorType("Business")).toBe("corporate")
    expect(parseDonorType("Church")).toBe("church")
    expect(parseDonorType("School")).toBe("school")
  })

  it("answers nothing for an empty or unknown kind, so an update leaves the kind on file alone", () => {
    expect(parseDonorType("")).toBeNull()
    expect(parseDonorType("Major donor")).toBeNull()
    expect(parseDonorType(null)).toBeNull()
  })
})
