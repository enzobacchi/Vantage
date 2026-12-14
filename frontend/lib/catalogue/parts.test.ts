import { describe, expect, it } from "vitest"
import {
  availableParts,
  DEFAULT_COLUMNS,
  MAX_COLUMNS,
  partOf,
  PARTS,
  PERSON_MIN_WIDTH,
  TICK_WIDTH,
  type PartId,
} from "./parts"

describe("the catalogue", () => {
  it("lists the ten parts in catalogue order", () => {
    expect(PARTS.map((p) => p.id)).toEqual([
      "given_this_year", "last_gift", "lifetime", "first_gift", "meter",
      "stand", "owner", "tags", "email", "phone",
    ])
  })

  it("has the default columns, the cap and the fixed widths", () => {
    expect(DEFAULT_COLUMNS).toEqual(["given_this_year", "last_gift", "meter", "stand", "owner"])
    expect(MAX_COLUMNS).toBe(8)
    expect(PERSON_MIN_WIDTH).toBe(208)
    expect(TICK_WIDTH).toBe(52)
  })

  const table: Array<{
    id: PartId
    label: string
    kind: string
    group: string
    source: string
    width: number
    align: string
    csvHeader: string | null
    conditions: string[]
    needs?: string
  }> = [
    { id: "given_this_year", label: "Given this year", kind: "money", group: "giving", source: "page", width: 108, align: "right", csvHeader: "Given This Year", conditions: ["gave", "no_gift"] },
    { id: "last_gift", label: "Last gift", kind: "gift", group: "giving", source: "index", width: 152, align: "left", csvHeader: null, conditions: ["last_gift_amount", "last_gift_date"] },
    { id: "lifetime", label: "Lifetime giving", kind: "money", group: "giving", source: "page", width: 124, align: "right", csvHeader: null, conditions: ["lifetime"] },
    { id: "first_gift", label: "First gift", kind: "gift", group: "giving", source: "page", width: 132, align: "left", csvHeader: "First Gift", conditions: ["first_gift"] },
    { id: "meter", label: "Meter", kind: "meter", group: "relationship", source: "standing", width: 148, align: "left", csvHeader: "Meter", conditions: [], needs: "touchpoint_meter" },
    { id: "stand", label: "Where they stand", kind: "label", group: "relationship", source: "standing", width: 148, align: "left", csvHeader: "Where They Stand", conditions: [] },
    { id: "owner", label: "Owner", kind: "person", group: "relationship", source: "index", width: 124, align: "left", csvHeader: "Owner", conditions: ["owner"] },
    { id: "tags", label: "Tags", kind: "tags", group: "relationship", source: "page", width: 200, align: "left", csvHeader: "Tags", conditions: ["tagged"] },
    { id: "email", label: "Email", kind: "text", group: "contact", source: "page", width: 220, align: "left", csvHeader: null, conditions: [] },
    { id: "phone", label: "Phone", kind: "text", group: "contact", source: "page", width: 148, align: "left", csvHeader: "Phone", conditions: [] },
  ]

  for (const row of table) {
    it(`defines ${row.id} as in the table`, () => {
      const part = partOf(row.id)
      expect(part).not.toBeNull()
      expect(part?.label).toBe(row.label)
      expect(part?.kind).toBe(row.kind)
      expect(part?.group).toBe(row.group)
      expect(part?.source).toBe(row.source)
      expect(part?.width).toBe(row.width)
      expect(part?.align).toBe(row.align)
      expect(part?.csvHeader).toBe(row.csvHeader)
      expect(part?.conditions).toEqual(row.conditions)
      expect(part?.needs).toBe(row.needs)
    })
  }

  it("only the meter needs the touchpoint meter", () => {
    expect(PARTS.filter((p) => p.needs).map((p) => p.id)).toEqual(["meter"])
  })
})

describe("partOf", () => {
  it("returns null for an unknown id", () => {
    expect(partOf("nope")).toBeNull()
  })
})

describe("availableParts", () => {
  it("leaves out the meter when meters are off", () => {
    const ids = availableParts({ meter: false }).map((p) => p.id)
    expect(ids).not.toContain("meter")
    expect(ids).toHaveLength(9)
  })

  it("returns every part when meters are on", () => {
    expect(availableParts({ meter: true })).toHaveLength(10)
  })
})
