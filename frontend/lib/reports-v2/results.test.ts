import { describe, expect, it } from "vitest"

import type { IndexRow } from "@/lib/donors-list/types"

import {
  FIRST_ROWS,
  PAGE_SIZE,
  answerSentence,
  buildCsv,
  buildRows,
  conditionClause,
  conditionLabel,
  csvFileName,
  defaultSort,
  fixedCopyLine,
  madeByLine,
  pageOf,
  parseCsv,
  periodPhrase,
  proposedName,
  showingLine,
  showingRange,
  sortRows,
  storedCell,
  totalOf,
  understoodLine,
  visibilityLabel,
} from "./results"
import {
  NO_OWNER,
  type Answer,
  type Clock,
  type Compiled,
  type Condition,
  type Criteria,
  type IsoDate,
  type Lookups,
  type Period,
  type ReportListItem,
  type ReportRow,
} from "./types"
import type { FieldCondition } from "./fields"

// ── Fixtures ─────────────────────────────────────────────────────────────

const clock: Clock = { today: "2026-12-04", fiscalYearStartMonth: 1 }
const lookups: Lookups = {
  viewerId: "me",
  team: [
    { userId: "me", name: "Enzo Bacchiocchi" },
    { userId: "dana", name: "Dana Smith" },
  ],
  tags: [
    { id: "t1", name: "Board" },
    { id: "t2", name: "Volunteer" },
    { id: "t3", name: "Major" },
  ],
  clock,
  fields: [
    { id: "f-church", key: "church", label: "Church", kind: "choice", choices: ["Grace", "Hope"] },
    { id: "f-board", key: "board", label: "Board member", kind: "text", choices: [] },
  ],
}
const resolve = (_p: Period): { from: IsoDate; to: IsoDate } => ({ from: "2025-10-01", to: "2025-12-31" })

const crit = (...conditions: Condition[]): Criteria => ({ conditions })

const gaveYearEnd: Condition = { kind: "gave", period: { preset: "last_year_end" } }
const gaveMore500: Condition = {
  kind: "gave",
  period: { preset: "last_year_end" },
  total: { op: "gt", amount: 500 },
}
const noGiftThisYear: Condition = { kind: "no_gift", period: { preset: "this_year" } }
const firstThisMonth: Condition = { kind: "first_gift", when: "in", period: { preset: "this_month" } }
const monthly: Condition = { kind: "monthly_missed" }

function ix(id: string, over: Partial<IndexRow> = {}): IndexRow {
  return {
    id,
    name: `Person ${id}`,
    donorType: "individual",
    city: null,
    state: null,
    lastGiftDate: null,
    lastGiftAmount: null,
    lifetime: null,
    assignedTo: null,
    ...over,
  }
}

function compiled(over: Partial<Compiled> = {}): Compiled {
  return { filters: [], windows: [], owner: null, monthlyMissed: false, narrowsLate: false, fields: [], ...over }
}

function rr(id: string, over: Partial<ReportRow> = {}): ReportRow {
  return {
    id,
    name: `Person ${id}`,
    city: null,
    state: null,
    lastGiftDate: null,
    lastGiftAmount: null,
    ownerId: null,
    windowTotal: null,
    ready: false,
    ...over,
  }
}

function answer(over: Partial<Answer> & { criteria: Criteria }): Answer {
  return {
    rows: [],
    window: null,
    total: null,
    mayBeIncomplete: false,
    today: clock.today,
    ...over,
  }
}

const people = (n: number): ReportRow[] => Array.from({ length: n }, (_, i) => rr(`r${i}`))

// ── buildRows ────────────────────────────────────────────────────────────

