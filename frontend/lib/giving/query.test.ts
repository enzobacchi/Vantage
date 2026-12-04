import { describe, expect, it } from "vitest"

import {
  DEFAULT_QUERY,
  SHORTCUTS,
  SHORTCUT_LABELS,
  activeFilters,
  applyShortcut,
  clearFilter,
  likePattern,
  nameWords,
  parseAmount,
  parseQuery,
  queriesEqual,
  resolveQuery,
  shortcutOf,
} from "./query"
import type { GiftsQuery, GivingOption } from "./types"

const ID_A = "3f2b8c1e-9a4d-4e5f-8b6a-1c2d3e4f5a6b"
const ID_B = "AAAAAAAA-BBBB-CCCC-DDDD-EEEEEEEEEEEE"

const q = (over: Partial<GiftsQuery> = {}): GiftsQuery => ({ ...DEFAULT_QUERY, ...over })

describe("DEFAULT_QUERY", () => {
  it("is empty and newest first", () => {
    expect(DEFAULT_QUERY).toEqual({
      q: "",
      dates: { kind: "any" },
      fund: "any",
      campaign: "any",
      category: "any",
      method: "any",
      thanked: "any",
      quickbooks: "any",
      sort: "date_desc",
    })
  })
})

describe("parseQuery", () => {
  it("returns the default for anything that is not an object", () => {
    for (const raw of [null, undefined, 5, "x", [], true]) {
      expect(parseQuery(raw)).toEqual(DEFAULT_QUERY)
    }
  })
  it("never hands back the shared default object", () => {
    expect(parseQuery(null)).not.toBe(DEFAULT_QUERY)
    expect(parseQuery(null).dates).not.toBe(DEFAULT_QUERY.dates)
  })
  it("keeps a good query as it is", () => {
    const good = q({
      q: "okafor",
      dates: { kind: "between", from: "2026-01-01", to: "2026-03-31" },
      fund: ID_A,
      campaign: "none",
      category: ID_B,
      method: "check",
      thanked: "no",
      quickbooks: "failed",
      sort: "amount_desc",
    })
    expect(parseQuery(good)).toEqual(good)
  })
  it("trims leading whitespace only and cuts to 100 characters", () => {
    expect(parseQuery({ q: "   sam  " }).q).toBe("sam  ")
    expect(parseQuery({ q: "a".repeat(150) }).q).toHaveLength(100)
    expect(parseQuery({ q: 42 }).q).toBe("")
  })
  it("defaults a bad field without touching the others", () => {
    const parsed = parseQuery({
      q: "x",
      fund: "not-a-uuid",
      campaign: ID_A,
      category: 7,
      method: "gift_card",
      thanked: "maybe",
      quickbooks: "unknown",
      sort: "name",
    })
    expect(parsed).toEqual(q({ q: "x", campaign: ID_A }))
  })
  it("accepts any, none and a UUID of either case for the option filters", () => {
    expect(parseQuery({ fund: "any", campaign: "none", category: ID_B })).toMatchObject({
      fund: "any",
      campaign: "none",
      category: ID_B,
    })
    expect(parseQuery({ fund: ID_A.toUpperCase() }).fund).toBe(ID_A.toUpperCase())
    expect(parseQuery({ fund: ID_A + "0" }).fund).toBe("any")
    expect(parseQuery({ fund: "' or 1=1 --" }).fund).toBe("any")
    expect(parseQuery({ fund: "" }).fund).toBe("any")
  })
  it("accepts only the fourteen payment methods", () => {
    expect(parseQuery({ method: "daf" }).method).toBe("daf")
    expect(parseQuery({ method: "quickbooks" }).method).toBe("quickbooks")
    expect(parseQuery({ method: "toString" }).method).toBe("any")
  })
  describe("dates", () => {
    it("takes the named kinds", () => {
      expect(parseQuery({ dates: { kind: "this_year" } }).dates).toEqual({ kind: "this_year" })
      expect(parseQuery({ dates: { kind: "last_year" } }).dates).toEqual({ kind: "last_year" })
      expect(parseQuery({ dates: { kind: "any" } }).dates).toEqual({ kind: "any" })
    })
    it("needs real calendar days for between", () => {
      expect(parseQuery({ dates: { kind: "between", from: "2026-02-30", to: "2026-03-01" } }).dates).toEqual({
        kind: "any",
      })
      expect(parseQuery({ dates: { kind: "between", from: "2026-1-1", to: "2026-03-01" } }).dates).toEqual({
        kind: "any",
      })
      expect(parseQuery({ dates: { kind: "between", from: "2026-01-01" } }).dates).toEqual({ kind: "any" })
      expect(parseQuery({ dates: { kind: "between", from: 1, to: 2 } }).dates).toEqual({ kind: "any" })
      expect(parseQuery({ dates: { kind: "between", from: "2024-02-29", to: "2024-02-29" } }).dates).toEqual({
        kind: "between",
        from: "2024-02-29",
        to: "2024-02-29",
      })
      expect(parseQuery({ dates: { kind: "between", from: "2025-02-29", to: "2025-03-01" } }).dates).toEqual({
        kind: "any",
      })
    })
    it("swaps from and to when they are the wrong way round", () => {
      expect(parseQuery({ dates: { kind: "between", from: "2026-03-31", to: "2026-01-01" } }).dates).toEqual({
        kind: "between",
        from: "2026-01-01",
        to: "2026-03-31",
      })
    })
    it("falls back for an unknown kind or a non-object", () => {
      expect(parseQuery({ dates: { kind: "forever" } }).dates).toEqual({ kind: "any" })
      expect(parseQuery({ dates: "this_year" }).dates).toEqual({ kind: "any" })
      expect(parseQuery({ dates: null }).dates).toEqual({ kind: "any" })
    })
  })
})

