import { describe, expect, it } from "vitest"

import { REPORT_COLUMN_CONFIG, VALID_COLUMN_IDS } from "@/lib/reports/run-filter-query"

import { DEFAULT_EXPORT_COLUMNS, EXPORT_COLUMNS } from "./types"

describe("EXPORT_COLUMNS", () => {
  it("is the engine's columns, in the engine's order, with the engine's labels", () => {
    expect(EXPORT_COLUMNS).toEqual(Object.entries(REPORT_COLUMN_CONFIG).map(([id, c]) => ({ id, label: c.label })))
  })

  it("holds every default export column", () => {
    const ids = EXPORT_COLUMNS.map((c) => c.id)
    for (const id of DEFAULT_EXPORT_COLUMNS) {
      expect(ids).toContain(id)
      expect(VALID_COLUMN_IDS.has(id)).toBe(true)
    }
  })
})