describe("buildRows", () => {
  const index = [ix("a"), ix("b"), ix("c")]
  const all = ["a", "b", "c"]

  it("keeps only matched ids, in index order", () => {
    const rows = buildRows({
      matchedIds: ["c", "a", "zzz"],
      index,
      compiled: compiled(),
      windowSums: [],
      readyIds: new Set(),
      monthlyMissedIds: null,
    })
    expect(rows.map((r) => r.id)).toEqual(["a", "c"])
  })

  it("copies the row fields and marks ready from readyIds", () => {
    const rows = buildRows({
      matchedIds: ["a"],
      index: [
        ix("a", {
          name: "Ann",
          city: "Orlando",
          state: "FL",
          lastGiftDate: "2026-06-12",
          lastGiftAmount: 15000,
          assignedTo: "dana",
        }),
      ],
      compiled: compiled(),
      windowSums: [],
      readyIds: new Set(["a"]),
      monthlyMissedIds: null,
    })
    expect(rows).toEqual([
      {
        id: "a",
        name: "Ann",
        city: "Orlando",
        state: "FL",
        lastGiftDate: "2026-06-12",
        lastGiftAmount: 15000,
        ownerId: "dana",
        windowTotal: null,
        ready: true,
      },
    ])
  })

  it("windowTotal is null with no windows and the first window's sum otherwise (0 when missing)", () => {
    const none = buildRows({
      matchedIds: all,
      index,
      compiled: compiled(),
      windowSums: [],
      readyIds: new Set(),
      monthlyMissedIds: null,
    })
    expect(none.every((r) => r.windowTotal === null)).toBe(true)

    const some = buildRows({
      matchedIds: all,
      index,
      compiled: compiled({ windows: [{ from: "2025-10-01", to: "2025-12-31" }] }),
      windowSums: [new Map([["a", 700]])],
      readyIds: new Set(),
      monthlyMissedIds: null,
    })
    expect(some.map((r) => r.windowTotal)).toEqual([700, 0, 0])
  })

  describe("window total tests", () => {
    const run = (op: "gte" | "gt", sums: Record<string, number>) =>
      buildRows({
        matchedIds: all,
        index,
        compiled: compiled({ windows: [{ from: "2025-10-01", to: "2025-12-31", total: { op, amount: 500 } }] }),
        windowSums: [new Map(Object.entries(sums))],
        readyIds: new Set(),
        monthlyMissedIds: null,
      }).map((r) => r.id)

    it("gte keeps at and over, drops just under", () => {
      expect(run("gte", { a: 500, b: 499.99, c: 500.01 })).toEqual(["a", "c"])
    })

    it("gt keeps just over, drops at and under", () => {
      expect(run("gt", { a: 500, b: 499.99, c: 500.01 })).toEqual(["c"])
    })

    it("a donor with no gifts in the window (0) fails a positive test", () => {
      expect(run("gte", {})).toEqual([])
    })

    it("compares in cents so float noise does not decide", () => {
      const sum = 0.1 + 0.2 // 0.30000000000000004
      const test = (op: "gte" | "gt") =>
        buildRows({
          matchedIds: ["a"],
          index,
          compiled: compiled({ windows: [{ from: "2025-01-01", to: "2025-12-31", total: { op, amount: 0.3 } }] }),
          windowSums: [new Map([["a", sum]])],
          readyIds: new Set(),
          monthlyMissedIds: null,
        })
      expect(test("gte")).toHaveLength(1)
      expect(test("gt")).toHaveLength(0)
    })

    it("rounds a float-noisy windowTotal to cents", () => {
      const rows = buildRows({
        matchedIds: ["a"],
        index,
        compiled: compiled({ windows: [{ from: "2025-01-01", to: "2025-12-31" }] }),
        windowSums: [new Map([["a", 0.1 + 0.2]])],
        readyIds: new Set(),
        monthlyMissedIds: null,
      })
      expect(rows[0].windowTotal).toBe(0.3)
    })
  })

  it("two windows where only the second has a test: it filters, and windowTotal is still the first's sum", () => {
    const rows = buildRows({
      matchedIds: all,
      index,
      compiled: compiled({
        windows: [
          { from: "2025-10-01", to: "2025-12-31" },
          { from: "2026-01-01", to: "2026-12-31", total: { op: "gte", amount: 100 } },
        ],
      }),
      windowSums: [
        new Map([
          ["a", 10],
          ["b", 20],
          ["c", 30],
        ]),
        new Map([
          ["a", 100],
          ["b", 99],
        ]),
      ],
      readyIds: new Set(),
      monthlyMissedIds: null,
    })
    expect(rows.map((r) => [r.id, r.windowTotal])).toEqual([["a", 10]])
  })

  describe("owner", () => {
    const owned = [ix("a", { assignedTo: "me" }), ix("b", { assignedTo: "dana" }), ix("c", { assignedTo: null })]
    const run = (owner: string | null) =>
      buildRows({
        matchedIds: all,
        index: owned,
        compiled: compiled({ owner }),
        windowSums: [],
        readyIds: new Set(),
        monthlyMissedIds: null,
      }).map((r) => r.id)

    it("no owner test keeps everyone", () => expect(run(null)).toEqual(["a", "b", "c"]))
    it("me", () => expect(run("me")).toEqual(["a"]))
    it("a teammate", () => expect(run("dana")).toEqual(["b"]))
    it("no one", () => expect(run(NO_OWNER)).toEqual(["c"]))
  })

  describe("monthly missed", () => {
    it("keeps only ids in the set", () => {
      const rows = buildRows({
        matchedIds: all,
        index,
        compiled: compiled({ monthlyMissed: true }),
        windowSums: [],
        readyIds: new Set(),
        monthlyMissedIds: new Set(["b"]),
      })
      expect(rows.map((r) => r.id)).toEqual(["b"])
    })

    it("an empty set keeps no one", () => {
      const rows = buildRows({
        matchedIds: all,
        index,
        compiled: compiled({ monthlyMissed: true }),
        windowSums: [],
        readyIds: new Set(),
        monthlyMissedIds: new Set(),
      })
      expect(rows).toEqual([])
    })

    it("throws when the set failed to load (null)", () => {
      expect(() =>
        buildRows({
          matchedIds: all,
          index,
          compiled: compiled({ monthlyMissed: true }),
          windowSums: [],
          readyIds: new Set(),
          monthlyMissedIds: null,
        })
      ).toThrow(Error)
    })

    it("ignores the set when the report has no monthly condition", () => {
      const rows = buildRows({
        matchedIds: all,
        index,
        compiled: compiled(),
        windowSums: [],
        readyIds: new Set(),
        monthlyMissedIds: new Set(["b"]),
      })
      expect(rows).toHaveLength(3)
    })
  })
})

// ── totalOf ──────────────────────────────────────────────────────────────

describe("totalOf", () => {
  it("is null when rows have no window", () => {
    expect(totalOf([rr("a"), rr("b")])).toBeNull()
    expect(totalOf([])).toBeNull()
  })
  it("adds cents-safely", () => {
    expect(totalOf([rr("a", { windowTotal: 0.1 }), rr("b", { windowTotal: 0.2 })])).toBe(0.3)
    expect(totalOf([rr("a", { windowTotal: 5000 }), rr("b", { windowTotal: 0 })])).toBe(5000)
  })
})

