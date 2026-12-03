import { describe, expect, it } from "vitest"

import { buildDonorCsv, csvFileName } from "./csv"
import type { ExportRow } from "./types"

function row(over: Partial<ExportRow> = {}): ExportRow {
  return {
    id: "d1",
    externalId: "QB-1",
    name: "Dana Reyes",
    email: "dana@example.org",
    state: "FL",
    billingAddress: "1 Main St",
    totalLifetimeValue: 1234.5,
    lastDonationDate: "2026-06-12",
    lastDonationAmount: 200,
    notes: "Likes jazz",
    customFields: {},
    ...over,
  }
}

const HEADER = "ID,External ID,Name,Email,State,Billing Address,Total Giving,Last Donation Date,Last Donation Amount,Notes"

describe("buildDonorCsv", () => {
  it("writes v1's headers and one line per row, joined by newlines", () => {
    expect(buildDonorCsv([row()], [])).toBe(
      `${HEADER}\nd1,QB-1,Dana Reyes,dana@example.org,FL,1 Main St,1234.5,2026-06-12,200,Likes jazz`
    )
  })
  it("writes only the header with no rows", () => {
    expect(buildDonorCsv([], [])).toBe(HEADER)
  })
  it("writes nulls as empty", () => {
    const csv = buildDonorCsv(
      [
        row({
          externalId: null,
          email: null,
          state: null,
          billingAddress: null,
          totalLifetimeValue: null,
          lastDonationDate: null,
          lastDonationAmount: null,
          notes: null,
        }),
      ],
      []
    )
    expect(csv.split("\n")[1]).toBe("d1,,Dana Reyes,,,,,,,")
  })
  it("quotes commas, quotes and newlines", () => {
    const csv = buildDonorCsv([row({ name: "Reyes, Dana", notes: 'Said "hi"\nthen left' })], [])
    expect(csv).toContain('"Reyes, Dana"')
    expect(csv).toContain('"Said ""hi""\nthen left"')
  })
  it("adds a column per custom field, in order", () => {
    const defs = [
      { key: "church", label: "Church" },
      { key: "size", label: "Family size" },
    ]
    const csv = buildDonorCsv([row({ customFields: { church: "Grace, Orlando", size: 4 } }), row({ id: "d2" })], defs)
    const [head, a, b] = csv.split("\n")
    expect(head).toBe(`${HEADER},Church,Family size`)
    expect(a.endsWith(',"Grace, Orlando",4')).toBe(true)
    expect(b.endsWith("Likes jazz,,")).toBe(true)
  })
  it("escapes custom labels too", () => {
    expect(buildDonorCsv([], [{ key: "k", label: "A, B" }]).split("\n")[0]).toBe(`${HEADER},"A, B"`)
  })
})

describe("csvFileName", () => {
  it("is named by day", () => expect(csvFileName("2026-12-03")).toBe("vantage-donors-2026-12-03.csv"))
})
