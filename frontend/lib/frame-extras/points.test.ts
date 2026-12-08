import { describe, expect, it } from "vitest"

import { DEFAULT_TOUCHPOINT_KINDS, resolveTouchpointKinds, type TouchpointKind } from "@/lib/meter/rules"

import {
  INVALID_POINTS,
  MEMBER_LINE,
  NOT_LISTED,
  POINTS_MAX,
  POINTS_MIN,
  SAVED_TOAST,
  auditSummary,
  changesFrom,
  listedRows,
  parsePoints,
  writePlan,
  type PointsChange,
  type StoredKind,
} from "./points"

const defaults = resolveTouchpointKinds([])

const stored = (over: Partial<StoredKind> & { key: string }): StoredKind => {
  const d = DEFAULT_TOUCHPOINT_KINDS.find((k) => k.key === over.key)
  return {
    label: d?.label ?? "Own kind",
    base_type: d?.baseType ?? "note",
    points: d?.points ?? 0,
    sort_order: 0,
    archived: false,
    ...over,
  }
}

const change = (key: string, before: number, after: number, label = key): PointsChange => ({
  key,
  label,
  before,
  after,
})

describe("limits and words", () => {
  it("has the fixed range and sentences", () => {
    expect(POINTS_MIN).toBe(0)
    expect(POINTS_MAX).toBe(100)
    expect(INVALID_POINTS).toBe("Use a whole number from 0 to 100.")
    expect(SAVED_TOAST).toBe("Saved. New touchpoints use these points.")
    expect(MEMBER_LINE).toBe("An owner or admin can change this.")
  })
})

describe("listedRows", () => {
  it("lists the defaults in their order, leaving out task, bulk email and receipt", () => {
    const rows = listedRows(defaults)
    expect(rows.map((r) => r.key)).toEqual([
      "email",
      "text",
      "call",
      "letter",
      "meeting",
      "event",
      "coffee",
      "visit",
      "note",
    ])
    for (const key of NOT_LISTED) expect(rows.some((r) => r.key === key)).toBe(false)
    expect(rows.find((r) => r.key === "coffee")).toEqual({
      key: "coffee",
      label: "Coffee or meal",
      points: 50,
      defaultPoints: 50,
    })
  })

  it("shows an override's points and label with the default beside it", () => {
    const kinds = resolveTouchpointKinds([{ key: "coffee", label: "Coffee", baseType: "meeting", points: 40 }])
    expect(listedRows(kinds).find((r) => r.key === "coffee")).toEqual({
      key: "coffee",
      label: "Coffee",
      points: 40,
      defaultPoints: 50,
    })
  })

  it("puts the organisation's own kinds after the defaults, in the order given, with no default", () => {
    const own: TouchpointKind[] = [
      { key: "zoom", label: "Video call", baseType: "meeting", points: 20 },
      { key: "card", label: "Birthday card", baseType: "note", points: 5 },
    ]
    const rows = listedRows(resolveTouchpointKinds(own))
    expect(rows.slice(-2)).toEqual([
      { key: "zoom", label: "Video call", points: 20, defaultPoints: null },
      { key: "card", label: "Birthday card", points: 5, defaultPoints: null },
    ])
  })

  it("never lists a kind whose base type is task, even an override or an own kind", () => {
    const kinds = resolveTouchpointKinds([
      { key: "call", label: "Call", baseType: "task", points: 15 },
      { key: "chore", label: "Chore", baseType: "task", points: 3 },
    ])
    const keys = listedRows(kinds).map((r) => r.key)
    expect(keys).not.toContain("call")
    expect(keys).not.toContain("chore")
  })

  it("never lists task, bulk email or receipt even with a non-task override", () => {
    const kinds = resolveTouchpointKinds([
      { key: "bulk_email", label: "Bulk email", baseType: "email", points: 5 },
      { key: "receipt", label: "Receipt", baseType: "email", points: 5 },
      { key: "task", label: "Task", baseType: "note", points: 5 },
    ])
    const keys = listedRows(kinds).map((r) => r.key)
    expect(keys).not.toContain("bulk_email")
    expect(keys).not.toContain("receipt")
    expect(keys).not.toContain("task")
  })

  it("leaves out a default kind the organisation archived (not in the resolved list)", () => {
    const kinds = defaults.filter((k) => k.key !== "visit")
    expect(listedRows(kinds).map((r) => r.key)).not.toContain("visit")
  })
})

describe("parsePoints", () => {
  it("accepts whole numbers from 0 to 100", () => {
    expect(parsePoints(0)).toBe(0)
    expect(parsePoints(100)).toBe(100)
    expect(parsePoints(42)).toBe(42)
    expect(parsePoints("15")).toBe(15)
    expect(parsePoints("  7 ")).toBe(7)
    expect(parsePoints("007")).toBe(7)
  })

  it("refuses anything else", () => {
    for (const bad of ["", "   ", "1.5", "-1", "101", "1e2", "+5", "12a", NaN, null, undefined, 1.5, -1, 101, Infinity, true, {}, []]) {
      expect(parsePoints(bad)).toBeNull()
    }
  })
})