describe("parseAmount", () => {
  it.each([
    ["500", 500],
    ["$1,000", 1000],
    ["1000", 1000],
    ["250.50", 250.5],
    ["250.5", 250.5],
    ["  $75  ", 75],
    ["1,234,567.89", 1234567.89],
    ["0.5", 0.5],
  ])("%s is %s", (text, value) => {
    expect(parseAmount(text)).toBe(value)
  })
  it.each(["2 gifts", "1,00", "-5", "", "0", "0.00", "$", "1.234", "abc", "12 34", "1,0000", ".5", "5.", "$-5", "$$5"])(
    "%j is not an amount",
    (text) => {
      expect(parseAmount(text)).toBeNull()
    }
  )
})

describe("nameWords", () => {
  it("splits on whitespace, lower-cases and keeps words of two characters or more", () => {
    expect(nameWords("  Sam   OKAFOR ")).toEqual(["sam", "okafor"])
    expect(nameWords("a b cd")).toEqual(["cd"])
  })
  it("keeps apostrophes and hyphens but removes the characters that matter to LIKE", () => {
    expect(nameWords("O'Brien Smith-Jones")).toEqual(["o'brien", "smith-jones"])
    expect(nameWords('50%_off \\ *(x),"y"')).toEqual(["50off", "xy"])
    expect(nameWords("a% b_")).toEqual([])
  })
  it("keeps at most eight words", () => {
    expect(nameWords("aa bb cc dd ee ff gg hh ii jj")).toEqual(["aa", "bb", "cc", "dd", "ee", "ff", "gg", "hh"])
  })
  it("gives nothing for nothing", () => {
    expect(nameWords("")).toEqual([])
    expect(nameWords("   ")).toEqual([])
  })
})

describe("likePattern", () => {
  it("wraps the word", () => {
    expect(likePattern("sam")).toBe("%sam%")
  })
})

describe("resolveQuery", () => {
  const ctx = { today: "2026-12-03", fiscalYearStartMonth: 1 }

  it("reads a whole amount as an amount, with no name words", () => {
    expect(resolveQuery(q({ q: "$1,000" }), ctx)).toMatchObject({ amount: 1000, nameWords: [] })
  })
  it("otherwise reads names", () => {
    expect(resolveQuery(q({ q: "Sam Okafor" }), ctx)).toMatchObject({ amount: null, nameWords: ["sam", "okafor"] })
    expect(resolveQuery(q({ q: "2 gifts" }), ctx)).toMatchObject({ amount: null, nameWords: ["gifts"] })
    expect(resolveQuery(q(), ctx)).toMatchObject({ amount: null, nameWords: [], from: null, to: null })
  })
  it("turns this year and last year into whole fiscal years", () => {
    expect(resolveQuery(q({ dates: { kind: "this_year" } }), ctx)).toMatchObject({
      from: "2026-01-01",
      to: "2026-12-31",
    })
    expect(resolveQuery(q({ dates: { kind: "last_year" } }), ctx)).toMatchObject({
      from: "2025-01-01",
      to: "2025-12-31",
    })
  })
  it("follows the fiscal year start month", () => {
    const july = { today: "2026-12-03", fiscalYearStartMonth: 7 }
    expect(resolveQuery(q({ dates: { kind: "this_year" } }), july)).toMatchObject({
      from: "2026-07-01",
      to: "2027-06-30",
    })
    expect(resolveQuery(q({ dates: { kind: "last_year" } }), july)).toMatchObject({
      from: "2025-07-01",
      to: "2026-06-30",
    })
    const earlyJuly = { today: "2026-03-15", fiscalYearStartMonth: 7 }
    expect(resolveQuery(q({ dates: { kind: "this_year" } }), earlyJuly)).toMatchObject({
      from: "2025-07-01",
      to: "2026-06-30",
    })
  })
  it("passes between through and copies the other fields", () => {
    const query = q({
      dates: { kind: "between", from: "2026-01-01", to: "2026-03-31" },
      fund: ID_A,
      campaign: "none",
      category: "any",
      method: "cash",
      thanked: "yes",
      quickbooks: "pending",
      sort: "amount_asc",
    })
    expect(resolveQuery(query, ctx)).toEqual({
      nameWords: [],
      amount: null,
      from: "2026-01-01",
      to: "2026-03-31",
      fund: ID_A,
      campaign: "none",
      category: "any",
      method: "cash",
      thanked: "yes",
      quickbooks: "pending",
      sort: "amount_asc",
    })
  })
})

