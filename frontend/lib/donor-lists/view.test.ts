import { describe, expect, it } from "vitest"

import { DEFAULT_COLUMNS, type PartId } from "@/lib/catalogue/parts"
import type { IndexRow, ListChoice } from "@/lib/donors-list/types"
import type { Criteria, ReportListItem } from "@/lib/reports-v2/types"
import {
  barState,
  currentCriteria,
  headerLabel,
  isChanged,
  listCount,
  liveChoice,
  peopleKey,
  shownColumns,
  sortFor,
  tableColumns,
  type ListMeta,
} from "./view"

const C: Criteria = { conditions: [] }
const ID = "3f2b8c1e-5a4d-4e6f-8b7a-1c2d3e4f5a6b"

function item(over: Partial<ReportListItem> = {}): ReportListItem {
  return {
    id: ID,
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
const meta = (i: ReportListItem, columns: PartId[] = ["last_gift", "owner"]): ListMeta => ({
  item: i,
  criteria: C,
  columns,
  droppedColumns: 0,
})
const mine = meta(item())
const theirs = meta(item({ mine: false, canManage: false }))
const saved: ListChoice = { id: ID, criteria: null, columns: null }

describe("isChanged", () => {
  it("a new list is always changed", () => {
    expect(isChanged({ id: null, criteria: C, columns: [] }, null)).toBe(true)
  })
  it("is false while loading", () => {
    expect(isChanged({ ...saved, columns: ["email"] }, null)).toBe(false)
  })
  it("a saved list as stored is unchanged", () => {
    expect(isChanged(saved, mine)).toBe(false)
  })
  it("same columns is not a change", () => {
    expect(isChanged({ ...saved, columns: [...mine.columns] }, mine)).toBe(false)
    expect(isChanged({ ...saved, criteria: C }, mine)).toBe(false)
  })
  it("different columns or criteria is a change", () => {
    expect(isChanged({ ...saved, columns: ["email"] }, mine)).toBe(true)
    const other: Criteria = { conditions: [{ kind: "tag", tagId: "t1" } as unknown as Criteria["conditions"][number]] }
    expect(isChanged({ ...saved, criteria: other }, mine)).toBe(true)
  })
})

describe("barState", () => {
  it("new list", () => {
    expect(barState({ id: null, criteria: C, columns: [] }, null)).toEqual({
      line: "Not saved yet",
      save: "save_as",
      canUndo: false,
    })
  })
  it("loading", () => {
    expect(barState(saved, null)).toEqual({ line: "", save: null, canUndo: false })
  })
  it("unchanged", () => {
    expect(barState(saved, mine)).toEqual({ line: "Made by you · Only me", save: null, canUndo: false })
  })
  it("changed, mine or not", () => {
    const c = { ...saved, columns: ["email"] as PartId[] }
    expect(barState(c, mine)).toEqual({ line: "Changed, not saved", save: "save_changes", canUndo: true })
    expect(barState(c, theirs)).toEqual({ line: "Changed, not saved", save: "save_copy", canUndo: true })
  })
})

describe("shownColumns", () => {
  const on = { meter: true }
  const off = { meter: false }
  it("no list: the usual columns", () => {
    expect(shownColumns(null, null, on, [])).toEqual([...DEFAULT_COLUMNS])
    expect(shownColumns(null, null, off, [])).not.toContain("meter")
  })
  it("own columns win, and drop meter when off", () => {
    expect(shownColumns({ ...saved, columns: ["email"] }, mine, on, [])).toEqual(["email"])
    expect(shownColumns({ ...saved, columns: ["meter", "email"] }, mine, off, [])).toEqual(["email"])
  })
  it("keeps a chosen field that exists and leaves out one that is gone", () => {
    const fields = [{ id: "f1", key: "church", label: "Church", kind: "text" as const, choices: [] }]
    expect(shownColumns({ ...saved, columns: ["email", "field:f1", "field:gone"] }, mine, on, fields)).toEqual([
      "email",
      "field:f1",
    ])
  })
  it("else the stored ones, else the usual", () => {
    expect(shownColumns(saved, mine, on, [])).toEqual(mine.columns)
    expect(shownColumns(saved, null, on, [])).toEqual([...DEFAULT_COLUMNS])
  })
})

describe("currentCriteria", () => {
  it("prefers the choice, then the stored list", () => {
    const own: Criteria = { conditions: [] }
    expect(currentCriteria({ ...saved, criteria: own }, mine)).toBe(own)
    expect(currentCriteria(saved, mine)).toBe(mine.criteria)
    expect(currentCriteria(saved, null)).toBeNull()
  })
})

describe("listCount", () => {
  const rows = [{ id: "a" }, { id: "b" }, { id: "c" }] as IndexRow[]
  it("counts those known and unknown", () => {
    expect(listCount(new Set(["a", "b", "gone"]), rows)).toEqual({ count: 2, unknown: 1 })
    expect(listCount(new Set(), rows)).toEqual({ count: 0, unknown: 0 })
  })
})

describe("peopleKey", () => {
  const ID = "11111111-1111-4111-8111-111111111111"
  it("is null with no list", () => {
    expect(peopleKey(null)).toBeNull()
  })
  it("changes with the saved list and with the unsaved people rule, not with the columns", () => {
    const saved: ListChoice = { id: ID, criteria: null, columns: null }
    expect(peopleKey(saved)).toBe(peopleKey({ ...saved, columns: ["email"] }))
    expect(peopleKey(saved)).not.toBe(peopleKey({ ...saved, criteria: { conditions: [] } }))
    const fresh: ListChoice = { id: null, criteria: { conditions: [] }, columns: null }
    expect(peopleKey(fresh)).not.toBe(peopleKey(saved))
    // Two different rules on a list never saved are two different keys.
    expect(peopleKey(fresh)).not.toBe(
      peopleKey({ ...fresh, criteria: { conditions: [{ kind: "owner", userIds: [ID] }] } as unknown as Criteria })
    )
  })
})

describe("tableColumns", () => {
  it("shows Lifetime giving first for Biggest givers when no list is chosen", () => {
    expect(tableColumns(["given_this_year", "last_gift"], "biggest_givers", false)).toEqual([
      "lifetime",
      "given_this_year",
      "last_gift",
    ])
  })
  it("changes nothing for any other suggestion, or when the column is already there", () => {
    expect(tableColumns(["given_this_year"], "everyone", false)).toEqual(["given_this_year"])
    expect(tableColumns(["last_gift", "lifetime"], "biggest_givers", false)).toEqual(["last_gift", "lifetime"])
  })
  it("leaves a chosen list's columns alone", () => {
    expect(tableColumns(["email"], "biggest_givers", true)).toEqual(["email"])
  })
})

describe("sortFor", () => {
  it("keeps a sort whose column is on screen", () => {
    expect(sortFor("last_gift_desc", ["last_gift"])).toBe("last_gift_desc")
    expect(sortFor("last_gift_asc", ["stand", "last_gift"])).toBe("last_gift_asc")
    expect(sortFor("meter_desc", ["meter"])).toBe("meter_desc")
  })
  it("lists A to Z when the sort's column is not shown", () => {
    expect(sortFor("last_gift_desc", ["email"])).toBe("name_asc")
    expect(sortFor("last_gift_asc", [])).toBe("name_asc")
    expect(sortFor("meter_desc", ["last_gift"])).toBe("name_asc")
  })
  it("a sort by money needs its column too", () => {
    expect(sortFor("lifetime_desc", ["lifetime"])).toBe("lifetime_desc")
    expect(sortFor("lifetime_asc", ["last_gift"])).toBe("name_asc")
    expect(sortFor("given_desc", ["given_this_year"])).toBe("given_desc")
    expect(sortFor("given_asc", ["lifetime"])).toBe("name_asc")
  })
  it("always keeps a sort by name", () => {
    expect(sortFor("name_asc", [])).toBe("name_asc")
    expect(sortFor("name_desc", ["email"])).toBe("name_desc")
  })
})

describe("liveChoice", () => {
  const fields = [{ id: "f1", key: "church", label: "Church", kind: "text" as const, choices: [] }]
  it("leaves out a field column whose field is gone", () => {
    const c: ListChoice = { ...saved, columns: ["last_gift", "field:f1", "field:gone"] }
    expect(liveChoice(c, fields)).toEqual({ ...saved, columns: ["last_gift", "field:f1"] })
  })
  it("returns the same choice when nothing is gone, there are no own columns, or fields are not known", () => {
    const c: ListChoice = { ...saved, columns: ["last_gift", "field:f1"] }
    expect(liveChoice(c, fields)).toBe(c)
    expect(liveChoice(saved, fields)).toBe(saved)
    const gone: ListChoice = { ...saved, columns: ["field:gone"] }
    expect(liveChoice(gone, null)).toBe(gone)
    expect(liveChoice(null, fields)).toBeNull()
  })
  it("a gone field column alone is no change from the stored list", () => {
    const c: ListChoice = { ...saved, columns: [...mine.columns, "field:gone"] }
    expect(isChanged(c, mine)).toBe(true)
    expect(isChanged(liveChoice(c, fields) as ListChoice, mine)).toBe(false)
    expect(barState(liveChoice(c, []) as ListChoice, mine).save).toBeNull()
  })
})

describe("headerLabel", () => {
  it("keeps a label of 24 characters or fewer", () => {
    expect(headerLabel("Church")).toBe("Church")
    expect(headerLabel("x".repeat(24))).toBe("x".repeat(24))
  })
  it("cuts past 24 characters with an ellipsis", () => {
    expect(headerLabel("Pledge amount for the 2027 year")).toBe("Pledge amount for the 20…")
    expect(headerLabel("Board member since the year")).toBe("Board member since the y…")
  })
  it("does not end on a space before the ellipsis", () => {
    expect(headerLabel("Twenty four characters a label")).toBe("Twenty four characters a…")
    expect(headerLabel("abcdefghijklmnopqrstuvw xyz")).toBe("abcdefghijklmnopqrstuvw…")
  })
})