// ── Sorting and paging ───────────────────────────────────────────────────

describe("sorting", () => {
  it("default sort", () => {
    expect(defaultSort(true)).toEqual({ key: "window", dir: "desc" })
    expect(defaultSort(false)).toEqual({ key: "lastGift", dir: "desc" })
  })

  it("name: case- and accent-insensitive, both ways, ties by id", () => {
    const rows = [
      rr("3", { name: "bob" }),
      rr("2", { name: "Álvaro" }),
      rr("1", { name: "alice" }),
      rr("5", { name: "Emile" }),
      rr("4", { name: "Émile" }),
    ]
    expect(sortRows(rows, { key: "name", dir: "asc" }).map((r) => r.id)).toEqual(["1", "2", "3", "4", "5"])
    expect(sortRows(rows, { key: "name", dir: "desc" }).map((r) => r.id)).toEqual(["4", "5", "3", "2", "1"])
  })

  it("window: numeric, nulls last both ways, ties by id", () => {
    const rows = [
      rr("d", { windowTotal: null }),
      rr("b", { windowTotal: 20 }),
      rr("a", { windowTotal: 20 }),
      rr("c", { windowTotal: 5 }),
      rr("e", { windowTotal: null }),
    ]
    expect(sortRows(rows, { key: "window", dir: "desc" }).map((r) => r.id)).toEqual(["a", "b", "c", "d", "e"])
    expect(sortRows(rows, { key: "window", dir: "asc" }).map((r) => r.id)).toEqual(["c", "a", "b", "d", "e"])
  })

  it("lastGift: by date, nulls last both ways, ties by id", () => {
    const rows = [
      rr("d", { lastGiftDate: null }),
      rr("b", { lastGiftDate: "2026-01-01" }),
      rr("a", { lastGiftDate: "2026-01-01" }),
      rr("c", { lastGiftDate: "2025-06-30" }),
    ]
    expect(sortRows(rows, { key: "lastGift", dir: "desc" }).map((r) => r.id)).toEqual(["a", "b", "c", "d"])
    expect(sortRows(rows, { key: "lastGift", dir: "asc" }).map((r) => r.id)).toEqual(["c", "a", "b", "d"])
  })

  it("never mutates the input", () => {
    const rows = [rr("b", { name: "B" }), rr("a", { name: "A" })]
    const copy = [...rows]
    const sorted = sortRows(rows, { key: "name", dir: "asc" })
    expect(rows).toEqual(copy)
    expect(sorted).not.toBe(rows)
  })
})

describe("paging", () => {
  it("constants", () => {
    expect(FIRST_ROWS).toBe(8)
    expect(PAGE_SIZE).toBe(50)
  })

  const rows = Array.from({ length: 86 }, (_, i) => i)

  it("first and last page", () => {
    const first = pageOf(rows, 0, 50)
    expect(first).toMatchObject({ page: 0, from: 1, to: 50, pages: 2 })
    expect(first.rows).toHaveLength(50)
    const last = pageOf(rows, 1, 50)
    expect(last).toMatchObject({ page: 1, from: 51, to: 86, pages: 2 })
    expect(last.rows).toHaveLength(36)
  })

  it("clamps out-of-range, negative and non-integer pages", () => {
    expect(pageOf(rows, 99, 50).page).toBe(1)
    expect(pageOf(rows, -3, 50).page).toBe(0)
    expect(pageOf(rows, Number.NaN, 50).page).toBe(0)
    expect(pageOf(rows, 1.5, 50).page).toBe(0)
  })

  it("empty list", () => {
    expect(pageOf([], 3, 50)).toEqual({ rows: [], page: 0, from: 0, to: 0, pages: 0 })
  })

  it("showing lines", () => {
    expect(showingLine(8, 86)).toBe("Showing 8 of 86")
    expect(showingLine(8, 1204)).toBe("Showing 8 of 1,204")
    expect(showingRange(1, 50, 86)).toBe("Showing 1–50 of 86")
  })
})

// ── Wording ──────────────────────────────────────────────────────────────

describe("periodPhrase", () => {
  const phrase = (p: Period) => periodPhrase(p, clock, resolve)

  it.each([
    ["this_year", "this year"],
    ["last_year", "last year"],
    ["this_month", "this month"],
    ["last_month", "last month"],
    ["last_12_months", "in the last 12 months"],
    ["last_year_end", "last year-end"],
    ["this_fiscal_year", "this fiscal year"],
    ["last_fiscal_year", "last fiscal year"],
  ] as const)("preset %s", (preset, after) => {
    expect(phrase({ preset })).toEqual({ after, heading: `Gave ${after}` })
  })

  it("fixed dates in one year", () => {
    expect(phrase({ from: "2026-03-01", to: "2026-04-30" })).toEqual({
      after: "between March 1 and April 30, 2026",
      heading: "Gave Mar 1 to Apr 30, 2026",
    })
  })

  it("fixed dates across years", () => {
    expect(phrase({ from: "2025-12-01", to: "2026-01-31" })).toEqual({
      after: "between December 1, 2025 and January 31, 2026",
      heading: "Gave Dec 1, 2025 to Jan 31, 2026",
    })
  })

  it("a single day", () => {
    expect(phrase({ from: "2026-03-01", to: "2026-03-01" })).toEqual({
      after: "on March 1, 2026",
      heading: "Gave on Mar 1, 2026",
    })
  })
})

