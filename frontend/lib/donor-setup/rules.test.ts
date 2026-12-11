import { describe, expect, it } from "vitest"

import {
  canManageSetup,
  choicesProblem,
  cleanFieldLabel,
  cleanTagName,
  fieldTypeLine,
  mergeLines,
  parseChoices,
  peopleLine,
  setupAudit,
  TAG_NAME_MAX,
  tagDeleteLines,
  tagNameTaken,
} from "./rules"

describe("who may change fields and tags", () => {
  it("is owners and admins only", () => {
    expect(canManageSetup("owner")).toBe(true)
    expect(canManageSetup("admin")).toBe(true)
    expect(canManageSetup("member")).toBe(false)
    expect(canManageSetup(undefined)).toBe(false)
  })
})

describe("names", () => {
  it("trims, joins spaces and refuses nothing or too long", () => {
    expect(cleanTagName("  Board   members ")).toBe("Board members")
    expect(cleanTagName(" ")).toBeNull()
    expect(cleanTagName("x".repeat(TAG_NAME_MAX + 1))).toBeNull()
    expect(cleanFieldLabel(" Church ")).toBe("Church")
    expect(cleanFieldLabel(7)).toBeNull()
  })
  it("treats Board and board as the same tag", () => {
    const tags = [
      { id: "a", name: "Board" },
      { id: "b", name: "Volunteers" },
    ]
    expect(tagNameTaken(tags, "board")).toBe(true)
    expect(tagNameTaken(tags, "BOARD", "a")).toBe(false)
    expect(tagNameTaken(tags, "Donors")).toBe(false)
  })
})

describe("choices", () => {
  it("reads one per line or commas, without repeats", () => {
    expect(parseChoices("Yes\nNo, Maybe\n yes \n\n")).toEqual(["Yes", "No", "Maybe"])
  })
  it("needs at least one and keeps them short", () => {
    expect(choicesProblem([])).toBe("Add at least one choice.")
    expect(choicesProblem(["Yes"])).toBeNull()
    expect(choicesProblem(["x".repeat(61)])).toBe("Keep each choice to 60 characters or fewer.")
    expect(choicesProblem(Array.from({ length: 31 }, (_, i) => `c${i}`))).toBe("Keep it to 30 choices or fewer.")
  })
})

describe("words", () => {
  it("counts people", () => {
    expect(peopleLine(18)).toBe("18 people")
    expect(peopleLine(1)).toBe("1 person")
    expect(peopleLine(0)).toBe("No one")
    expect(peopleLine(null)).toBe("")
  })

  it("says what deleting a tag does, with reports and drafts only when there are some", () => {
    expect(tagDeleteLines({ people: 18, reports: 0, drafts: 0 })).toEqual([
      "18 people lose this tag. This can't be undone.",
    ])
    expect(tagDeleteLines({ people: 1, reports: 2, drafts: 1 })).toEqual([
      "1 person loses this tag. This can't be undone.",
      "2 saved reports use this tag and will come up empty.",
      "1 draft email will ask for its group again.",
    ])
    expect(tagDeleteLines({ people: 0, reports: 1, drafts: 3 })).toEqual([
      "No one has this tag. This can't be undone.",
      "1 saved report uses this tag and will come up empty.",
      "3 draft emails will ask for their group again.",
    ])
    expect(tagDeleteLines({ people: null, reports: 0, drafts: 0 })[0]).toBe(
      "Everyone with this tag loses it. This can't be undone."
    )
  })

  it("asks before a merge", () => {
    expect(mergeLines({ name: "Board", people: 18, reports: 0, drafts: 0 }, "Board members")).toEqual([
      "Move 18 people from Board to Board members, then delete Board?",
      "People with both keep one.",
    ])
    expect(mergeLines({ name: "Board", people: 1, reports: 2, drafts: 1 }, "Board members")).toEqual([
      "Move 1 person from Board to Board members, then delete Board?",
      "People with both keep one.",
      "2 saved reports and 1 draft email will use Board members instead.",
    ])
    expect(mergeLines({ name: "Board", people: 0, reports: 1, drafts: 0 }, "Board members")).toEqual([
      "No one has Board. Delete it and keep Board members?",
      "1 saved report will use Board members instead.",
    ])
  })

  it("names a field's type", () => {
    expect(fieldTypeLine({ type: "text", options: [] })).toBe("Text")
    expect(fieldTypeLine({ type: "number", options: [] })).toBe("Number")
    expect(fieldTypeLine({ type: "date", options: [] })).toBe("Date")
    expect(fieldTypeLine({ type: "select", options: ["Yes", "No", "Maybe"] })).toBe("A choice of: Yes, No, Maybe")
  })

  it("writes the activity log line", () => {
    expect(setupAudit.tagMerged("Board", "Board members", 18)).toBe(
      "Merged the tag Board into Board members (18 people moved)"
    )
    expect(setupAudit.tagDeleted("Board", 1)).toBe("Deleted the tag Board (1 person had it)")
    expect(setupAudit.tagDeleted("Board", 0)).toBe("Deleted the tag Board")
    expect(setupAudit.tagRenamed("Board", "Trustees")).toBe("Renamed the tag Board to Trustees")
  })
})