describe("shortcuts", () => {
  it("lists them in order with their labels", () => {
    expect(SHORTCUTS).toEqual(["everything", "not_thanked", "no_fund", "quickbooks_failed"])
    expect(SHORTCUT_LABELS).toEqual({
      everything: "Everything",
      not_thanked: "Not thanked yet",
      no_fund: "No fund yet",
      quickbooks_failed: "Didn't reach QuickBooks",
    })
  })
  const busy = q({
    q: "sam",
    dates: { kind: "this_year" },
    fund: ID_A,
    campaign: ID_B,
    category: "none",
    method: "check",
    thanked: "yes",
    quickbooks: "synced",
    sort: "amount_desc",
  })
  it("everything clears the words and every filter but keeps the sort", () => {
    expect(applyShortcut(busy, "everything")).toEqual(q({ sort: "amount_desc" }))
  })
  it("the others reset every filter, set only theirs, and keep the words and the sort", () => {
    expect(applyShortcut(busy, "not_thanked")).toEqual(q({ q: "sam", sort: "amount_desc", thanked: "no" }))
    expect(applyShortcut(busy, "no_fund")).toEqual(q({ q: "sam", sort: "amount_desc", fund: "none" }))
    expect(applyShortcut(busy, "quickbooks_failed")).toEqual(
      q({ q: "sam", sort: "amount_desc", quickbooks: "failed" })
    )
  })
  it("shortcutOf reads the filters exactly, ignoring words and sort", () => {
    expect(shortcutOf(q())).toBe("everything")
    expect(shortcutOf(q({ q: "sam", sort: "amount_asc" }))).toBe("everything")
    expect(shortcutOf(q({ thanked: "no", q: "x" }))).toBe("not_thanked")
    expect(shortcutOf(q({ fund: "none" }))).toBe("no_fund")
    expect(shortcutOf(q({ quickbooks: "failed" }))).toBe("quickbooks_failed")
    expect(shortcutOf(q({ thanked: "no", fund: "none" }))).toBeNull()
    expect(shortcutOf(q({ thanked: "yes" }))).toBeNull()
    expect(shortcutOf(q({ fund: ID_A }))).toBeNull()
    expect(shortcutOf(q({ dates: { kind: "this_year" } }))).toBeNull()
    expect(shortcutOf(q({ quickbooks: "pending" }))).toBeNull()
  })
  it("round trips", () => {
    for (const key of SHORTCUTS) expect(shortcutOf(applyShortcut(busy, key))).toBe(key)
  })
})