describe("conditionClause", () => {
  const clause = (c: Condition, n: number) => conditionClause(c, n, lookups, resolve)
  const both = (c: Condition, plural: string, singular: string) => {
    expect(clause(c, 5)).toBe(plural)
    expect(clause(c, 0)).toBe(plural)
    expect(clause(c, 1)).toBe(singular)
  }

  it("gave", () => {
    both(gaveYearEnd, "gave last year-end", "gave last year-end")
    both(
      { kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 500 } },
      "gave $500 or more this year",
      "gave $500 or more this year"
    )
    both(gaveMore500, "gave more than $500 last year-end", "gave more than $500 last year-end")
    both(
      { kind: "gave", period: { from: "2026-03-01", to: "2026-04-30" } },
      "gave between March 1 and April 30, 2026",
      "gave between March 1 and April 30, 2026"
    )
  })

  it("did not give", () => {
    both(noGiftThisYear, "have not given yet this year", "has not given yet this year")
    both(
      { kind: "no_gift", period: { preset: "this_month" } },
      "have not given yet this month",
      "has not given yet this month"
    )
    both(
      { kind: "no_gift", period: { preset: "this_fiscal_year" } },
      "have not given yet this fiscal year",
      "has not given yet this fiscal year"
    )
    both({ kind: "no_gift", period: { preset: "last_year" } }, "did not give last year", "did not give last year")
    both(
      { kind: "no_gift", period: { preset: "last_12_months" } },
      "did not give in the last 12 months",
      "did not give in the last 12 months"
    )
    both(
      { kind: "no_gift", period: { from: "2026-03-01", to: "2026-04-30" } },
      "did not give between March 1 and April 30, 2026",
      "did not give between March 1 and April 30, 2026"
    )
  })

  it("lifetime giving, every amount word", () => {
    const l = (op: "gte" | "gt" | "lte" | "lt" | "eq", amount = 5000): Condition => ({ kind: "lifetime", op, amount })
    both(l("gte"), "have given $5,000 or more in all", "has given $5,000 or more in all")
    both(l("gt"), "have given more than $5,000 in all", "has given more than $5,000 in all")
    both(l("lte"), "have given $5,000 or less in all", "has given $5,000 or less in all")
    both(l("lt"), "have given less than $5,000 in all", "has given less than $5,000 in all")
    both(l("eq"), "have given exactly $5,000 in all", "has given exactly $5,000 in all")
    both(
      { kind: "lifetime", op: "between", amount: 500, amount2: 1000 },
      "have given between $500 and $1,000 in all",
      "has given between $500 and $1,000 in all"
    )
  })

  it("amounts with cents keep them", () => {
    both(
      { kind: "lifetime", op: "gte", amount: 12.5 },
      "have given $12.50 or more in all",
      "has given $12.50 or more in all"
    )
  })

  it("last gift amount", () => {
    both({ kind: "last_gift_amount", op: "gte", amount: 1000 }, "last gave $1,000 or more", "last gave $1,000 or more")
    both({ kind: "last_gift_amount", op: "lt", amount: 1000 }, "last gave less than $1,000", "last gave less than $1,000")
  })

  it("last gift date", () => {
    both(
      { kind: "last_gift_date", when: "in", period: { preset: "this_month" } },
      "last gave this month",
      "last gave this month"
    )
    both(
      { kind: "last_gift_date", when: "before", date: "2025-03-01" },
      "last gave before March 1, 2025",
      "last gave before March 1, 2025"
    )
    both(
      { kind: "last_gift_date", when: "after", date: "2025-03-01" },
      "last gave after March 1, 2025",
      "last gave after March 1, 2025"
    )
  })

  it("first gift", () => {
    both(firstThisMonth, "gave for the first time this month", "gave for the first time this month")
    both(
      { kind: "first_gift", when: "before", date: "2020-01-01" },
      "first gave before January 1, 2020",
      "first gave before January 1, 2020"
    )
    both(
      { kind: "first_gift", when: "after", date: "2020-01-01" },
      "first gave after January 1, 2020",
      "first gave after January 1, 2020"
    )
  })

  it("number of gifts", () => {
    const g = (op: "gte" | "gt" | "lte" | "lt" | "eq", amount: number): Condition => ({ kind: "gift_count", op, amount })
    both(g("gte", 3), "have given 3 or more times", "has given 3 or more times")
    both(g("gt", 3), "have given more than 3 times", "has given more than 3 times")
    both(g("lte", 3), "have given 3 or fewer times", "has given 3 or fewer times")
    both(g("lt", 3), "have given fewer than 3 times", "has given fewer than 3 times")
    both(g("eq", 1), "have given exactly once", "has given exactly once")
    both(g("eq", 3), "have given exactly 3 times", "has given exactly 3 times")
    both(g("gt", 1), "have given more than once", "has given more than once")
    both(
      { kind: "gift_count", op: "between", amount: 3, amount2: 5 },
      "have given between 3 and 5 times",
      "has given between 3 and 5 times"
    )
  })

  it("city, state, zip", () => {
    both({ kind: "city", match: "is", text: "Orlando" }, "live in Orlando", "lives in Orlando")
    both({ kind: "city", match: "contains", text: "Orl" }, "live in a city containing Orl", "lives in a city containing Orl")
    both({ kind: "state", code: "FL" }, "live in FL", "lives in FL")
    both({ kind: "zip", text: "328" }, "have a zip code containing 328", "has a zip code containing 328")
  })

  it("paid by", () => {
    both({ kind: "paid_by", method: "check" }, "have given by check", "has given by check")
    both({ kind: "paid_by", method: "Credit Card" }, "have given by credit card", "has given by credit card")
  })

  it("tagged, one and several, and a removed tag", () => {
    both({ kind: "tagged", tagIds: ["t1"] }, "are tagged Board", "is tagged Board")
    both({ kind: "tagged", tagIds: ["t1", "t2"] }, "are tagged Board or Volunteer", "is tagged Board or Volunteer")
    both(
      { kind: "tagged", tagIds: ["t1", "t2", "t3"] },
      "are tagged Board, Volunteer or Major",
      "is tagged Board, Volunteer or Major"
    )
    both(
      { kind: "tagged", tagIds: ["gone"] },
      "are tagged a tag that was removed",
      "is tagged a tag that was removed"
    )
    both(
      { kind: "tagged", tagIds: ["t1", "gone"] },
      "are tagged Board or a tag that was removed",
      "is tagged Board or a tag that was removed"
    )
  })

  it("lifecycle", () => {
    both({ kind: "lifecycle", status: "Lapsed" }, "are lapsed", "is lapsed")
    both({ kind: "lifecycle", status: "Lost" }, "are lost", "is lost")
    both({ kind: "lifecycle", status: "New" }, "are new", "is new")
    both({ kind: "lifecycle", status: "Active" }, "are active", "is active")
  })

  it("looked after by", () => {
    both({ kind: "owner", who: "me" }, "are looked after by you", "is looked after by you")
    both({ kind: "owner", who: "dana" }, "are looked after by Dana", "is looked after by Dana")
    both(
      { kind: "owner", who: "left" },
      "are looked after by someone who has left the team",
      "is looked after by someone who has left the team"
    )
    both({ kind: "owner", who: NO_OWNER }, "have no one looking after them", "has no one looking after them")
  })

  it("monthly givers", () => {
    both(monthly, "give monthly and missed a gift", "gives monthly and missed a gift")
  })
})

