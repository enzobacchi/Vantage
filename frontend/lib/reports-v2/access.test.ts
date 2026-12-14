import { describe, expect, it } from "vitest"

import { canManage, canSee, splitLists, toListItem } from "./access"
import type { ReportListItem, StoredReport, Teammate, Visibility } from "./types"

const ME = "11111111-1111-4111-8111-111111111111"
const MATE = "22222222-2222-4222-8222-222222222222"
const GONE = "33333333-3333-4333-8333-333333333333"
const THIRD = "44444444-4444-4444-8444-444444444444"

const TEAM: Teammate[] = [
  { userId: ME, name: "Ada Lovelace" },
  { userId: MATE, name: "Grace Hopper" },
]

function stored(over: Partial<StoredReport> = {}): StoredReport {
  return {
    id: "r1",
    title: "A report",
    type: "CSV",
    createdAt: "2026-11-01T10:00:00Z",
    createdBy: ME,
    visibility: "private",
    folderId: null,
    source: "v2",
    filters: [],
    v2: { conditions: [{ kind: "monthly_missed" }] },
    selectedColumns: [],
    listColumns: null,
    ...over,
  }
}

describe("canSee", () => {
  const report = (createdBy: string | null, visibility: Visibility) => ({ createdBy, visibility })

  it("lets the maker see their own report whatever its visibility", () => {
    for (const v of ["private", "shared", "specific"] as const) {
      expect(canSee(report(ME, v), ME, [])).toBe(true)
    }
  })

  it("hides a teammate's private report", () => {
    expect(canSee(report(MATE, "private"), ME, [])).toBe(false)
  })

  it("hides a teammate's private report even with a stray share row", () => {
    expect(canSee(report(MATE, "private"), ME, [ME])).toBe(false)
  })

  it("shows a teammate's report shared with the team", () => {
    expect(canSee(report(MATE, "shared"), ME, [])).toBe(true)
  })

  it("shows a specific report only to people with a share row", () => {
    expect(canSee(report(MATE, "specific"), ME, [ME])).toBe(true)
    expect(canSee(report(MATE, "specific"), ME, [THIRD])).toBe(false)
    expect(canSee(report(MATE, "specific"), ME, [])).toBe(false)
  })

  it("shows a report with no maker to everyone", () => {
    for (const v of ["private", "shared", "specific"] as const) {
      expect(canSee(report(null, v), ME, [])).toBe(true)
    }
  })
})

describe("canManage", () => {
  it("allows the maker", () => {
    expect(canManage({ createdBy: ME }, ME)).toBe(true)
  })
  it("refuses someone else", () => {
    expect(canManage({ createdBy: MATE }, ME)).toBe(false)
  })
  it("allows anyone when there is no maker", () => {
    expect(canManage({ createdBy: null }, ME)).toBe(true)
  })
})

describe("toListItem", () => {
  it("marks the viewer's own report", () => {
    const item = toListItem(stored(), { viewerId: ME, team: TEAM, sharedWith: [] })
    expect(item).toEqual({
      id: "r1",
      title: "A report",
      createdAt: "2026-11-01T10:00:00Z",
      madeBy: { userId: ME, name: "Ada Lovelace" },
      mine: true,
      canManage: true,
      visibility: "private",
      sharedWithCount: 0,
      sharedWith: [],
      folderId: null,
      kind: "live",
    })
  })

  it("names a teammate's report and does not let the viewer manage it", () => {
    const item = toListItem(stored({ createdBy: MATE, visibility: "shared" }), {
      viewerId: ME,
      team: TEAM,
      sharedWith: [],
    })
    expect(item.madeBy).toEqual({ userId: MATE, name: "Grace Hopper" })
    expect(item.mine).toBe(false)
    expect(item.canManage).toBe(false)
  })

  it("keeps the maker but no name when they left the team", () => {
    const item = toListItem(stored({ createdBy: GONE, visibility: "shared" }), {
      viewerId: ME,
      team: TEAM,
      sharedWith: [],
    })
    expect(item.madeBy).toEqual({ userId: GONE, name: null })
  })

  it("has no maker when none is on record, and anyone may manage it", () => {
    const item = toListItem(stored({ createdBy: null }), { viewerId: ME, team: TEAM, sharedWith: [] })
    expect(item.madeBy).toBeNull()
    expect(item.mine).toBe(false)
    expect(item.canManage).toBe(true)
  })

  it("counts shares only for a specific report", () => {
    const specific = toListItem(stored({ visibility: "specific" }), {
      viewerId: ME,
      team: TEAM,
      sharedWith: [MATE, THIRD],
    })
    expect(specific.sharedWithCount).toBe(2)
    expect(specific.sharedWith).toEqual([MATE, THIRD])

    const shared = toListItem(stored({ visibility: "shared" }), { viewerId: ME, team: TEAM, sharedWith: [MATE] })
    expect(shared.sharedWithCount).toBe(0)
  })

  it("classifies the stored row", () => {
    expect(toListItem(stored({ type: "crm" }), { viewerId: ME, team: TEAM, sharedWith: [] }).kind).toBe("list")
    expect(
      toListItem(stored({ source: "upload", v2: null }), { viewerId: ME, team: TEAM, sharedWith: [] }).kind
    ).toBe("copy")
  })
})

describe("splitLists", () => {
  const item = (id: string, createdAt: string, madeBy: ReportListItem["madeBy"], mine: boolean): ReportListItem => ({
    id,
    title: id,
    createdAt,
    madeBy,
    mine,
    canManage: mine || madeBy === null,
    visibility: "shared",
    sharedWithCount: 0,
    sharedWith: [],
    folderId: null,
    kind: "live",
  })

  it("puts own and makerless reports in saved, others in shared, newest first", () => {
    const own = item("a", "2026-10-01T00:00:00Z", { userId: ME, name: "Ada" }, true)
    const orphan = item("b", "2026-11-01T00:00:00Z", null, false)
    const theirs = item("c", "2026-09-01T00:00:00Z", { userId: MATE, name: "Grace" }, false)
    const theirsNewer = item("d", "2026-12-01T00:00:00Z", { userId: GONE, name: null }, false)

    const { saved, shared } = splitLists([own, theirs, orphan, theirsNewer])
    expect(saved.map((i) => i.id)).toEqual(["b", "a"])
    expect(shared.map((i) => i.id)).toEqual(["d", "c"])
  })

  it("breaks a tie on the date by id", () => {
    const x = item("x", "2026-10-01T00:00:00Z", null, false)
    const w = item("w", "2026-10-01T00:00:00Z", null, false)
    expect(splitLists([x, w]).saved.map((i) => i.id)).toEqual(["w", "x"])
  })
})
