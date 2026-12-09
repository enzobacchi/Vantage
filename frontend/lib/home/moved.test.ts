import { describe, expect, it } from "vitest"

import { V2_MENU } from "@/lib/app-shell"
import { MOVED_ITEMS, movedHiddenKey, shouldShowMoved } from "@/lib/home/moved"

const DAY = 24 * 60 * 60 * 1000
const created = "2026-02-04T10:00:00.000Z"
const since = "2026-12-10T15:00:00.000Z"
const after = (iso: string, ms: number) => new Date(Date.parse(iso) + ms)

describe("shouldShowMoved", () => {
  it("shows for an organisation moved long after it was made", () => {
    expect(shouldShowMoved({ orgCreatedAt: created, v2Since: since }, after(since, 60_000))).toBe(true)
    expect(shouldShowMoved({ orgCreatedAt: created, v2Since: since }, after(since, 29 * DAY))).toBe(true)
  })

  it("stops 30 days after the move", () => {
    expect(shouldShowMoved({ orgCreatedAt: created, v2Since: since }, after(since, 30 * DAY))).toBe(false)
  })

  it("never shows for an organisation that started on the new interface", () => {
    expect(shouldShowMoved({ orgCreatedAt: since, v2Since: since }, after(since, DAY))).toBe(false)
    // Switched on the day it was made (a design partner set up by hand).
    expect(shouldShowMoved({ orgCreatedAt: since, v2Since: after(since, 13 * 60 * 60 * 1000).toISOString() }, after(since, 2 * DAY))).toBe(false)
  })

  it("never shows when anything is unknown or unreadable", () => {
    const now = after(since, DAY)
    expect(shouldShowMoved({ orgCreatedAt: null, v2Since: since }, now)).toBe(false)
    expect(shouldShowMoved({ orgCreatedAt: created, v2Since: null }, now)).toBe(false)
    expect(shouldShowMoved({ orgCreatedAt: "nonsense", v2Since: since }, now)).toBe(false)
    expect(shouldShowMoved({ orgCreatedAt: created, v2Since: "nonsense" }, now)).toBe(false)
    // A clock behind the switch.
    expect(shouldShowMoved({ orgCreatedAt: created, v2Since: since }, after(since, -60_000))).toBe(false)
  })
})

describe("MOVED_ITEMS", () => {
  it("has unique ids", () => {
    expect(new Set(MOVED_ITEMS.map((i) => i.id)).size).toBe(MOVED_ITEMS.length)
  })

  it("points only at places the menu really has", () => {
    const items = [...V2_MENU.main.flat(), ...V2_MENU.setup]
    const all = [...items, ...items.flatMap((i) => i.children ?? [])]
    const views = new Set(all.map((i) => i.view).filter(Boolean))
    const hrefs = new Set(all.map((i) => i.href).filter(Boolean))
    for (const item of MOVED_ITEMS) {
      if (item.target.kind === "view" && item.target.view !== "donor-map") expect(views.has(item.target.view)).toBe(true)
      if (item.target.kind === "href") expect(hrefs.has(item.target.href)).toBe(true)
    }
  })
})

describe("movedHiddenKey", () => {
  it("is per organisation", () => {
    expect(movedHiddenKey("a")).not.toBe(movedHiddenKey("b"))
  })
})