describe("answerSentence", () => {
  const say = (a: Answer) => answerSentence(a, lookups, resolve)

  it("one clause, many people", () => {
    const rows = people(86)
    expect(say(answer({ criteria: crit(firstThisMonth), rows })).sentence).toBe(
      "86 people gave for the first time this month."
    )
  })

  it("two clauses joined with and, count equals rows", () => {
    const rows = people(86)
    const out = say(
      answer({ criteria: crit(gaveMore500, noGiftThisYear), rows, window: { from: "2025-10-01", to: "2025-12-31" }, total: 131750 })
    )
    expect(out.sentence).toBe("86 people gave more than $500 last year-end and have not given yet this year.")
    expect(out.total).toBe("Together they gave $131,750 then.")
    expect(out.note).toBeNull()
  })

  it("three clauses use commas and a final ', and '", () => {
    const rows = people(4)
    const out = say(
      answer({
        criteria: crit(gaveYearEnd, noGiftThisYear, { kind: "state", code: "FL" }),
        rows,
        window: { from: "2025-10-01", to: "2025-12-31" },
        total: 10,
      })
    )
    expect(out.sentence).toBe("4 people gave last year-end, have not given yet this year, and live in FL.")
  })

  it("one person uses singular", () => {
    const rows = people(1)
    expect(say(answer({ criteria: crit(firstThisMonth), rows })).sentence).toBe(
      "1 person gave for the first time this month."
    )
    expect(say(answer({ criteria: crit(noGiftThisYear), rows })).sentence).toBe("1 person has not given yet this year.")
    expect(say(answer({ criteria: crit(monthly), rows })).sentence).toBe("1 person gives monthly and missed a gift.")
  })

  it("the total for one person", () => {
    const out = say(
      answer({ criteria: crit(gaveYearEnd), rows: people(1), window: { from: "2025-10-01", to: "2025-12-31" }, total: 5000 })
    )
    expect(out.total).toBe("They gave $5,000 then.")
  })

  it("no total without a window total, or without rows", () => {
    expect(say(answer({ criteria: crit(firstThisMonth), rows: people(3) })).total).toBeNull()
    expect(
      say(answer({ criteria: crit(gaveYearEnd), rows: [], window: { from: "a", to: "b" }, total: 0 })).total
    ).toBeNull()
  })

  it("zero rows", () => {
    const out = say(answer({ criteria: crit(gaveYearEnd), rows: [] }))
    expect(out).toEqual({ sentence: "No one matches that.", total: null, note: null })
  })

  it("no conditions", () => {
    expect(say(answer({ criteria: crit(), rows: people(147) })).sentence).toBe("All 147 people on your list.")
    expect(say(answer({ criteria: crit(), rows: people(1) })).sentence).toBe("The 1 person on your list.")
    expect(say(answer({ criteria: crit(), rows: people(1204) })).sentence).toBe("All 1,204 people on your list.")
  })

  it("large counts use thousands separators", () => {
    expect(say(answer({ criteria: crit(firstThisMonth), rows: people(1204) })).sentence).toBe(
      "1,204 people gave for the first time this month."
    )
  })

  it("may be incomplete: no count, plural wording, and a note", () => {
    const out = say(
      answer({
        criteria: crit({ kind: "gift_count", op: "gte", amount: 3 }),
        rows: people(1),
        mayBeIncomplete: true,
      })
    )
    expect(out.sentence).toBe("These people have given 3 or more times.")
    expect(out.note).toBe(
      "This list may be incomplete: Vantage reads 5,000 people at a time for this kind of question."
    )
  })

  it("may be incomplete with zero rows keeps the note", () => {
    const out = say(answer({ criteria: crit(monthly), rows: [], mayBeIncomplete: true }))
    expect(out.sentence).toBe("No one matches that.")
    expect(out.note).not.toBeNull()
  })

  it("the count in the sentence always equals rows.length", () => {
    for (const n of [1, 2, 7, 50, 999, 1000]) {
      const out = say(answer({ criteria: crit(noGiftThisYear), rows: people(n) }))
      const m = /^([\d,]+) (person|people) /.exec(out.sentence)
      expect(m).not.toBeNull()
      expect(Number((m as RegExpExecArray)[1].replace(/,/g, ""))).toBe(n)
      expect((m as RegExpExecArray)[2]).toBe(n === 1 ? "person" : "people")
    }
  })
})