describe("activeFilters", () => {
  const funds: GivingOption[] = [{ id: ID_A, name: "General fund" }]
  const campaigns: GivingOption[] = [{ id: ID_B, name: "Spring appeal" }]
  const categories: GivingOption[] = [{ id: "cccccccc-0000-0000-0000-000000000000", name: "Tithes" }]
  const names = { funds, campaigns, categories, fiscalYearStartMonth: 1, today: "2026-12-03" }

  it("is empty when nothing is on", () => {
    expect(activeFilters(q({ q: "sam", sort: "amount_desc" }), names)).toEqual([])
  })
  it("gives one chip per filter in the fixed order", () => {
    const out = activeFilters(
      q({
        quickbooks: "failed",
        thanked: "no",
        method: "check",
        category: "cccccccc-0000-0000-0000-000000000000",
        campaign: ID_B,
        fund: ID_A,
        dates: { kind: "this_year" },
      }),
      names
    )
    expect(out).toEqual([
      { key: "dates", label: "This year" },
      { key: "fund", label: "Fund: General fund" },
      { key: "campaign", label: "Campaign: Spring appeal" },
      { key: "category", label: "Category: Tithes" },
      { key: "method", label: "Given by: Check" },
      { key: "thanked", label: "Not thanked yet" },
      { key: "quickbooks", label: "Didn't go through" },
    ])
  })
  it("words the dates", () => {
    const labelOf = (dates: GiftsQuery["dates"], startMonth = 1) =>
      activeFilters(q({ dates }), { ...names, fiscalYearStartMonth: startMonth })[0].label
    expect(labelOf({ kind: "this_year" })).toBe("This year")
    expect(labelOf({ kind: "last_year" })).toBe("Last year")
    expect(labelOf({ kind: "this_year" }, 7)).toBe("This fiscal year")
    expect(labelOf({ kind: "last_year" }, 7)).toBe("Last fiscal year")
    expect(labelOf({ kind: "between", from: "2026-01-01", to: "2026-03-31" })).toBe("Jan 1 – Mar 31, 2026")
    expect(labelOf({ kind: "between", from: "2025-12-01", to: "2026-01-31" })).toBe("Dec 1, 2025 – Jan 31, 2026")
    expect(labelOf({ kind: "between", from: "2026-05-05", to: "2026-05-05" })).toBe("May 5 – May 5, 2026")
  })
  it("words none, missing options and the other states", () => {
    expect(activeFilters(q({ fund: "none" }), names)[0].label).toBe("Fund: No fund yet")
    expect(activeFilters(q({ campaign: "none" }), names)[0].label).toBe("Campaign: No campaign")
    expect(activeFilters(q({ category: "none" }), names)[0].label).toBe("Category: No category")
    expect(activeFilters(q({ fund: ID_B }), names)[0].label).toBe("Fund: no longer exists")
    expect(activeFilters(q({ campaign: ID_A }), names)[0].label).toBe("Campaign: no longer exists")
    expect(activeFilters(q({ category: ID_A }), names)[0].label).toBe("Category: no longer exists")
    expect(activeFilters(q({ thanked: "yes" }), names)[0].label).toBe("Thanked")
    expect(activeFilters(q({ method: "daf" }), names)[0].label).toBe("Given by: Donor-advised fund")
    expect(activeFilters(q({ quickbooks: "synced" }), names)[0].label).toBe("Sent to QuickBooks")
    expect(activeFilters(q({ quickbooks: "pending" }), names)[0].label).toBe("Waiting to go")
  })
})

describe("clearFilter", () => {
  it("clears one filter and nothing else", () => {
    const busy = q({
      q: "sam",
      dates: { kind: "this_year" },
      fund: ID_A,
      campaign: ID_B,
      category: "none",
      method: "check",
      thanked: "yes",
      quickbooks: "synced",
      sort: "amount_desc",
    })
    expect(clearFilter(busy, "dates")).toEqual({ ...busy, dates: { kind: "any" } })
    expect(clearFilter(busy, "fund")).toEqual({ ...busy, fund: "any" })
    expect(clearFilter(busy, "campaign")).toEqual({ ...busy, campaign: "any" })
    expect(clearFilter(busy, "category")).toEqual({ ...busy, category: "any" })
    expect(clearFilter(busy, "method")).toEqual({ ...busy, method: "any" })
    expect(clearFilter(busy, "thanked")).toEqual({ ...busy, thanked: "any" })
    expect(clearFilter(busy, "quickbooks")).toEqual({ ...busy, quickbooks: "any" })
  })
})

describe("queriesEqual", () => {
  it("compares every field, dates by value", () => {
    const a = q({ dates: { kind: "between", from: "2026-01-01", to: "2026-02-01" } })
    expect(queriesEqual(a, q({ dates: { kind: "between", from: "2026-01-01", to: "2026-02-01" } }))).toBe(true)
    expect(queriesEqual(a, q({ dates: { kind: "between", from: "2026-01-01", to: "2026-02-02" } }))).toBe(false)
    expect(queriesEqual(q(), q())).toBe(true)
    expect(queriesEqual(q(), q({ q: "a" }))).toBe(false)
    expect(queriesEqual(q(), q({ sort: "date_asc" }))).toBe(false)
    expect(queriesEqual(q(), q({ dates: { kind: "this_year" } }))).toBe(false)
    expect(queriesEqual(q({ fund: ID_A }), q({ fund: ID_B }))).toBe(false)
    expect(queriesEqual(q({ thanked: "yes" }), q({ thanked: "no" }))).toBe(false)
  })
})
