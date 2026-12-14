import { describe, expect, it } from "vitest"

import type { PageValues } from "./cells"
import { exportCells, exportHeaders, exportParts, fetchedExportParts } from "./export"

describe("exportParts", () => {
  it("keeps only columns the Donors file does not already have, in catalogue order", () => {
    // Last gift, Lifetime giving and Email are in today's file already.
    expect(exportParts(["phone", "email", "tags", "lifetime", "last_gift", "given_this_year"])).toEqual([
      "given_this_year",
      "tags",
      "phone",
    ])
  })
  it("is empty when every column is already in the file", () => {
    expect(exportParts(["last_gift", "lifetime", "email"])).toEqual([])
  })
  it("names the headers", () => {
    expect(exportHeaders(["owner", "stand", "meter", "first_gift"])).toEqual(["First Gift", "Meter", "Where They Stand", "Owner"])
  })
  it("leaves field columns out: the file already has the custom fields", () => {
    expect(exportParts(["field:a1", "tags"])).toEqual(["tags"])
    expect(exportHeaders(["field:a1", "tags"])).toEqual(["Tags"])
    expect(fetchedExportParts(["field:a1", "tags"])).toEqual(["tags"])
  })
  it("asks the server only for the fetched ones", () => {
    expect(fetchedExportParts(["owner", "stand", "meter", "first_gift", "tags", "email"])).toEqual(["first_gift", "tags"])
  })
})

describe("exportCells", () => {
  const values: PageValues = {
    given_this_year: { a: 600, b: 0 },
    first_gift: { a: { date: "2024-06-15", amount: 25 }, b: { date: "2023-01-02", amount: null }, c: null },
    tags: { a: ["Alumni", "Board"], b: [] },
    phone: { a: "701 555 0100", b: null },
  }
  const local = { stand: (id: string) => `stand:${id}`, owner: () => "Tessa Teammate", meter: () => "" }

  it("writes one cell per extra column, in the headers' order", () => {
    expect(exportCells(["phone", "tags", "owner", "stand", "first_gift", "given_this_year"], "a", values, local)).toEqual([
      "600",
      "2024-06-15 - $25",
      "stand:a",
      "Tessa Teammate",
      "Alumni; Board",
      "701 555 0100",
    ])
  })
  it("writes a plain number for money, a day alone for a gift with no amount, and nothing for nothing", () => {
    expect(exportCells(["given_this_year", "first_gift", "tags", "phone"], "b", values, local)).toEqual(["0", "2023-01-02", "", ""])
    expect(exportCells(["given_this_year", "first_gift", "tags", "phone"], "c", values, local)).toEqual(["", "", "", ""])
  })
  it("writes nothing for a column held in the browser that has no writer", () => {
    expect(exportCells(["meter", "stand"], "a", values, { meter: () => "12 / 20" })).toEqual(["12 / 20", ""])
  })

  it("writes Vantage's own middle dots as hyphens, so the file needs no byte-order mark", () => {
    expect(exportCells(["meter"], "a", values, { meter: () => "20 of 20 · Ready" })).toEqual(["20 of 20 - Ready"])
    expect(exportCells(["first_gift"], "a", values, {}).join("")).toMatch(/^[\x20-\x7e]+$/)
  })
})