describe("understoodLine", () => {
  const line = (c: Criteria) => understoodLine(c, lookups, resolve)

  it("the spec example", () => {
    expect(line(crit(gaveMore500, noGiftThisYear))).toBe(
      "Showing: gave last year-end · more than $500 then · no gift this year so far"
    )
  })
  it("no conditions", () => expect(line(crit())).toBe("Showing: everyone"))
  it("the three suggestions", () => {
    expect(line(crit(gaveYearEnd, noGiftThisYear))).toBe("Showing: gave last year-end · no gift this year so far")
    expect(line(crit(firstThisMonth))).toBe("Showing: first gift this month")
    expect(line(crit(monthly))).toBe("Showing: monthly givers who missed a gift")
  })
  it("gte total", () => {
    expect(line(crit({ kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 500 } }))).toBe(
      "Showing: gave this year · $500 or more then"
    )
  })
  it("removed tag and departed teammate", () => {
    expect(line(crit({ kind: "tagged", tagIds: ["gone"] }))).toBe("Showing: tagged a tag that was removed")
    expect(line(crit({ kind: "owner", who: "left" }))).toBe(
      "Showing: looked after by someone who has left the team"
    )
  })
  it("owner words", () => {
    expect(line(crit({ kind: "owner", who: "me" }))).toBe("Showing: looked after by you")
    expect(line(crit({ kind: "owner", who: "dana" }))).toBe("Showing: looked after by Dana")
    expect(line(crit({ kind: "owner", who: NO_OWNER }))).toBe("Showing: no one looking after them")
  })
})

describe("conditionLabel", () => {
  const label = (c: Condition) => conditionLabel(c, lookups, resolve)

  it("gave with and without an amount", () => {
    expect(label(gaveYearEnd)).toBe("Gave last year-end")
    expect(label(gaveMore500)).toBe("Gave last year-end, more than $500 in that time")
  })
  it("did not give", () => {
    expect(label(noGiftThisYear)).toBe("Did not give this year so far")
    expect(label({ kind: "no_gift", period: { preset: "last_year" } })).toBe("Did not give last year")
  })
  it("others", () => {
    expect(label({ kind: "lifetime", op: "gte", amount: 5000 })).toBe("Lifetime giving: $5,000 or more")
    expect(label({ kind: "last_gift_amount", op: "lt", amount: 50 })).toBe("Last gift amount: less than $50")
    expect(label({ kind: "last_gift_date", when: "before", date: "2025-03-01" })).toBe(
      "Last gift before March 1, 2025"
    )
    expect(label(firstThisMonth)).toBe("First gift this month")
    expect(label({ kind: "gift_count", op: "gte", amount: 3 })).toBe("Number of gifts: 3 or more times")
    expect(label({ kind: "city", match: "is", text: "Orlando" })).toBe("City is Orlando")
    expect(label({ kind: "city", match: "contains", text: "Orl" })).toBe("City contains Orl")
    expect(label({ kind: "state", code: "FL" })).toBe("State: FL")
    expect(label({ kind: "zip", text: "328" })).toBe("Zip code contains 328")
    expect(label({ kind: "paid_by", method: "Check" })).toBe("Paid by check")
    expect(label({ kind: "tagged", tagIds: ["t1", "t2"] })).toBe("Tagged Board or Volunteer")
    expect(label({ kind: "lifecycle", status: "Lapsed" })).toBe("Lifecycle: lapsed")
    expect(label({ kind: "owner", who: "dana" })).toBe("Looked after by Dana")
    expect(label({ kind: "owner", who: NO_OWNER })).toBe("Looked after by no one")
    expect(label(monthly)).toBe("Monthly givers who missed a gift")
  })
})

describe("proposedName", () => {
  const name = (c: Criteria) => proposedName(c, lookups, resolve)

  it("the three suggestions", () => {
    expect(name(crit(gaveYearEnd, noGiftThisYear))).toBe("Gave last year-end, not yet this year")
    expect(name(crit(firstThisMonth))).toBe("First gift this month")
    expect(name(crit(monthly))).toBe("Monthly givers who missed a gift")
  })
  it("no conditions", () => expect(name(crit())).toBe("Everyone"))
  it("an amount goes before the period", () => {
    expect(name(crit(gaveMore500))).toBe("Gave more than $500 last year-end")
  })
  it("removed tag and departed teammate", () => {
    expect(name(crit({ kind: "tagged", tagIds: ["gone"] }))).toBe("Tagged a tag that was removed")
    expect(name(crit({ kind: "owner", who: "left" }))).toBe("Looked after by someone who has left the team")
  })
  it("is at most 120 characters, cut at a clause boundary", () => {
    const long = crit(
      { kind: "tagged", tagIds: ["t1", "t2", "t3"] },
      { kind: "city", match: "contains", text: "x".repeat(40) },
      { kind: "paid_by", method: "y".repeat(40) },
      { kind: "zip", text: "z".repeat(40) }
    )
    const out = name(long)
    expect(out.length).toBeLessThanOrEqual(120)
    expect(out.startsWith("Tagged Board, Volunteer or Major")).toBe(true)
    expect(out.endsWith(",")).toBe(false)
    expect(out).not.toContain("zzzz")
  })
  it("a single clause longer than 120 is cut hard", () => {
    const out = name(crit({ kind: "city", match: "contains", text: "x".repeat(300) }))
    expect(out.length).toBeLessThanOrEqual(120)
  })
})

