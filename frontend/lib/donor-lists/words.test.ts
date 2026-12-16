import { describe, expect, it } from "vitest"

import type { ReportListItem } from "@/lib/reports-v2/types"
import {
  askMakerLine,
  barRegionLabel,
  buttonAccessibleName,
  buttonLabel,
  copyName,
  countLine,
  deletedToast,
  droppedLine,
  exportedToast,
  incompleteLine,
  LIST_WORDS,
  leftToast,
  madeLine,
  pickerLine,
  savedToast,
  sharingLabel,
} from "./words"

function item(over: Partial<ReportListItem> = {}): ReportListItem {
  return {
    id: "r1",
    title: "Board",
    createdAt: "2026-12-01",
    madeBy: { userId: "u1", name: "Dana Reyes" },
    mine: true,
    canManage: true,
    visibility: "private",
    sharedWithCount: 0,
    sharedWith: [],
    folderId: null,
    kind: "live",
    ...over,
  }
}
const theirs = (over: Partial<ReportListItem> = {}) => item({ mine: false, canManage: false, ...over })

describe("counts", () => {
  it("countLine", () => {
    expect(countLine(1)).toBe("1 on this list")
    expect(countLine(24)).toBe("24 on this list")
    expect(countLine(1204)).toBe("1,204 on this list")
  })
  it("droppedLine", () => {
    expect(droppedLine(1)).toBe("1 column on this list is no longer available and was left out.")
    expect(droppedLine(2)).toBe("2 columns on this list are no longer available and were left out.")
  })
  it("incompleteLine", () => {
    expect(incompleteLine).toBe(LIST_WORDS.incomplete)
    expect(incompleteLine).toContain("5,000")
  })
})

describe("toasts", () => {
  it("name the list", () => {
    expect(savedToast("Board")).toBe("Saved “Board”. Only you can see it until you share it.")
    expect(deletedToast("Board")).toBe("Deleted “Board”.")
    expect(leftToast("Board")).toBe("Left “Board” without saving.")
  })
  it("exportedToast", () => {
    expect(exportedToast(1)).toBe("Exported 1 person")
    expect(exportedToast(180)).toBe("Exported 180 people")
    expect(exportedToast(1500)).toBe("Exported 1,500 people")
  })
})

describe("names", () => {
  it("copyName cuts to 120", () => {
    expect(copyName("Board")).toBe("Copy of Board")
    expect(copyName("x".repeat(200))).toHaveLength(120)
  })
  it("buttonLabel", () => {
    expect(buttonLabel(null)).toBe("Lists")
    expect(buttonLabel("a".repeat(28))).toBe("a".repeat(28))
    expect(buttonLabel("a".repeat(29))).toBe(`${"a".repeat(27)}…`)
  })
  it("buttonAccessibleName", () => {
    expect(buttonAccessibleName(null)).toBe("Lists")
    expect(buttonAccessibleName("a".repeat(40))).toBe(`Lists, ${"a".repeat(40)} chosen`)
  })
  it("barRegionLabel", () => {
    expect(barRegionLabel("Board")).toBe("List: Board")
  })
})

describe("sharing", () => {
  it("sharingLabel", () => {
    expect(sharingLabel({ visibility: "private", sharedWithCount: 0 })).toBe("Only me")
    expect(sharingLabel({ visibility: "shared", sharedWithCount: 0 })).toBe("Everyone on the team")
    expect(sharingLabel({ visibility: "specific", sharedWithCount: 3 })).toBe("Shared with 3")
  })
  it("pickerLine", () => {
    expect(pickerLine(item())).toBe("Only me")
    expect(pickerLine(item({ mine: false, madeBy: null, visibility: "shared" }))).toBe("Everyone on the team")
    expect(pickerLine(theirs())).toBe("Made by Dana")
    expect(pickerLine(theirs({ madeBy: { userId: "u2", name: null } }))).toBe("Made by a teammate")
    expect(pickerLine(theirs({ madeBy: { userId: "u2", name: "  " } }))).toBe("Made by a teammate")
  })
  it("madeLine", () => {
    expect(madeLine(item({ visibility: "shared" }))).toBe("Made by you · Everyone on the team")
    expect(madeLine(item({ mine: false, madeBy: null }))).toBe("Only me")
    expect(madeLine(theirs())).toBe("Made by Dana · Shared with you")
    expect(madeLine(theirs({ madeBy: { userId: "u2", name: null } }))).toBe("Made by a teammate · Shared with you")
  })
  it("askMakerLine", () => {
    expect(askMakerLine(theirs())).toBe("Ask Dana to fix it.")
    expect(askMakerLine(theirs({ madeBy: null }))).toBe("Ask the person who made it to fix it.")
  })
})

describe("LIST_WORDS", () => {
  it("has no em dashes", () => {
    expect(JSON.stringify(LIST_WORDS)).not.toContain("—")
  })
  it("holds the given words", () => {
    expect(LIST_WORDS.button).toBe("Lists")
    expect(LIST_WORDS.groups).toEqual({ giving: "Giving", relationship: "Relationship", contact: "Contact" })
  })
  it("says a list needs attention for a tag, teammate or field", () => {
    expect(LIST_WORDS.attentionBody).toBe(
      "It uses a tag, teammate or field that is no longer here, so it shows no one until that is fixed."
    )
  })
  it("has the no-fields line around the Fields and tags button", () => {
    expect(`${LIST_WORDS.noFields.before}Fields and tags${LIST_WORDS.noFields.after}`).toBe(
      "Your own fields show here. Add one in Fields and tags."
    )
  })
})
