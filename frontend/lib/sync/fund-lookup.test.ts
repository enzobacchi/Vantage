import { describe, expect, it } from "vitest"

import { buildFundLookup, missingFundNames } from "./fund-lookup"

describe("buildFundLookup", () => {
  it("finds a fund by its name without regard to case or outer spaces", () => {
    const lookup = buildFundLookup([{ id: "a", name: " General Fund " }])
    expect(lookup.get("general fund")).toBe("a")
  })

  it("finds a renamed fund by the name QuickBooks still sends", () => {
    const lookup = buildFundLookup([{ id: "a", name: "Where needed most", qb_name: "General" }])
    expect(lookup.get("general")).toBe("a")
    expect(lookup.get("where needed most")).toBe("a")
  })

  it("lets a fund's own name win over another fund's remembered name", () => {
    const rows = [
      { id: "old", name: "Where needed most", qb_name: "General" },
      { id: "new", name: "General", qb_name: null },
    ]
    expect(buildFundLookup(rows).get("general")).toBe("new")
    expect(buildFundLookup([...rows].reverse()).get("general")).toBe("new")
  })

  it("keeps the first fund when two remember the same QuickBooks name", () => {
    const lookup = buildFundLookup([
      { id: "a", name: "One", qb_name: "Shared" },
      { id: "b", name: "Two", qb_name: "shared" },
    ])
    expect(lookup.get("shared")).toBe("a")
  })

  it("works for rows read before the column existed", () => {
    const lookup = buildFundLookup([{ id: "a", name: "General" }])
    expect([...lookup.entries()]).toEqual([["general", "a"]])
  })

  it("ignores an empty remembered name", () => {
    const lookup = buildFundLookup([{ id: "a", name: "General", qb_name: "  " }])
    expect(lookup.size).toBe(1)
  })
})

describe("missingFundNames", () => {
  it("returns only names no fund answers to, once each, as first written", () => {
    const lookup = buildFundLookup([{ id: "a", name: "Where needed most", qb_name: "General" }])
    const missing = missingFundNames(["General", "Building", "BUILDING", null, "", "where needed most"], lookup)
    expect([...missing.entries()]).toEqual([["building", "Building"]])
  })

  it("does not recreate the old name of a renamed fund", () => {
    const lookup = buildFundLookup([{ id: "a", name: "Roof", qb_name: "Building" }])
    expect(missingFundNames(["Building"], lookup).size).toBe(0)
  })
})