// ── Lists ────────────────────────────────────────────────────────────────

function item(over: Partial<ReportListItem> = {}): ReportListItem {
  return {
    id: "r1",
    title: "T",
    createdAt: "2026-11-23T14:00:00",
    madeBy: { userId: "dana", name: "Dana Smith" },
    mine: false,
    canManage: false,
    visibility: "private",
    sharedWithCount: 0,
    sharedWith: [],
    folderId: null,
    kind: "live",
    ...over,
  }
}

describe("visibilityLabel", () => {
  it("every case", () => {
    expect(visibilityLabel(item({ visibility: "private" }))).toBe("Only me")
    expect(visibilityLabel(item({ visibility: "shared" }))).toBe("Team")
    expect(visibilityLabel(item({ visibility: "specific", sharedWithCount: 1 }))).toBe("1 person")
    expect(visibilityLabel(item({ visibility: "specific", sharedWithCount: 2 }))).toBe("2 people")
  })
})

describe("madeByLine", () => {
  const today = "2026-12-04"
  it("by you", () => {
    expect(madeByLine(item({ mine: true, madeBy: { userId: "me", name: "Enzo B" } }), today, false)).toBe(
      "Made by you · Nov 23"
    )
  })
  it("by a teammate, first name only", () => {
    expect(madeByLine(item(), today, false)).toBe("Made by Dana · Nov 23")
  })
  it("no maker or no name: just the date", () => {
    expect(madeByLine(item({ madeBy: null, mine: true }), today, false)).toBe("Nov 23")
    expect(madeByLine(item({ madeBy: { userId: "x", name: null } }), today, false)).toBe("Nov 23")
    expect(madeByLine(item({ madeBy: { userId: "x", name: "  " } }), today, false)).toBe("Nov 23")
  })
  it("shared", () => {
    expect(madeByLine(item({ madeBy: { userId: "sam", name: "Sam Lee" }, createdAt: "2026-11-20T09:00:00" }), today, true)).toBe(
      "Shared by Sam · Nov 20"
    )
    expect(madeByLine(item({ madeBy: null }), today, true)).toBe("Nov 23")
  })
  it("a date in another year shows the year", () => {
    expect(madeByLine(item({ createdAt: "2025-11-23T09:00:00" }), today, false)).toBe("Made by Dana · Nov 23, 2025")
  })
})

describe("fixedCopyLine", () => {
  it("always with the year", () => {
    expect(fixedCopyLine("copy", "2026-03-11T10:00:00Z")).toBe("A fixed copy from Mar 11, 2026")
    expect(fixedCopyLine("list", "2026-03-11T10:00:00Z")).toBe("A saved list from Mar 11, 2026")
  })
})

// ── CSV ──────────────────────────────────────────────────────────────────

describe("buildCsv", () => {
  it("plain rows with CRLF and no trailing newline", () => {
    expect(buildCsv(["a", "b"], [["1", "2"]])).toBe("a,b\r\n1,2")
  })
  it("quotes commas, quotes and line breaks", () => {
    expect(buildCsv(["h"], [["a,b"], ['say "hi"'], ["x\ny"]])).toBe('h\r\n"a,b"\r\n"say ""hi"""\r\n"x\ny"')
  })
  it.each([
    ["=", "=SUM(A1)"],
    ["+", "+1"],
    ["-", "-1"],
    ["@", "@x"],
    ["tab", "\tx"],
  ])("formula guard for %s", (_n, value) => {
    expect(buildCsv(["h"], [[value]])).toBe(`h\r\n'${value}`)
  })
  it("guards a leading carriage return (and quotes it)", () => {
    expect(buildCsv(["h"], [["\rx"]])).toBe(`h\r\n"'\rx"`)
  })
  it("guards headers too", () => {
    expect(buildCsv(["=bad", "ok"], [])).toBe("'=bad,ok")
  })
  it("only the first character matters", () => {
    expect(buildCsv(["h"], [["a=b"], ["a-b"]])).toBe("h\r\na=b\r\na-b")
  })
})

describe("storedCell", () => {
  it.each([
    ["=", "=HYPERLINK(\"http://x\")"],
    ["@", "@SUM(A1)"],
    ["tab", "\tx"],
    ["carriage return", "\rx"],
    ["+ with letters", "+cmd|' /C calc'!A0"],
    ["- with letters", "-2+3+cmd|' /C calc'!A0"],
  ])("guards a cell starting with %s", (_n, value) => {
    expect(storedCell(value)).toBe(`'${value}`)
  })
  it.each([["+1 555 123 4567"], ["+44 (20) 7946-0958"], ["-50"], ["-$1,250.00"], ["-"]])(
    "leaves a number or phone number readable: %s",
    (value) => {
      expect(storedCell(value)).toBe(value)
    }
  )
  it("leaves ordinary text and a symbol later in the text alone", () => {
    expect(storedCell("Mary Smith")).toBe("Mary Smith")
    expect(storedCell("a=b")).toBe("a=b")
    expect(storedCell("")).toBe("")
  })
})

