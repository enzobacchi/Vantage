import { describe, expect, it } from "vitest"

import { buildDonorCsv, csvFileName, listFileName } from "./csv"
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

describe("formula guard", () => {
  const nameCell = (name: string) => buildDonorCsv([row({ name })], []).split("\n")[1].split(",")[2]

  it.each([
    ["=", "=SUM(A1)"],
    ["+", "+1"],
    ["-", "-1"],
    ["@", "@cmd"],
    ["tab", "\tx"],
    ["carriage return", "\rx"],
  ])("prefixes a name starting with %s", (_label, name) => {
    const csv = buildDonorCsv([row({ name })], [])
    expect(csv).toContain(`'${name}`)
    if (name.startsWith("\r")) expect(csv).toContain(`"'${name}"`)
    else expect(nameCell(name)).toBe(`'${name}`)
  })
  it("guards first, then quotes", () => {
    const csv = buildDonorCsv([row({ name: '=HYPERLINK("x","y")' })], [])
    expect(csv).toContain(`,"'=HYPERLINK(""x"",""y"")",`)
  })
  it("guards a note starting with -", () => {
    expect(buildDonorCsv([row({ notes: "-2 follow up" })], []).endsWith(",'-2 follow up")).toBe(true)
  })
  it("guards an email starting with +", () => {
    expect(buildDonorCsv([row({ email: "+x@example.org" })], []).split("\n")[1]).toContain(",'+x@example.org,")
  })
  it("guards a custom field value starting with =", () => {
    const csv = buildDonorCsv([row({ customFields: { k: "=1+1" } })], [{ key: "k", label: "K" }])
    expect(csv.split("\n")[1].endsWith(",'=1+1")).toBe(true)
  })
  it("guards a custom field label starting with @", () => {
    expect(buildDonorCsv([], [{ key: "k", label: "@Label" }]).split("\n")[0]).toBe(`${HEADER},'@Label`)
  })
  it("leaves a negative total giving and a negative last amount untouched", () => {
    const line = buildDonorCsv([row({ totalLifetimeValue: -50, lastDonationAmount: -5 })], []).split("\n")[1]
    expect(line).toBe("d1,QB-1,Dana Reyes,dana@example.org,FL,1 Main St,-50,2026-06-12,-5,Likes jazz")
  })
  it("leaves a value with the character not at the start untouched", () => {
    expect(buildDonorCsv([row({ name: "a=b" })], []).split("\n")[1]).toContain(",a=b,")
  })
  it("only checks the first character: leading spaces then = is untouched", () => {
    expect(buildDonorCsv([row({ name: "  =x" })], []).split("\n")[1]).toContain(",  =x,")
  })
  it("quotes a cell containing a carriage return", () => {
    expect(buildDonorCsv([row({ notes: "a\rb" })], []).endsWith(',"a\rb"')).toBe(true)
  })
})

describe("csvFileName", () => {
  it("is named by day", () => expect(csvFileName("2026-12-03")).toBe("vantage-donors-2026-12-03.csv"))
})

describe("a list's extra columns", () => {
  const defs = [{ key: "church", label: "Church" }]
  const rows = [row({ customFields: { church: "First" } }), row({ id: "d2", name: "Sam Lee" })]

  it("changes nothing when there are none", () => {
    expect(buildDonorCsv(rows, defs, undefined)).toBe(buildDonorCsv(rows, defs))
    expect(buildDonorCsv(rows, defs, { headers: [], cells: () => [] })).toBe(buildDonorCsv(rows, defs))
  })
  it("adds them after today's columns and the custom fields", () => {
    const out = buildDonorCsv(rows, defs, { headers: ["Tags", "Phone"], cells: (id) => [`t-${id}`, "555 0100"] })
    const lines = out.split("\n")
    expect(lines[0]).toBe(`${HEADER},Church,Tags,Phone`)
    expect(lines[1].endsWith(",First,t-d1,555 0100")).toBe(true)
    expect(lines[2].endsWith(",,t-d2,555 0100")).toBe(true)
  })
  it("guards the new cells against formulas, and quotes them", () => {
    const out = buildDonorCsv(rows, defs, { headers: ["Tags", "Phone"], cells: () => ["=cmd|x", "+1 555 0100"] })
    expect(out.split("\n")[0].endsWith(",Tags,Phone")).toBe(true)
    expect(out.split("\n")[1].endsWith(",'=cmd|x,'+1 555 0100")).toBe(true)
    const quoted = buildDonorCsv([row()], [], { headers: ["Tags"], cells: () => ["Alumni, Board"] })
    expect(quoted.split("\n")[1].endsWith(',"Alumni, Board"')).toBe(true)
  })
  it("fills a short row of cells with blanks, so every line has every column", () => {
    const out = buildDonorCsv([row()], [], { headers: ["Tags", "Phone"], cells: () => ["x"] })
    expect(out.split("\n")[1].endsWith(",x,")).toBe(true)
  })
})

describe("listFileName", () => {
  it("is named by the list and the day", () => {
    expect(listFileName("Board members!", "2026-12-11")).toBe("vantage-board-members-2026-12-11.csv")
  })
  it("falls back to list when the name has nothing a file name can hold", () => {
    expect(listFileName("???", "2026-12-11")).toBe("vantage-list-2026-12-11.csv")
    expect(listFileName("", "2026-12-11")).toBe("vantage-list-2026-12-11.csv")
  })
  it("keeps digits, drops accents and holds the name to a sensible length", () => {
    expect(listFileName("Été 2026 — donors", "2026-12-11")).toBe("vantage-ete-2026-donors-2026-12-11.csv")
    expect(listFileName("a".repeat(200), "2026-12-11")).toBe(`vantage-${"a".repeat(60)}-2026-12-11.csv`)
  })
})
