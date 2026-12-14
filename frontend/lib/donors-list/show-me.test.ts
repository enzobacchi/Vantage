import { describe, expect, it } from "vitest"

import { matchesText, normalise, suggestFilters, tokens } from "./show-me"
import { NO_OWNER, type IndexRow, type OwnerOption, type TagOption } from "./types"

function row(over: Partial<IndexRow> = {}): IndexRow {
  return {
    id: "d1",
    name: "José Álvarez",
    donorType: "individual",
    city: "Winter Park",
    state: "FL",
    lastGiftDate: null,
    lastGiftAmount: null,
    lifetime: null,
    assignedTo: null,
    ...over,
  }
}

describe("normalise", () => {
  it("lowercases, strips accents and punctuation, collapses space", () => {
    expect(normalise("  José   Álvarez-O'Neil, Jr. ")).toBe("jose alvarez o neil jr")
    expect(normalise("")).toBe("")
    expect(normalise("!!!")).toBe("")
  })
})

describe("tokens", () => {
  it("keeps words of two letters or more", () => {
    expect(tokens("Jose a Alvarez")).toEqual(["jose", "alvarez"])
  })
  it("returns nothing for an empty or one-letter query", () => {
    expect(tokens("")).toEqual([])
    expect(tokens(" a ")).toEqual([])
  })
  it("caps at eight words and reads only the first 100 characters", () => {
    expect(tokens("aa bb cc dd ee ff gg hh ii jj")).toHaveLength(8)
    const long = `${"x".repeat(99)} zzzz`
    expect(tokens(long)).toEqual(["x".repeat(99)])
  })
})

describe("matchesText", () => {
  it("matches every token across name, town and state", () => {
    expect(matchesText(row(), tokens("jose winter"))).toBe(true)
    expect(matchesText(row(), tokens("alvarez fl"))).toBe(true)
    expect(matchesText(row(), tokens("jose orlando"))).toBe(false)
  })
  it("ignores case and accents", () => {
    expect(matchesText(row(), tokens("JOSÉ"))).toBe(true)
    expect(matchesText(row(), tokens("alvarez"))).toBe(true)
  })
  it("matches substrings", () => {
    expect(matchesText(row(), tokens("lvar"))).toBe(true)
  })
  it("matches everyone with no tokens", () => {
    expect(matchesText(row(), [])).toBe(true)
  })
  it("copes with missing town and state", () => {
    expect(matchesText(row({ city: null, state: null }), tokens("jose"))).toBe(true)
    expect(matchesText(row({ city: null, state: null }), tokens("winter"))).toBe(false)
  })
})

const tags: TagOption[] = [
  { id: "t2", name: "Major Donors" },
  { id: "t1", name: "Board" },
  { id: "t3", name: "Board Alumni" },
]
const owners: OwnerOption[] = [
  { userId: "u2", name: "Dana Reyes" },
  { userId: "me", name: "Priya Nair" },
  { userId: "u3", name: "Mel Chen" },
]

describe("suggestFilters", () => {
  it("offers nothing without tokens", () => {
    expect(suggestFilters("", tags, owners, "me")).toEqual([])
    expect(suggestFilters("a", tags, owners, "me")).toEqual([])
  })
  it("suggests tags A to Z by word prefix", () => {
    expect(suggestFilters("boa", tags, owners, "me")).toEqual([
      { kind: "tag", tagId: "t1", label: "Tagged Board" },
      { kind: "tag", tagId: "t3", label: "Tagged Board Alumni" },
    ])
  })
  it("matches a prefix of any word of a multi-word tag, every token", () => {
    expect(suggestFilters("don maj", tags, owners, "me")).toEqual([
      { kind: "tag", tagId: "t2", label: "Tagged Major Donors" },
    ])
    expect(suggestFilters("don zzz", tags, owners, "me")).toEqual([])
  })
  it("suggests owners by first or last name", () => {
    expect(suggestFilters("rey", tags, owners, "me")).toEqual([
      { kind: "owner", owner: "u2", label: "Dana looks after" },
    ])
    expect(suggestFilters("dana rey", tags, owners, "me")).toEqual([
      { kind: "owner", owner: "u2", label: "Dana looks after" },
    ])
  })
  it("labels the viewer 'You look after'", () => {
    expect(suggestFilters("pri", tags, owners, "me")).toEqual([
      { kind: "owner", owner: "me", label: "You look after" },
    ])
  })
  it.each(["me", "mine", "my"])("suggests the viewer for '%s'", (q) => {
    expect(suggestFilters(q, [], [], "me")).toContainEqual({ kind: "owner", owner: "me", label: "You look after" })
  })
  it("does not repeat the viewer", () => {
    const r = suggestFilters("me", [], owners, "me")
    expect(r.filter((s) => s.kind === "owner" && s.owner === "me")).toHaveLength(1)
    expect(r.map((s) => s.label)).toEqual(["Mel looks after", "You look after"])
  })
  it("suggests no one for 'unas' and 'no one' but not for short text", () => {
    const none = { kind: "owner", owner: NO_OWNER, label: "No one looks after" }
    expect(suggestFilters("unas", [], [], "me")).toEqual([none])
    expect(suggestFilters("no one", [], [], "me")).toEqual([none])
    expect(suggestFilters("nobo", [], [], "me")).toEqual([none])
    expect(suggestFilters("una", [], [], "me")).toEqual([])
    expect(suggestFilters("no", [], [], "me")).toEqual([])
  })
  it("orders tags, then owners, then no one, and caps at four", () => {
    const many: TagOption[] = ["Un A", "Un B", "Un C", "Un D", "Un E"].map((name, i) => ({ id: `x${i}`, name }))
    const r = suggestFilters("un", many, [{ userId: "u9", name: "Una Park" }], "me")
    expect(r).toHaveLength(4)
    expect(r.every((s) => s.kind === "tag")).toBe(true)
    const few = suggestFilters("una", [{ id: "x", name: "Unaffiliated" }], [{ userId: "u9", name: "Una Park" }], "me")
    expect(few.map((s) => s.label)).toEqual(["Tagged Unaffiliated", "Una looks after"])
    const all = suggestFilters("unas", [{ id: "x", name: "Unassigned list" }], [{ userId: "u9", name: "Unas Park" }], "me")
    expect(all.map((s) => s.label)).toEqual(["Tagged Unassigned list", "Unas looks after", "No one looks after"])
  })
})