describe("parseCsv", () => {
  it("empty text", () => {
    expect(parseCsv("")).toEqual({ headers: [], rows: [] })
    expect(parseCsv("\uFEFF")).toEqual({ headers: [], rows: [] })
  })
  it("simple, LF and CRLF, trailing newline", () => {
    expect(parseCsv("a,b\n1,2\n")).toEqual({ headers: ["a", "b"], rows: [["1", "2"]] })
    expect(parseCsv("a,b\r\n1,2\r\n3,4\r\n")).toEqual({
      headers: ["a", "b"],
      rows: [
        ["1", "2"],
        ["3", "4"],
      ],
    })
  })
  it("strips a BOM", () => {
    expect(parseCsv("\uFEFFa,b\n1,2")).toEqual({ headers: ["a", "b"], rows: [["1", "2"]] })
  })
  it("quoted fields with commas, doubled quotes and newlines", () => {
    expect(parseCsv('a,b\n"x,y","say ""hi"""\n"l1\nl2",z')).toEqual({
      headers: ["a", "b"],
      rows: [
        ["x,y", 'say "hi"'],
        ["l1\nl2", "z"],
      ],
    })
  })
  it("pads short rows to the header length", () => {
    expect(parseCsv("a,b,c\n1\n1,2")).toEqual({
      headers: ["a", "b", "c"],
      rows: [
        ["1", "", ""],
        ["1", "2", ""],
      ],
    })
  })
  it("skips blank lines", () => {
    expect(parseCsv("a,b\n\n1,2\n\n")).toEqual({ headers: ["a", "b"], rows: [["1", "2"]] })
  })
  it("keeps empty fields", () => {
    expect(parseCsv("a,b\n,\n")).toEqual({ headers: ["a", "b"], rows: [["", ""]] })
  })
  it("round trips with commas, quotes and newlines", () => {
    const headers = ["Name", "Note, with comma", 'Quote "q"']
    const rows = [
      ["Ann", "a,b", 'say "hi"'],
      ["Bob", "line1\nline2", "line1\r\nline2"],
      ["", "", ""],
    ]
    expect(parseCsv(buildCsv(headers, rows))).toEqual({ headers, rows })
  })
  it("a guarded cell round-trips with its quote", () => {
    expect(parseCsv(buildCsv(["h"], [["=1+1"]]))).toEqual({ headers: ["h"], rows: [["'=1+1"]] })
  })
})

describe("csvFileName", () => {
  it("slugs the title", () => {
    expect(csvFileName("Gave last year-end, not yet this year", "2026-12-04")).toBe(
      "gave-last-year-end-not-yet-this-year-2026-12-04.csv"
    )
  })
  it("drops accents", () => {
    expect(csvFileName("Café Donors", "2026-12-04")).toBe("cafe-donors-2026-12-04.csv")
  })
  it("empty or symbol-only titles", () => {
    expect(csvFileName("", "2026-12-04")).toBe("report-2026-12-04.csv")
    expect(csvFileName("  !!! ", "2026-12-04")).toBe("report-2026-12-04.csv")
  })
  it("at most 60 characters of title, no trailing hyphen", () => {
    const name = csvFileName(`${"a".repeat(59)} bcd`, "2026-12-04")
    expect(name).toBe(`${"a".repeat(59)}-2026-12-04.csv`)
    expect(csvFileName("x".repeat(100), "2026-12-04")).toBe(`${"x".repeat(60)}-2026-12-04.csv`)
  })
})

// ── Field conditions ─────────────────────────────────────────────────────

describe("field conditions in words", () => {
  const church: FieldCondition = {
    kind: "field",
    fieldId: "f-church",
    test: { type: "choice", op: "one_of", choices: ["Grace", "Hope"] },
  }
  const boardFilled: FieldCondition = { kind: "field", fieldId: "f-board", test: { type: "any", op: "filled" } }
  const gone: FieldCondition = { kind: "field", fieldId: "f-gone", test: { type: "any", op: "empty" } }

  it("answerSentence puts the count first", () => {
    expect(answerSentence(answer({ criteria: crit(church), rows: people(3) }), lookups, resolve).sentence).toBe(
      "3 people whose Church is Grace or Hope."
    )
  })

  it("the verb of an 'any' clause follows the count", () => {
    expect(answerSentence(answer({ criteria: crit(boardFilled), rows: people(1) }), lookups, resolve).sentence).toBe(
      "1 person who has Board member filled in."
    )
    expect(conditionClause(boardFilled, 2, lookups, resolve)).toBe("who have Board member filled in")
  })

  it("proposedName, conditionLabel and understoodLine", () => {
    expect(proposedName(crit(church), lookups, resolve)).toBe("Church is Grace or Hope")
    expect(conditionLabel(church, lookups, resolve)).toBe("Church is Grace or Hope")
    expect(understoodLine(crit(church), lookups, resolve)).toBe("Showing: Church is Grace or Hope")
  })

  it("a field that was removed", () => {
    expect(conditionLabel(gone, lookups, resolve)).toBe("A field that was removed is empty")
    expect(proposedName(crit(gone), lookups, resolve)).toBe("A field that was removed is empty")
  })
})