describe("changesFrom", () => {
  const rows = listedRows(defaults)

  it("returns only listed keys whose value differs", () => {
    expect(changesFrom(rows, { coffee: 40, call: 15, email: 6 })).toEqual([
      { key: "email", label: "Email", before: 5, after: 6 },
      { key: "coffee", label: "Coffee or meal", before: 50, after: 40 },
    ])
  })

  it("ignores keys that are not listed", () => {
    expect(changesFrom(rows, { task: 10, receipt: 3, nope: 1 })).toEqual([])
  })

  it("is empty when nothing changed", () => {
    expect(changesFrom(rows, {})).toEqual([])
    expect(changesFrom(rows, { coffee: 50 })).toEqual([])
  })
})

describe("writePlan", () => {
  it("deletes an override that only existed for points when set back to the default", () => {
    const kinds = resolveTouchpointKinds([{ key: "coffee", label: "Coffee or meal", baseType: "meeting", points: 40 }])
    const plan = writePlan([change("coffee", 40, 50)], [stored({ key: "coffee", points: 40 })], kinds)
    expect(plan).toEqual({ upserts: [], deletes: ["coffee"] })
  })

  it("writes nothing when set to the default and there is no stored row", () => {
    expect(writePlan([change("coffee", 50, 50)], [], defaults)).toEqual({ upserts: [], deletes: [] })
  })

  it("upserts with the default's label and base type when there is no stored row", () => {
    expect(writePlan([change("coffee", 50, 40)], [], defaults)).toEqual({
      upserts: [{ key: "coffee", label: "Coffee or meal", base_type: "meeting", points: 40 }],
      deletes: [],
    })
  })

  it("keeps the stored label and base type when the stored row differs from the default", () => {
    const row = stored({ key: "coffee", label: "Coffee", points: 40 })
    const kinds = resolveTouchpointKinds([{ key: "coffee", label: "Coffee", baseType: "meeting", points: 40 }])
    expect(writePlan([change("coffee", 40, 50)], [row], kinds)).toEqual({
      upserts: [{ key: "coffee", label: "Coffee", base_type: "meeting", points: 50 }],
      deletes: [],
    })
  })

  it("upserts rather than deletes when the stored row has another base type", () => {
    const row = stored({ key: "text", base_type: "email", points: 12 })
    const plan = writePlan([change("text", 12, 10)], [row], defaults)
    expect(plan).toEqual({ upserts: [{ key: "text", label: "Text", base_type: "email", points: 10 }], deletes: [] })
  })

  it("upserts rather than deletes when the stored row has a sort order", () => {
    const row = stored({ key: "call", points: 20, sort_order: 3 })
    expect(writePlan([change("call", 20, 15)], [row], defaults).deletes).toEqual([])
    expect(writePlan([change("call", 20, 15)], [row], defaults).upserts).toEqual([
      { key: "call", label: "Call", base_type: "call", points: 15 },
    ])
  })

  it("upserts rather than deletes when the stored row is archived", () => {
    const row = stored({ key: "call", points: 20, archived: true })
    expect(writePlan([change("call", 20, 15)], [row], defaults).deletes).toEqual([])
  })

  it("never deletes a kind of the organisation's own", () => {
    const own: TouchpointKind = { key: "zoom", label: "Video call", baseType: "meeting", points: 20 }
    const row = stored({ key: "zoom", label: "Video call", base_type: "meeting", points: 20 })
    const plan = writePlan([change("zoom", 20, 0)], [row], resolveTouchpointKinds([own]))
    expect(plan).toEqual({
      upserts: [{ key: "zoom", label: "Video call", base_type: "meeting", points: 0 }],
      deletes: [],
    })
  })

  it("handles several changes at once", () => {
    const rows = [stored({ key: "coffee", points: 40 })]
    const kinds = resolveTouchpointKinds([{ key: "coffee", label: "Coffee or meal", baseType: "meeting", points: 40 }])
    const plan = writePlan([change("coffee", 40, 50), change("call", 15, 20)], rows, kinds)
    expect(plan).toEqual({
      upserts: [{ key: "call", label: "Call", base_type: "call", points: 20 }],
      deletes: ["coffee"],
    })
  })
})

describe("auditSummary", () => {
  it("lists each change with before and after", () => {
    expect(
      auditSummary([change("coffee", 50, 40, "Coffee or meal"), change("call", 15, 20, "Call")])
    ).toBe("Points changed: Coffee or meal 50 → 40, Call 15 → 20")
  })
})
