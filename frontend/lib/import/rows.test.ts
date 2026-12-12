import { describe, expect, it } from "vitest"

import { readDonorRows, readGiftRows } from "./rows"

const TODAY = "2026-12-11"

/** Name, Account Number, Email, Phone, Amount, Date, Method, Note */
const DONOR_MAP = {
  0: "display_name",
  1: "external_id",
  2: "email",
  3: "phone",
  4: "amount",
  5: "date",
  6: "payment_method",
  7: "memo",
}

describe("readDonorRows", () => {
  it("reads a person and their gift, numbering rows as the spreadsheet does (the header is row 1)", () => {
    const result = readDonorRows(
      [["Ruth Alvarez", "A-1", "ruth@example.org", "555-0100", "$1,234.56", "3/5/2024", "Credit Card", "Spring appeal"]],
      DONOR_MAP,
      TODAY
    )
    expect(result.problems).toEqual([])
    expect(result.rows).toEqual([
      {
        row: 2,
        display_name: "Ruth Alvarez",
        external_id: "A-1",
        email: "ruth@example.org",
        phone: "555-0100",
        gift: { amount: 1234.56, date: "2024-03-05", earlier: 0, payment_method: "Credit Card", memo: "Spring appeal" },
      },
    ])
    expect(result.counts).toEqual({ rows: 1, people: 1, gifts: 1 })
  })

  it("keeps the person and leaves out only the gift when the amount cannot be read", () => {
    const result = readDonorRows([["Ruth Alvarez", "", "", "", "twelve", "3/5/2024", "", ""]], DONOR_MAP, TODAY)
    expect(result.rows).toEqual([{ row: 2, display_name: "Ruth Alvarez" }])
    expect(result.problems).toEqual([
      { row: 2, kind: "amount", effect: "gift", message: '"twelve" isn\'t an amount.' },
    ])
    expect(result.counts).toEqual({ rows: 1, people: 1, gifts: 0 })
  })

  it("leaves out the gift when it has an amount but no readable date", () => {
    const result = readDonorRows(
      [
        ["Ruth Alvarez", "", "", "", "50", "", "", ""],
        ["Sam Okafor", "", "", "", "50", "2/30/2024", "", ""],
      ],
      DONOR_MAP,
      TODAY
    )
    expect(result.rows.map((r) => r.gift)).toEqual([undefined, undefined])
    expect(result.problems).toEqual([
      { row: 2, kind: "date", effect: "gift", message: "The gift has no date." },
      { row: 3, kind: "date", effect: "gift", message: '"2/30/2024" isn\'t a date we can read. Write it like 3/15/2024.' },
    ])
  })

  it("treats a person with no amount as a person with no gift, not a problem", () => {
    const result = readDonorRows([["Ruth Alvarez", "", "", "", "", "3/5/2024", "", ""]], DONOR_MAP, TODAY)
    expect(result.rows).toEqual([{ row: 2, display_name: "Ruth Alvarez" }])
    expect(result.problems).toEqual([])
  })

  it("builds the name from first and last name when there is no name column", () => {
    const result = readDonorRows(
      [
        ["Ruth", "Alvarez"],
        ["", "Okafor"],
      ],
      { 0: "first_name", 1: "last_name" },
      TODAY
    )
    expect(result.rows).toEqual([
      { row: 2, display_name: "Ruth Alvarez", first_name: "Ruth", last_name: "Alvarez" },
      { row: 3, display_name: "Okafor", last_name: "Okafor" },
    ])
  })

  it("leaves out a row with no name at all", () => {
    const result = readDonorRows([["", "A-9", "who@example.org", "", "50", "3/5/2024", "", ""]], DONOR_MAP, TODAY)
    expect(result.rows).toEqual([])
    expect(result.problems).toEqual([{ row: 2, kind: "no_name", effect: "row", message: "The row has no name." }])
    expect(result.counts).toEqual({ rows: 1, people: 0, gifts: 0 })
  })

  it("skips blank rows without losing the spreadsheet's row numbers", () => {
    const result = readDonorRows(
      [
        ["Ruth Alvarez", "", "", "", "", "", "", ""],
        ["", " ", "", "", "", "", "", ""],
        [""],
        ["Sam Okafor", "", "", "", "", "", "", ""],
      ],
      DONOR_MAP,
      TODAY
    )
    expect(result.rows.map((r) => [r.row, r.display_name])).toEqual([
      [2, "Ruth Alvarez"],
      [5, "Sam Okafor"],
    ])
    expect(result.counts.rows).toBe(2)
  })

  it("takes off the quote our own exports put before a cell that starts with +, -, = or @", () => {
    const result = readDonorRows([["Ruth Alvarez", "", "", "'+1 555 0100", "", "", "", ""]], DONOR_MAP, TODAY)
    expect(result.rows).toEqual([{ row: 2, display_name: "Ruth Alvarez", phone: "+1 555 0100" }])
  })

  it("collects the organisation's own fields", () => {
    const result = readDonorRows([["Ruth Alvarez", "Paul", ""]], { 0: "display_name", 1: "cf:spouse", 2: "cf:church" }, TODAY)
    expect(result.rows).toEqual([{ row: 2, display_name: "Ruth Alvarez", custom_fields: { spouse: "Paul" } }])
  })
})

