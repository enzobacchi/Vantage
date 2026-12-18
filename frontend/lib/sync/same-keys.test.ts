import { describe, expect, it } from "vitest"

import { groupBySameKeys } from "@/lib/sync/same-keys"

describe("groupBySameKeys", () => {
  it("keeps rows with a pin apart from rows without one, so a bulk upsert never sends a missing pin as null", () => {
    const placed = { qb_customer_id: "1", city: "Fargo", location_lat: 46.9, location_lng: -96.8 }
    const kept = { qb_customer_id: "2", city: "Bismarck" }
    const groups = groupBySameKeys([placed, kept])
    expect(groups).toHaveLength(2)
    for (const g of groups) {
      const keys = Object.keys(g[0]!).sort().join(",")
      for (const row of g) expect(Object.keys(row).sort().join(",")).toBe(keys)
    }
    expect(groups.flat()).toHaveLength(2)
  })

  it("puts rows with the same keys in one group, in their order, whatever order the keys were written in", () => {
    const a = { x: 1, y: 2 }
    const b = { y: 3, x: 4 }
    expect(groupBySameKeys([a, b])).toEqual([[a, b]])
  })

  it("gives no groups for no rows", () => {
    expect(groupBySameKeys([])).toEqual([])
  })
})
