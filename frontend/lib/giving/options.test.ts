import { describe, expect, it } from "vitest"

import {
  auditLine,
  canManageOptions,
  cleanOptionName,
  deleteLine,
  existsLine,
  giftsLine,
  movedOrder,
  nameTaken,
  OPTION_NAME_MAX,
  qbNameAfterRename,
} from "./options"

describe("who may change funds and categories", () => {
  it("is owners and admins only", () => {
    expect(canManageOptions("owner")).toBe(true)
    expect(canManageOptions("admin")).toBe(true)
    expect(canManageOptions("member")).toBe(false)
    expect(canManageOptions(null)).toBe(false)
    expect(canManageOptions("Owner")).toBe(false)
  })
})

describe("cleanOptionName", () => {
  it("trims and joins runs of spaces", () => {
    expect(cleanOptionName("  Building   fund ")).toBe("Building fund")
  })
  it("refuses nothing, too long, and anything that is not text", () => {
    expect(cleanOptionName("   ")).toBeNull()
    expect(cleanOptionName("x".repeat(OPTION_NAME_MAX + 1))).toBeNull()
    expect(cleanOptionName("x".repeat(OPTION_NAME_MAX))).toHaveLength(OPTION_NAME_MAX)
    expect(cleanOptionName(42)).toBeNull()
  })
})

describe("nameTaken", () => {
  const list = [
    { id: "a", name: "General" },
    { id: "b", name: "Building" },
  ]
  it("matches without regard to case or outer spaces", () => {
    expect(nameTaken(list, " general ")).toBe(true)
    expect(nameTaken(list, "Missions")).toBe(false)
  })
  it("lets a label keep its own name", () => {
    expect(nameTaken(list, "GENERAL", "a")).toBe(false)
    expect(nameTaken(list, "Building", "a")).toBe(true)
  })
})

describe("movedOrder", () => {
  const ids = ["a", "b", "c"]
  it("swaps with the neighbour", () => {
    expect(movedOrder(ids, "b", "up")).toEqual(["b", "a", "c"])
    expect(movedOrder(ids, "b", "down")).toEqual(["a", "c", "b"])
  })
  it("does nothing at either end or for an unknown id", () => {
    expect(movedOrder(ids, "a", "up")).toBeNull()
    expect(movedOrder(ids, "c", "down")).toBeNull()
    expect(movedOrder(ids, "z", "up")).toBeNull()
  })
  it("leaves the list it was given alone", () => {
    movedOrder(ids, "a", "down")
    expect(ids).toEqual(["a", "b", "c"])
  })
})

describe("qbNameAfterRename", () => {
  it("keeps the old name the first time a fund is renamed", () => {
    expect(qbNameAfterRename({ kind: "fund", qbName: null, oldName: "General", newName: "Where needed most" })).toBe(
      "General"
    )
  })
  it("never overwrites a name already kept", () => {
    expect(
      qbNameAfterRename({ kind: "fund", qbName: "General", oldName: "Where needed most", newName: "Unrestricted" })
    ).toBe("General")
  })
  it("keeps nothing when only the case or spacing changes", () => {
    expect(qbNameAfterRename({ kind: "fund", qbName: null, oldName: "general", newName: "General " })).toBeNull()
  })
  it("keeps nothing for a category", () => {
    expect(qbNameAfterRename({ kind: "category", qbName: null, oldName: "Tithe", newName: "Tithes" })).toBeNull()
  })
})

describe("words", () => {
  it("counts gifts", () => {
    expect(giftsLine(41)).toBe("41 gifts")
    expect(giftsLine(1)).toBe("1 gift")
    expect(giftsLine(0)).toBe("No gifts")
    expect(giftsLine(1234)).toBe("1,234 gifts")
    expect(giftsLine(null)).toBe("")
  })
  it("says a name is taken", () => {
    expect(existsLine("fund", "General")).toBe("There's already a fund called General.")
    expect(existsLine("category", "Tithe")).toBe("There's already a category called Tithe.")
  })
  it("says what deleting does", () => {
    expect(deleteLine("fund", "General", 41)).toBe(
      "41 gifts use General. They'll show No fund yet. This can't be undone."
    )
    expect(deleteLine("fund", "General", 1)).toBe("1 gift uses General. It'll show No fund yet. This can't be undone.")
    expect(deleteLine("category", "Tithe", 3)).toBe(
      "3 gifts use Tithe. They'll show No category. This can't be undone."
    )
    expect(deleteLine("fund", "General", 0)).toBe("No gifts use General. This can't be undone.")
    expect(deleteLine("fund", "General", null)).toBe(
      "Gifts that use General will show No fund yet. This can't be undone."
    )
  })
  it("writes the activity log line", () => {
    expect(auditLine.renamed("fund", "General", "Unrestricted")).toBe("Renamed the fund General to Unrestricted")
    expect(auditLine.deleted("fund", "General", 41)).toBe("Deleted the fund General (41 gifts now have none)")
    expect(auditLine.deleted("category", "Tithe", 0)).toBe("Deleted the category Tithe")
    expect(auditLine.reordered("category")).toBe("Changed the order of categories")
  })
})
