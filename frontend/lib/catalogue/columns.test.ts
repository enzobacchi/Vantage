import { describe, expect, it } from "vitest"
import {
  checkColumnShapes,
  checkColumns,
  pageParts,
  readColumns,
  sameColumns,
  tableMinWidth,
  toggleColumn,
} from "./columns"
import type { FieldDef } from "@/lib/reports-v2/fields"
import { DEFAULT_COLUMNS, PARTS } from "./parts"

const F = (id: string, kind: FieldDef["kind"], label = id): FieldDef => ({ id, key: id, label, kind, choices: [] })
const church = F("c1", "text")
const pledge = F("c2", "number")
const since = F("c3", "date")
const level = F("c4", "choice")
const fields = [church, pledge, since, level]

describe("tableMinWidth", () => {
  it("adds the tick, the person and every column", () => {
    expect(tableMinWidth(DEFAULT_COLUMNS, false, [])).toBe(940)
    expect(tableMinWidth(["given_this_year", "last_gift", "stand", "owner"], false, [])).toBe(792)
  })

  it("is 48 less on a phone", () => {
    expect(tableMinWidth(DEFAULT_COLUMNS, true, [])).toBe(892)
  })

  it("is the tick and the person alone with no columns", () => {
    expect(tableMinWidth([], false, [])).toBe(260)
  })
})

describe("readColumns", () => {
  it("falls back to the defaults when nothing usable is stored", () => {
    expect(readColumns(null, { meter: true }, [])).toEqual({ columns: [...DEFAULT_COLUMNS], dropped: 0 })
    expect(readColumns("x", { meter: true }, []).columns).toEqual([...DEFAULT_COLUMNS])
  })

  it("drops the meter from the defaults when meters are off", () => {
    expect(readColumns(null, { meter: false }, []).columns).not.toContain("meter")
  })

  it("leaves out the meter without counting it when meters are off", () => {
    expect(readColumns(["meter", "email"], { meter: false }, [])).toEqual({ columns: ["email"], dropped: 0 })
  })

  it("counts entries that are not a known column, and leaves a repeat out without counting it", () => {
    expect(readColumns(["email", "nope", "email", 7, "phone"], { meter: true }, [])).toEqual({
      columns: ["email", "phone"],
      dropped: 2,
    })
    expect(readColumns(["email", "email"], { meter: true }, [])).toEqual({ columns: ["email"], dropped: 0 })
  })

  it("accepts an empty list", () => {
    expect(readColumns([], { meter: true }, [])).toEqual({ columns: [], dropped: 0 })
  })

  it("keeps the stored order", () => {
    expect(readColumns(["phone", "email"], { meter: true }, []).columns).toEqual(["phone", "email"])
  })

  it("keeps at most eight columns", () => {
    expect(readColumns(PARTS.map((p) => p.id), { meter: true }, []).columns).toHaveLength(8)
  })
})

describe("checkColumns", () => {
  it("accepts an empty list", () => {
    expect(checkColumns([], [])).toEqual([])
  })

  it("accepts known ids", () => {
    expect(checkColumns(["phone", "email"], [])).toEqual(["phone", "email"])
  })

  it("rejects duplicates, unknown ids, non-arrays and too many", () => {
    expect(checkColumns(["email", "email"], [])).toBeNull()
    expect(checkColumns(["nope"], [])).toBeNull()
    expect(checkColumns([7], [])).toBeNull()
    expect(checkColumns("email", [])).toBeNull()
    expect(checkColumns(null, [])).toBeNull()
    expect(checkColumns(PARTS.map((p) => p.id), [])).toBeNull()
  })
})

describe("toggleColumn", () => {
  it("turns a column on in catalogue order", () => {
    expect(toggleColumn(["phone"], "email", true, [])).toEqual(["email", "phone"])
  })

  it("returns the same array at the cap", () => {
    const eight = PARTS.slice(0, 8).map((p) => p.id)
    expect(toggleColumn(eight, "phone", true, [])).toBe(eight)
  })

  it("returns the same array when the column is already on", () => {
    const cols = ["email" as const]
    expect(toggleColumn(cols, "email", true, [])).toBe(cols)
  })

  it("turns a column off", () => {
    expect(toggleColumn(["email", "phone"], "email", false, [])).toEqual(["phone"])
  })
})

describe("sameColumns", () => {
  it("is true for the same ids in the same order", () => {
    expect(sameColumns(["email", "phone"], ["email", "phone"])).toBe(true)
  })

  it("is false for a different order or length", () => {
    expect(sameColumns(["email", "phone"], ["phone", "email"])).toBe(false)
    expect(sameColumns(["email"], ["email", "phone"])).toBe(false)
  })
})

describe("pageParts", () => {
  it("keeps only the parts fetched for the rows on screen, in the order given", () => {
    expect(pageParts(["last_gift", "tags", "owner", "phone"], [])).toEqual(["tags", "phone"])
  })
})

describe("field columns", () => {
  it("leaves out a stored field that is gone and counts it", () => {
    expect(readColumns(["lifetime", "field:gone"], { meter: true }, fields)).toEqual({
      columns: ["lifetime"],
      dropped: 1,
    })
    expect(readColumns(["lifetime", "field:c1"], { meter: true }, fields).columns).toEqual(["lifetime", "field:c1"])
  })

  it("checkColumns refuses a field id that is not the organisation's", () => {
    expect(checkColumns(["field:other"], fields)).toBeNull()
    expect(checkColumns(["field:c1"], [])).toBeNull()
    expect(checkColumns(["field:c1", "field:c1"], fields)).toBeNull()
  })

  it("checkColumns accepts eight mixed columns, and not nine", () => {
    const eight = ["email", "phone", "tags", "lifetime", "field:c1", "field:c2", "field:c3", "field:c4"]
    expect(checkColumns(eight, fields)).toEqual(eight)
    expect(checkColumns([...eight, "owner"], fields)).toBeNull()
  })

  it("toggleColumn puts fields after every part, in the fields' order, however they were ticked", () => {
    let cols = toggleColumn([], "field:c3", true, fields)
    cols = toggleColumn(cols, "field:c1", true, fields)
    cols = toggleColumn(cols, "phone", true, fields)
    cols = toggleColumn(cols, "email", true, fields)
    expect(cols).toEqual(["email", "phone", "field:c1", "field:c3"])
    expect(toggleColumn(cols, "field:c1", false, fields)).toEqual(["email", "phone", "field:c3"])
  })

  it("pageParts includes field columns", () => {
    expect(pageParts(["last_gift", "field:c1", "tags", "field:gone"], fields)).toEqual(["field:c1", "tags"])
  })

  it("tableMinWidth adds the width of each kind", () => {
    // 52 tick + 208 person, then text 180, number 120, date 132, choice 148.
    expect(tableMinWidth(["field:c1"], false, fields)).toBe(440)
    expect(tableMinWidth(["field:c2"], false, fields)).toBe(380)
    expect(tableMinWidth(["field:c3"], false, fields)).toBe(392)
    expect(tableMinWidth(["field:c4"], false, fields)).toBe(408)
  })

  it("checkColumnShapes reads shapes without the fields", () => {
    expect(checkColumnShapes(["email", "field:abc"])).toEqual(["email", "field:abc"])
    expect(checkColumnShapes(["field:"])).toBeNull()
    expect(checkColumnShapes(["nope"])).toBeNull()
    expect(checkColumnShapes(["email", "email"])).toBeNull()
  })
})