/** Account Number, Email, Name, Amount, Date, Method, Note, Fund, Campaign, Category */
const GIFT_MAP = {
  0: "external_id",
  1: "email",
  2: "display_name",
  3: "amount",
  4: "date",
  5: "payment_method",
  6: "memo",
  7: "fund",
  8: "campaign",
  9: "category",
}

describe("readGiftRows", () => {
  it("reads a gift with a dollar sign and a US date", () => {
    const result = readGiftRows(
      [["A-1", "ruth@example.org", "Ruth Alvarez", "$1,234.56", "12/31/2023", "ACH", "Year end", "General", "Year-end 2023", "Unrestricted"]],
      GIFT_MAP,
      TODAY
    )
    expect(result.problems).toEqual([])
    expect(result.rows).toEqual([
      {
        row: 2,
        external_id: "A-1",
        email: "ruth@example.org",
        display_name: "Ruth Alvarez",
        amount: 1234.56,
        date: "2023-12-31",
        earlier: 0,
        payment_method: "ACH",
        memo: "Year end",
        fund: "General",
        campaign: "Year-end 2023",
        category: "Unrestricted",
      },
    ])
    expect(result.counts).toEqual({ rows: 1, gifts: 1 })
  })

  it("leaves out a row whose amount is missing, a refund, or unreadable, and says which", () => {
    const result = readGiftRows(
      [
        ["A-1", "", "", "", "3/5/2024"],
        ["A-1", "", "", "($25.00)", "3/5/2024"],
        ["A-1", "", "", "n/a", "3/5/2024"],
      ],
      GIFT_MAP,
      TODAY
    )
    expect(result.rows).toEqual([])
    expect(result.problems).toEqual([
      { row: 2, kind: "amount", effect: "row", message: "The row has no amount." },
      { row: 3, kind: "amount", effect: "row", message: '"($25.00)" is a refund or a negative amount.' },
      { row: 4, kind: "amount", effect: "row", message: '"n/a" isn\'t an amount.' },
    ])
  })

  it("leaves out a row whose date is missing, unreadable or out of range", () => {
    const result = readGiftRows(
      [
        ["A-1", "", "", "50", ""],
        ["A-1", "", "", "50", "soon"],
        ["A-1", "", "", "50", "1/1/2099"],
      ],
      GIFT_MAP,
      TODAY
    )
    expect(result.problems.map((p) => [p.row, p.kind, p.effect])).toEqual([
      [2, "date", "row"],
      [3, "date", "row"],
      [4, "date", "row"],
    ])
    expect(result.problems[2].message).toBe('"1/1/2099" is before 1900 or more than a year from now.')
  })

  it("leaves out a row with nothing to find the person by", () => {
    const result = readGiftRows([["", "", "", "50", "3/5/2024"]], GIFT_MAP, TODAY)
    expect(result.problems).toEqual([
      { row: 2, kind: "no_person", effect: "row", message: "The row has no name, email or ID to find the person by." },
    ])
  })

  it("reports every problem a row has", () => {
    const result = readGiftRows([["", "", "", "x", "y"]], GIFT_MAP, TODAY)
    expect(result.problems.map((p) => p.kind)).toEqual(["amount", "date", "no_person"])
    expect(result.counts).toEqual({ rows: 1, gifts: 0 })
  })
})

describe("readDonorRows: one person on several rows", () => {
  const map = { 0: "external_id", 1: "display_name", 2: "email", 3: "amount", 4: "date" }

  it("counts a person once however many rows they are on", () => {
    const result = readDonorRows(
      [
        ["A-1", "Ada Lovelace", "ada@example.test", "$1,234.56", "3/15/2024"],
        ["A-1", "Ada Lovelace", "ada@example.test", "$50.00", "4/15/2024"],
        ["A-1", "Ada Lovelace", "", "$50.00", "5/15/2024"],
        ["", "Bo Diddley", "", "", ""],
        ["", "Bo Diddley", "", "", ""],
      ],
      map,
      "2026-12-11"
    )
    expect(result.rows).toHaveLength(5)
    expect(result.counts).toEqual({ rows: 5, people: 2, gifts: 3 })
  })
})

describe("how many identical gifts came earlier in the file", () => {
  it("gift history counts the same person, day and amount, whatever the capitals", () => {
    const map = { 0: "external_id", 1: "amount", 2: "date" }
    const { rows } = readGiftRows(
      [
        ["A-1", "$50.00", "3/1/2026"],
        ["B-2", "$50.00", "3/1/2026"],
        ["a-1", "50", "2026-03-01"],
        ["A-1", "$50.00", "3/2/2026"],
        ["A-1", "$50.00", "3/1/2026"],
      ],
      map,
      "2026-12-11"
    )
    expect(rows.map((r) => r.earlier)).toEqual([0, 0, 1, 0, 2])
  })

  it("a donors file counts them on the gift", () => {
    const map = { 0: "display_name", 1: "email", 2: "amount", 3: "date" }
    const { rows } = readDonorRows(
      [
        ["Ada Lovelace", "ada@example.test", "$50", "3/1/2026"],
        ["Ada Lovelace", "ada@example.test", "$50", "3/1/2026"],
        ["Ada Lovelace", "", "$50", "3/1/2026"],
        ["Ada Lovelace", "ada@example.test", "not money", "3/1/2026"],
        ["Ada Lovelace", "ADA@example.test", "$50", "3/1/2026"],
      ],
      map,
      "2026-12-11"
    )
    expect(rows.map((r) => r.gift?.earlier)).toEqual([0, 1, 0, undefined, 2])
  })
})
