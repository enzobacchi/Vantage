import { describe, expect, it } from "vitest"

import { filtersArraySchema } from "@/lib/reports/filter-schema"

import {
  SUGGESTIONS,
  addableFields,
  addableKinds,
  buildFilterCriteria,
  classifyStored,
  compile,
  criteriaSchema,
  defaultCondition,
  defaultFieldCondition,
  fromEngineFilters,
  listColumnsToWrite,
  parseCriteria,
  periodChoices,
  resolvePeriod,
  sameCriteria,
  storedListColumns,
} from "./criteria"
import {
  MAX_CONDITIONS,
  NO_OWNER,
  PERIOD_PRESETS,
  type Clock,
  type Condition,
  type ConditionKind,
  type Criteria,
  type PeriodPreset,
  type StoredReport,
} from "./types"
import type { FieldCondition, FieldDef, FieldTest } from "./fields"

const TODAY = "2026-12-04"
const TAG_A = "11111111-1111-4111-8111-111111111111"
const TAG_B = "22222222-2222-4222-8222-222222222222"
const USER = "33333333-3333-4333-8333-333333333333"

function clock(today = TODAY, fiscalYearStartMonth = 1): Clock {
  return { today, fiscalYearStartMonth }
}

function range(preset: PeriodPreset, today = TODAY, fy = 1) {
  return resolvePeriod({ preset }, clock(today, fy))
}

describe("resolvePeriod: ordinary day", () => {
  it.each<[PeriodPreset, string, string]>([
    ["this_year", "2026-01-01", "2026-12-04"],
    ["last_year", "2025-01-01", "2025-12-31"],
    ["this_month", "2026-12-01", "2026-12-04"],
    ["last_month", "2026-11-01", "2026-11-30"],
    ["last_12_months", "2025-12-05", "2026-12-04"],
    ["last_year_end", "2025-10-01", "2025-12-31"],
    ["this_fiscal_year", "2026-01-01", "2026-12-04"],
    ["last_fiscal_year", "2025-01-01", "2025-12-31"],
  ])("%s", (preset, from, to) => {
    expect(range(preset)).toEqual({ from, to })
  })

  it("returns fixed dates as they are", () => {
    expect(resolvePeriod({ from: "2026-03-01", to: "2026-04-30" }, clock())).toEqual({
      from: "2026-03-01",
      to: "2026-04-30",
    })
  })
})

describe("resolvePeriod: edges", () => {
  it("Jan 1", () => {
    expect(range("this_year", "2026-01-01")).toEqual({ from: "2026-01-01", to: "2026-01-01" })
    expect(range("this_month", "2026-01-01")).toEqual({ from: "2026-01-01", to: "2026-01-01" })
    expect(range("last_month", "2026-01-01")).toEqual({ from: "2025-12-01", to: "2025-12-31" })
    expect(range("last_12_months", "2026-01-01")).toEqual({ from: "2025-01-02", to: "2026-01-01" })
    expect(range("last_year", "2026-01-01")).toEqual({ from: "2025-01-01", to: "2025-12-31" })
  })

  it("Dec 31", () => {
    expect(range("this_year", "2026-12-31")).toEqual({ from: "2026-01-01", to: "2026-12-31" })
    expect(range("last_month", "2026-12-31")).toEqual({ from: "2026-11-01", to: "2026-11-30" })
    expect(range("last_12_months", "2026-12-31")).toEqual({ from: "2026-01-01", to: "2026-12-31" })
  })

  it("last_month for each month length", () => {
    expect(range("last_month", "2026-03-31")).toEqual({ from: "2026-02-01", to: "2026-02-28" })
    expect(range("last_month", "2028-03-31")).toEqual({ from: "2028-02-01", to: "2028-02-29" })
    expect(range("last_month", "2028-03-01")).toEqual({ from: "2028-02-01", to: "2028-02-29" })
    expect(range("last_month", "2026-05-15")).toEqual({ from: "2026-04-01", to: "2026-04-30" })
    expect(range("last_month", "2026-02-15")).toEqual({ from: "2026-01-01", to: "2026-01-31" })
  })

  it("last_12_months around February", () => {
    expect(range("last_12_months", "2027-02-28")).toEqual({ from: "2026-03-01", to: "2027-02-28" })
    expect(range("last_12_months", "2028-02-29")).toEqual({ from: "2027-03-01", to: "2028-02-29" })
    expect(range("last_12_months", "2028-02-28")).toEqual({ from: "2027-03-01", to: "2028-02-28" })
    expect(range("last_12_months", "2028-03-01")).toEqual({ from: "2027-03-02", to: "2028-03-01" })
  })

  it("last_year in a leap year's aftermath and last_year_end", () => {
    expect(range("last_year", "2029-02-10")).toEqual({ from: "2028-01-01", to: "2028-12-31" })
    expect(range("last_year_end", "2029-01-01")).toEqual({ from: "2028-10-01", to: "2028-12-31" })
  })

  it("fiscal year starting in July", () => {
    expect(range("this_fiscal_year", "2026-06-30", 7)).toEqual({ from: "2025-07-01", to: "2026-06-30" })
    expect(range("last_fiscal_year", "2026-06-30", 7)).toEqual({ from: "2024-07-01", to: "2025-06-30" })
    expect(range("this_fiscal_year", "2026-07-01", 7)).toEqual({ from: "2026-07-01", to: "2026-07-01" })
    expect(range("last_fiscal_year", "2026-07-01", 7)).toEqual({ from: "2025-07-01", to: "2026-06-30" })
    expect(range("this_fiscal_year", "2026-12-04", 7)).toEqual({ from: "2026-07-01", to: "2026-12-04" })
  })

  it("fiscal year starting in October", () => {
    expect(range("this_fiscal_year", "2026-09-30", 10)).toEqual({ from: "2025-10-01", to: "2026-09-30" })
    expect(range("last_fiscal_year", "2026-09-30", 10)).toEqual({ from: "2024-10-01", to: "2025-09-30" })
    expect(range("this_fiscal_year", "2026-10-01", 10)).toEqual({ from: "2026-10-01", to: "2026-10-01" })
    expect(range("last_fiscal_year", "2026-10-01", 10)).toEqual({ from: "2025-10-01", to: "2026-09-30" })
    expect(range("this_fiscal_year", "2026-01-15", 10)).toEqual({ from: "2025-10-01", to: "2026-01-15" })
  })

  it("fiscal start month 1 equals the calendar year", () => {
    for (const today of ["2026-01-01", "2026-06-15", "2026-12-31", "2028-02-29"]) {
      expect(range("this_fiscal_year", today, 1)).toEqual(range("this_year", today))
      expect(range("last_fiscal_year", today, 1)).toEqual(range("last_year", today))
    }
  })
})

describe("periodChoices", () => {
  it("lists every preset in order when the fiscal year starts mid-year", () => {
    expect(periodChoices(7)).toEqual([...PERIOD_PRESETS])
    expect(periodChoices(10)).toEqual([...PERIOD_PRESETS])
  })

  it("drops the two fiscal choices when the fiscal year starts in January", () => {
    expect(periodChoices(1)).toEqual([
      "this_year",
      "last_year",
      "this_month",
      "last_month",
      "last_12_months",
      "last_year_end",
    ])
  })
})

describe("compile: every condition kind", () => {
  const c = clock()
  const one = (condition: Condition) => compile({ conditions: [condition] }, c)

  const cases: Array<[string, Condition, unknown]> = [
    [
      "gave",
      { kind: "gave", period: { preset: "last_year_end" } },
      { field: "donation_activity", operator: "gave_between", value: "2025-10-01", value2: "2025-12-31" },
    ],
    [
      "no_gift",
      { kind: "no_gift", period: { preset: "this_year" } },
      { field: "donation_activity", operator: "no_gift_between", value: "2026-01-01", value2: "2026-12-04" },
    ],
    ["lifetime gte", { kind: "lifetime", op: "gte", amount: 5000 }, { field: "total_lifetime_value", operator: "gte", value: 5000 }],
    [
      "lifetime between",
      { kind: "lifetime", op: "between", amount: 100, amount2: 500 },
      { field: "total_lifetime_value", operator: "between", value: 100, value2: 500 },
    ],
    ["last_gift_amount lt", { kind: "last_gift_amount", op: "lt", amount: 50 }, { field: "last_donation_amount", operator: "lt", value: 50 }],
    ["gift_count eq", { kind: "gift_count", op: "eq", amount: 1 }, { field: "gift_count", operator: "eq", value: 1 }],
    [
      "last_gift_date in",
      { kind: "last_gift_date", when: "in", period: { preset: "this_month" } },
      { field: "last_donation_date", operator: "between", value: "2026-12-01", value2: "2026-12-04" },
    ],
    [
      "last_gift_date before",
      { kind: "last_gift_date", when: "before", date: "2025-03-01" },
      { field: "last_donation_date", operator: "before", value: "2025-03-01" },
    ],
    [
      "last_gift_date after",
      { kind: "last_gift_date", when: "after", date: "2025-03-01" },
      { field: "last_donation_date", operator: "after", value: "2025-03-01" },
    ],
    [
      "first_gift in",
      { kind: "first_gift", when: "in", period: { from: "2026-03-01", to: "2026-04-30" } },
      { field: "first_donation_date", operator: "between", value: "2026-03-01", value2: "2026-04-30" },
    ],
    [
      "first_gift before",
      { kind: "first_gift", when: "before", date: "2020-01-01" },
      { field: "first_donation_date", operator: "before", value: "2020-01-01" },
    ],
    [
      "first_gift after",
      { kind: "first_gift", when: "after", date: "2020-01-01" },
      { field: "first_donation_date", operator: "after", value: "2020-01-01" },
    ],
    ["city contains", { kind: "city", match: "contains", text: "Orland" }, { field: "city", operator: "contains", value: "Orland" }],
    ["city is", { kind: "city", match: "is", text: "Orlando" }, { field: "city", operator: "eq", value: "Orlando" }],
    ["state", { kind: "state", code: "FL" }, { field: "state", operator: "is_exactly", value: "FL" }],
    ["zip", { kind: "zip", text: "328" }, { field: "zip", operator: "contains", value: "328" }],
    ["paid_by", { kind: "paid_by", method: "check" }, { field: "payment_method", operator: "eq", value: "check" }],
    ["tagged", { kind: "tagged", tagIds: [TAG_A, TAG_B] }, { field: "tags", operator: "in", value: [TAG_A, TAG_B] }],
    ["lifecycle", { kind: "lifecycle", status: "Lapsed" }, { field: "lifecycle_status", operator: "eq", value: "Lapsed" }],
  ]

  it.each(cases)("%s", (_name, condition, row) => {
    const out = one(condition)
    expect(out.filters).toEqual([row])
    expect(filtersArraySchema.safeParse(out.filters).success).toBe(true)
  })

  it("never emits gte or lte for the first-gift date", () => {
    for (const when of ["in", "before", "after"] as const) {
      const cond: Condition =
        when === "in"
          ? { kind: "first_gift", when, period: { preset: "this_year" } }
          : { kind: "first_gift", when, date: "2024-01-01" }
      const ops = one(cond).filters.map((f) => f.operator)
      expect(ops).not.toContain("gte")
      expect(ops).not.toContain("lte")
    }
  })

  it("owner and monthly_missed make no engine row", () => {
    const o = one({ kind: "owner", who: USER })
    expect(o.filters).toEqual([])
    expect(o.owner).toBe(USER)
    expect(one({ kind: "owner", who: NO_OWNER }).owner).toBe(NO_OWNER)
    const m = one({ kind: "monthly_missed" })
    expect(m.filters).toEqual([])
    expect(m.monthlyMissed).toBe(true)
    expect(m.owner).toBeNull()
  })

  it("no conditions compile to nothing", () => {
    expect(compile({ conditions: [] }, c)).toEqual({
      filters: [],
      windows: [],
      owner: null,
      monthlyMissed: false,
      narrowsLate: false,
      fields: [],
    })
  })

  it("collects a window per gave condition, in order, with totals", () => {
    const out = compile(
      {
        conditions: [
          { kind: "gave", period: { preset: "last_year" }, total: { op: "gt", amount: 500 } },
          { kind: "no_gift", period: { preset: "this_month" } },
          { kind: "gave", period: { preset: "this_year" } },
        ],
      },
      c
    )
    expect(out.windows).toEqual([
      { from: "2025-01-01", to: "2025-12-31", total: { op: "gt", amount: 500 } },
      { from: "2026-01-01", to: "2026-12-04" },
    ])
    expect(out.filters).toHaveLength(3)
  })

  it("a condition set of every kind (twelve rows at most) passes the engine schema", () => {
    const all: Condition[] = [
      { kind: "gave", period: { preset: "last_year" } },
      { kind: "no_gift", period: { preset: "this_year" } },
      { kind: "lifetime", op: "gte", amount: 1000 },
      { kind: "last_gift_amount", op: "gte", amount: 100 },
      { kind: "last_gift_date", when: "after", date: "2024-01-01" },
      { kind: "first_gift", when: "before", date: "2024-01-01" },
      { kind: "gift_count", op: "gte", amount: 2 },
      { kind: "city", match: "contains", text: "Or" },
      { kind: "state", code: "FL" },
      { kind: "zip", text: "328" },
      { kind: "paid_by", method: "check" },
      { kind: "tagged", tagIds: [TAG_A] },
    ]
    expect(() => compile({ conditions: all }, c)).not.toThrow()
  })

  it("throws when a condition would produce a row the engine rejects", () => {
    expect(() => compile({ conditions: [{ kind: "tagged", tagIds: [] }] }, c)).toThrow(Error)
  })
})

describe("compile: narrowsLate", () => {
  const nl = (conditions: Condition[]) => compile({ conditions }, clock()).narrowsLate

  it("is false for conditions the engine applies in the database", () => {
    expect(
      nl([
        { kind: "gave", period: { preset: "this_year" } },
        { kind: "no_gift", period: { preset: "this_year" } },
        { kind: "lifetime", op: "gte", amount: 5 },
        { kind: "last_gift_date", when: "before", date: "2025-01-01" },
        { kind: "state", code: "FL" },
        { kind: "tagged", tagIds: [TAG_A] },
        { kind: "lifecycle", status: "Active" },
      ])
    ).toBe(false)
  })

  it.each<[string, Condition]>([
    ["gift_count", { kind: "gift_count", op: "gte", amount: 2 }],
    ["first_gift", { kind: "first_gift", when: "after", date: "2020-01-01" }],
    ["gave with total", { kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 10 } }],
    ["owner", { kind: "owner", who: USER }],
    ["monthly_missed", { kind: "monthly_missed" }],
  ])("is true for %s", (_n, cond) => {
    expect(nl([cond])).toBe(true)
  })
})

describe("parseCriteria", () => {
  const ok = (condition: unknown) => parseCriteria({ conditions: [condition] })

  it("accepts a valid set and returns a clean copy", () => {
    const raw = {
      extra: 1,
      conditions: [
        { kind: "lifetime", op: "gte", amount: 100, amount2: 5, junk: true },
        { kind: "gave", period: { preset: "this_year", other: 1 }, total: { op: "gte", amount: 5, more: 1 }, x: 1 },
      ],
    }
    expect(parseCriteria(raw)).toEqual({
      conditions: [
        { kind: "lifetime", op: "gte", amount: 100 },
        { kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: 5 } },
      ],
    })
  })

  it("accepts no conditions", () => {
    expect(parseCriteria({ conditions: [] })).toEqual({ conditions: [] })
  })

  it("never throws and returns null for junk", () => {
    for (const raw of [null, undefined, 5, "x", [], {}, { conditions: "a" }, { conditions: [null] }]) {
      expect(parseCriteria(raw)).toBeNull()
    }
  })

  it("rejects unknown kinds", () => {
    expect(ok({ kind: "volunteered" })).toBeNull()
    expect(ok({})).toBeNull()
  })

  it("checks dates", () => {
    expect(ok({ kind: "gave", period: { from: "2026-02-30", to: "2026-03-01" } })).toBeNull()
    expect(ok({ kind: "gave", period: { from: "2026-13-01", to: "2026-14-01" } })).toBeNull()
    expect(ok({ kind: "gave", period: { from: "2026-3-1", to: "2026-04-01" } })).toBeNull()
    expect(ok({ kind: "gave", period: { from: "2026-05-01", to: "2026-04-01" } })).toBeNull()
    expect(ok({ kind: "gave", period: { preset: "next_year" } })).toBeNull()
    expect(ok({ kind: "gave", period: { from: "2026-04-01", to: "2026-04-01" } })).not.toBeNull()
    expect(ok({ kind: "gave", period: { from: "2028-02-29", to: "2028-03-01" } })).not.toBeNull()
    expect(ok({ kind: "gave", period: { from: "2027-02-29", to: "2027-03-01" } })).toBeNull()
    expect(ok({ kind: "last_gift_date", when: "before", date: "2026-02-31" })).toBeNull()
    expect(ok({ kind: "first_gift", when: "after", date: "yesterday" })).toBeNull()
    expect(ok({ kind: "first_gift", when: "on", date: "2026-01-01" })).toBeNull()
  })

  it("checks amounts", () => {
    expect(ok({ kind: "lifetime", op: "gte", amount: -1 })).toBeNull()
    expect(ok({ kind: "lifetime", op: "gte", amount: Number.NaN })).toBeNull()
    expect(ok({ kind: "lifetime", op: "gte", amount: Infinity })).toBeNull()
    expect(ok({ kind: "lifetime", op: "gte", amount: "5" })).toBeNull()
    expect(ok({ kind: "lifetime", op: "around", amount: 5 })).toBeNull()
    expect(ok({ kind: "lifetime", op: "gte", amount: 0 })).not.toBeNull()
    expect(ok({ kind: "last_gift_amount", op: "gte", amount: 12.5 })).not.toBeNull()
    expect(ok({ kind: "gift_count", op: "gte", amount: 2.5 })).toBeNull()
    expect(ok({ kind: "gift_count", op: "between", amount: 1, amount2: 2.5 })).toBeNull()
    expect(ok({ kind: "gift_count", op: "gte", amount: 3 })).not.toBeNull()
    expect(ok({ kind: "gave", period: { preset: "this_year" }, total: { op: "gte", amount: -5 } })).toBeNull()
    expect(ok({ kind: "gave", period: { preset: "this_year" }, total: { op: "lte", amount: 5 } })).toBeNull()
  })

  it("checks between", () => {
    expect(ok({ kind: "lifetime", op: "between", amount: 100 })).toBeNull()
    expect(ok({ kind: "lifetime", op: "between", amount: 100, amount2: 99 })).toBeNull()
    expect(ok({ kind: "lifetime", op: "between", amount: 100, amount2: -1 })).toBeNull()
    expect(ok({ kind: "lifetime", op: "between", amount: 100, amount2: 100 })).toEqual({
      conditions: [{ kind: "lifetime", op: "between", amount: 100, amount2: 100 }],
    })
  })

  it("trims text and bounds its length", () => {
    expect(ok({ kind: "city", match: "contains", text: "  Orlando " })).toEqual({
      conditions: [{ kind: "city", match: "contains", text: "Orlando" }],
    })
    expect(ok({ kind: "city", match: "contains", text: "   " })).toBeNull()
    expect(ok({ kind: "city", match: "contains", text: "" })).toBeNull()
    expect(ok({ kind: "city", match: "contains", text: "a".repeat(101) })).toBeNull()
    expect(ok({ kind: "city", match: "contains", text: "a".repeat(100) })).not.toBeNull()
    expect(ok({ kind: "city", match: "starts", text: "a" })).toBeNull()
    expect(ok({ kind: "zip", text: " 328 " })).toEqual({ conditions: [{ kind: "zip", text: "328" }] })
    expect(ok({ kind: "zip", text: "" })).toBeNull()
  })

  it("checks state codes", () => {
    expect(ok({ kind: "state", code: "fl" })).toEqual({ conditions: [{ kind: "state", code: "FL" }] })
    expect(ok({ kind: "state", code: "F" })).toBeNull()
    expect(ok({ kind: "state", code: "FLA" })).toBeNull()
    expect(ok({ kind: "state", code: "F1" })).toBeNull()
    expect(ok({ kind: "state", code: " FL" })).toBeNull()
  })

  it("normalises the payment method", () => {
    expect(ok({ kind: "paid_by", method: "  Check " })).toEqual({
      conditions: [{ kind: "paid_by", method: "check" }],
    })
    expect(ok({ kind: "paid_by", method: "" })).toBeNull()
    expect(ok({ kind: "paid_by", method: "x".repeat(41) })).toBeNull()
    expect(ok({ kind: "paid_by", method: "x".repeat(40) })).not.toBeNull()
  })

  it("checks tags and de-duplicates them", () => {
    expect(ok({ kind: "tagged", tagIds: [TAG_A, TAG_B, TAG_A] })).toEqual({
      conditions: [{ kind: "tagged", tagIds: [TAG_A, TAG_B] }],
    })
    expect(ok({ kind: "tagged", tagIds: [] })).toBeNull()
    expect(ok({ kind: "tagged", tagIds: ["not-a-uuid"] })).toBeNull()
    const many = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`)
    expect(ok({ kind: "tagged", tagIds: many })).toBeNull()
    expect(ok({ kind: "tagged", tagIds: many.slice(0, 50) })).not.toBeNull()
  })

  it("checks lifecycle and owner", () => {
    expect(ok({ kind: "lifecycle", status: "Lapsed" })).not.toBeNull()
    expect(ok({ kind: "lifecycle", status: "lapsed" })).toBeNull()
    expect(ok({ kind: "owner", who: USER })).not.toBeNull()
    expect(ok({ kind: "owner", who: NO_OWNER })).not.toBeNull()
    expect(ok({ kind: "owner", who: "dana" })).toBeNull()
  })

  it("limits the number of conditions", () => {
    const gave = { kind: "gave", period: { preset: "this_year" } }
    expect(parseCriteria({ conditions: Array(MAX_CONDITIONS).fill(gave) })).not.toBeNull()
    expect(parseCriteria({ conditions: Array(MAX_CONDITIONS + 1).fill(gave) })).toBeNull()
  })

  it("allows single kinds once only", () => {
    const singles: unknown[] = [
      { kind: "paid_by", method: "check" },
      { kind: "tagged", tagIds: [TAG_A] },
      { kind: "gift_count", op: "gte", amount: 2 },
      { kind: "first_gift", when: "before", date: "2020-01-01" },
      { kind: "lifecycle", status: "Lost" },
      { kind: "owner", who: USER },
      { kind: "monthly_missed" },
    ]
    for (const s of singles) {
      expect(parseCriteria({ conditions: [s] })).not.toBeNull()
      expect(parseCriteria({ conditions: [s, s] })).toBeNull()
    }
    const gave = { kind: "gave", period: { preset: "this_year" } }
    expect(parseCriteria({ conditions: [gave, gave] })).not.toBeNull()
  })

  it("exposes the schema", () => {
    expect(criteriaSchema.safeParse({ conditions: [] }).success).toBe(true)
  })
})

describe("fromEngineFilters: rows v1's builder emits", () => {
  it("last_donation_date gte and lte", () => {
    expect(fromEngineFilters([{ field: "last_donation_date", operator: "gte", value: "2025-03-01" }])).toEqual({
      conditions: [{ kind: "last_gift_date", when: "after", date: "2025-02-28" }],
    })
    expect(fromEngineFilters([{ field: "last_donation_date", operator: "lte", value: "2025-12-31" }])).toEqual({
      conditions: [{ kind: "last_gift_date", when: "before", date: "2026-01-01" }],
    })
    expect(fromEngineFilters([{ field: "last_donation_date", operator: "gte", value: "2028-03-01" }])).toEqual({
      conditions: [{ kind: "last_gift_date", when: "after", date: "2028-02-29" }],
    })
  })

  it("last_donation_date between, before, after", () => {
    expect(
      fromEngineFilters([{ field: "last_donation_date", operator: "between", value: "2025-01-01", value2: "2025-06-30" }])
    ).toEqual({
      conditions: [{ kind: "last_gift_date", when: "in", period: { from: "2025-01-01", to: "2025-06-30" } }],
    })
    expect(fromEngineFilters([{ field: "last_donation_date", operator: "before", value: "2025-01-01" }])).toEqual({
      conditions: [{ kind: "last_gift_date", when: "before", date: "2025-01-01" }],
    })
    expect(fromEngineFilters([{ field: "first_donation_date", operator: "after", value: "2025-01-01" }])).toEqual({
      conditions: [{ kind: "first_gift", when: "after", date: "2025-01-01" }],
    })
    expect(fromEngineFilters([{ field: "first_donation_date", operator: "gte", value: "2025-01-01" }])).toEqual({
      conditions: [{ kind: "first_gift", when: "after", date: "2024-12-31" }],
    })
  })

  it("numeric fields", () => {
    expect(fromEngineFilters([{ field: "total_lifetime_value", operator: "gte", value: 1000 }])).toEqual({
      conditions: [{ kind: "lifetime", op: "gte", amount: 1000 }],
    })
    expect(fromEngineFilters([{ field: "total_lifetime_value", operator: "lte", value: 99.5 }])).toEqual({
      conditions: [{ kind: "lifetime", op: "lte", amount: 99.5 }],
    })
    expect(fromEngineFilters([{ field: "gift_count", operator: "gte", value: 1 }])).toEqual({
      conditions: [{ kind: "gift_count", op: "gte", amount: 1 }],
    })
    expect(fromEngineFilters([{ field: "last_donation_amount", operator: "between", value: 10, value2: 50 }])).toEqual({
      conditions: [{ kind: "last_gift_amount", op: "between", amount: 10, amount2: 50 }],
    })
  })

  it("text fields", () => {
    expect(fromEngineFilters([{ field: "payment_method", operator: "eq", value: "check" }])).toEqual({
      conditions: [{ kind: "paid_by", method: "check" }],
    })
    expect(fromEngineFilters([{ field: "city", operator: "contains", value: "Orl" }])).toEqual({
      conditions: [{ kind: "city", match: "contains", text: "Orl" }],
    })
    expect(fromEngineFilters([{ field: "city", operator: "eq", value: "Orlando" }])).toEqual({
      conditions: [{ kind: "city", match: "is", text: "Orlando" }],
    })
    expect(fromEngineFilters([{ field: "zip", operator: "contains", value: "328" }])).toEqual({
      conditions: [{ kind: "zip", text: "328" }],
    })
    expect(fromEngineFilters([{ field: "zip", operator: "eq", value: "32801" }])).toEqual({
      conditions: [{ kind: "zip", text: "32801" }],
    })
    expect(fromEngineFilters([{ field: "state", operator: "is_exactly", value: "fl" }])).toEqual({
      conditions: [{ kind: "state", code: "FL" }],
    })
    expect(fromEngineFilters([{ field: "state", operator: "eq", value: "FL" }])).toEqual({
      conditions: [{ kind: "state", code: "FL" }],
    })
    expect(fromEngineFilters([{ field: "tags", operator: "in", value: [TAG_A] }])).toEqual({
      conditions: [{ kind: "tagged", tagIds: [TAG_A] }],
    })
    expect(fromEngineFilters([{ field: "lifecycle_status", operator: "eq", value: "Lost" }])).toEqual({
      conditions: [{ kind: "lifecycle", status: "Lost" }],
    })
  })

  it("numeric strings", () => {
    expect(fromEngineFilters([{ field: "total_lifetime_value", operator: "gte", value: "5000" }])).toEqual({
      conditions: [{ kind: "lifetime", op: "gte", amount: 5000 }],
    })
    expect(
      fromEngineFilters([{ field: "gift_count", operator: "between", value: "2", value2: "4" }])
    ).toEqual({ conditions: [{ kind: "gift_count", op: "between", amount: 2, amount2: 4 }] })
    expect(fromEngineFilters([{ field: "total_lifetime_value", operator: "gte", value: "lots" }])).toBeNull()
    expect(fromEngineFilters([{ field: "total_lifetime_value", operator: "gte", value: "" }])).toBeNull()
    expect(fromEngineFilters([{ field: "total_lifetime_value", operator: "between", value: 1 }])).toBeNull()
  })

  it("donation_activity", () => {
    expect(
      fromEngineFilters([
        { field: "donation_activity", operator: "gave_between", value: "2025-01-01", value2: "2025-12-31" },
        { field: "donation_activity", operator: "no_gift_between", value: "2026-01-01", value2: "2026-12-04" },
      ])
    ).toEqual({
      conditions: [
        { kind: "gave", period: { from: "2025-01-01", to: "2025-12-31" } },
        { kind: "no_gift", period: { from: "2026-01-01", to: "2026-12-04" } },
      ],
    })
  })

  it("ignores an id on a row", () => {
    expect(fromEngineFilters([{ id: "abc", field: "zip", operator: "contains", value: "1" }])).not.toBeNull()
  })

  it("is all or nothing", () => {
    expect(fromEngineFilters([{ field: "volunteer_hours", operator: "gte", value: 1 }])).toBeNull()
    expect(
      fromEngineFilters([
        { field: "zip", operator: "contains", value: "1" },
        { field: "volunteer_hours", operator: "gte", value: 1 },
      ])
    ).toBeNull()
    expect(fromEngineFilters([{ field: "zip", operator: "starts", value: "1" }])).toBeNull()
    expect(fromEngineFilters([{ field: "state", operator: "is_exactly", value: "Florida" }])).toBeNull()
    expect(fromEngineFilters([{ field: "lifecycle_status", operator: "eq", value: "Dormant" }])).toBeNull()
    expect(fromEngineFilters([{ field: "tags", operator: "in", value: [] }])).toBeNull()
    expect(fromEngineFilters([{ field: "tags", operator: "in", value: ["nope"] }])).toBeNull()
    expect(fromEngineFilters([{ field: "last_donation_date", operator: "between", value: "2025-01-01" }])).toBeNull()
    expect(fromEngineFilters([{ field: "last_donation_date", operator: "before", value: "soon" }])).toBeNull()
    expect(fromEngineFilters(["zip"])).toBeNull()
    expect(fromEngineFilters([null])).toBeNull()
  })

  it("empty or not an array", () => {
    expect(fromEngineFilters([])).toBeNull()
    expect(fromEngineFilters(null)).toBeNull()
    expect(fromEngineFilters(undefined)).toBeNull()
    expect(fromEngineFilters({ field: "zip" })).toBeNull()
    expect(fromEngineFilters("[]")).toBeNull()
  })

  it("is null when the result would break a rule (two single kinds)", () => {
    expect(
      fromEngineFilters([
        { field: "gift_count", operator: "gte", value: 1 },
        { field: "gift_count", operator: "lte", value: 5 },
      ])
    ).toBeNull()
  })
})

describe("fromEngineFilters: Scout's worked examples", () => {
  // TODAY 2026-12-04: Y 2026, Y1 2025, Y3 2023, Y5 2021, monthStart 2026-12-01, twelveMoAgo 2025-12-05.
  const gave = (value: string, value2: string) => ({ field: "donation_activity", operator: "gave_between", value, value2 })
  const examples: Array<[string, unknown[], Condition[]]> = [
    [
      "retention",
      [gave("2025-01-01", "2025-12-31"), gave("2026-01-01", "2026-12-04")],
      [
        { kind: "gave", period: { from: "2025-01-01", to: "2025-12-31" } },
        { kind: "gave", period: { from: "2026-01-01", to: "2026-12-04" } },
      ],
    ],
    [
      "recapture",
      [
        { field: "donation_activity", operator: "no_gift_between", value: "2025-01-01", value2: "2025-12-31" },
        gave("2021-01-01", "2023-12-31"),
        gave("2026-01-01", "2026-12-04"),
      ],
      [
        { kind: "no_gift", period: { from: "2025-01-01", to: "2025-12-31" } },
        { kind: "gave", period: { from: "2021-01-01", to: "2023-12-31" } },
        { kind: "gave", period: { from: "2026-01-01", to: "2026-12-04" } },
      ],
    ],
    [
      "reactivation",
      [{ field: "lifecycle_status", operator: "eq", value: "Lapsed" }, gave("2026-12-01", "2026-12-04")],
      [
        { kind: "lifecycle", status: "Lapsed" },
        { kind: "gave", period: { from: "2026-12-01", to: "2026-12-04" } },
      ],
    ],
    [
      "major donors in California",
      [
        { field: "state", operator: "is_exactly", value: "CA" },
        { field: "total_lifetime_value", operator: "gte", value: 5000 },
        gave("2026-01-01", "2026-12-04"),
      ],
      [
        { kind: "state", code: "CA" },
        { kind: "lifetime", op: "gte", amount: 5000 },
        { kind: "gave", period: { from: "2026-01-01", to: "2026-12-04" } },
      ],
    ],
    [
      "first-time donors this year",
      [{ field: "first_donation_date", operator: "between", value: "2026-01-01", value2: "2026-12-04" }],
      [{ kind: "first_gift", when: "in", period: { from: "2026-01-01", to: "2026-12-04" } }],
    ],
    [
      "3+ gifts in the last 12 months",
      [{ field: "gift_count", operator: "gte", value: 3 }, gave("2025-12-05", "2026-12-04")],
      [
        { kind: "gift_count", op: "gte", amount: 3 },
        { kind: "gave", period: { from: "2025-12-05", to: "2026-12-04" } },
      ],
    ],
    [
      "lost donors over $10k",
      [
        { field: "lifecycle_status", operator: "eq", value: "Lost" },
        { field: "total_lifetime_value", operator: "gt", value: 10000 },
      ],
      [
        { kind: "lifecycle", status: "Lost" },
        { kind: "lifetime", op: "gt", amount: 10000 },
      ],
    ],
    [
      "zip 90210",
      [{ field: "zip", operator: "contains", value: "90210" }],
      [{ kind: "zip", text: "90210" }],
    ],
  ]

  it.each(examples)("%s", (_name, filters, conditions) => {
    const criteria = fromEngineFilters(filters)
    expect(criteria).toEqual({ conditions })
    expect(parseCriteria(criteria)).not.toBeNull()
    // And it compiles back to the same rows.
    expect(compile(criteria as Criteria, clock()).filters).toEqual(filters)
  })
})

describe("round trip", () => {
  it("between, before and after survive compile(fromEngineFilters(x))", () => {
    const filters = [
      { field: "last_donation_date", operator: "between", value: "2025-01-01", value2: "2025-06-30" },
      { field: "first_donation_date", operator: "before", value: "2020-01-01" },
      { field: "last_donation_date", operator: "after", value: "2024-05-05" },
    ]
    const criteria = fromEngineFilters(filters)
    expect(criteria).not.toBeNull()
    expect(compile(criteria as Criteria, clock()).filters).toEqual(filters)
  })

  it("gte and lte come back as the strict equivalent", () => {
    const criteria = fromEngineFilters([
      { field: "last_donation_date", operator: "gte", value: "2025-03-01" },
      { field: "last_donation_date", operator: "lte", value: "2025-12-31" },
    ])
    expect(compile(criteria as Criteria, clock()).filters).toEqual([
      { field: "last_donation_date", operator: "after", value: "2025-02-28" },
      { field: "last_donation_date", operator: "before", value: "2026-01-01" },
    ])
  })

  it("v1's first-gift gte never reaches the engine as gte", () => {
    const criteria = fromEngineFilters([{ field: "first_donation_date", operator: "gte", value: "2025-03-01" }])
    const ops = compile(criteria as Criteria, clock()).filters.map((f) => f.operator)
    expect(ops).toEqual(["after"])
  })
})

describe("classifyStored", () => {
  const base: StoredReport = {
    id: "r1",
    title: "A report",
    type: "CSV",
    createdAt: "2026-03-11T00:00:00Z",
    createdBy: null,
    visibility: "private",
    folderId: null,
    source: null,
    filters: null,
    v2: null,
    selectedColumns: null,
    listColumns: null,
  }
  const rows = [{ field: "zip", operator: "contains", value: "328" }]
  const v2 = { conditions: [{ kind: "zip", text: "328" }] }
  const classify = (over: Partial<StoredReport>) => classifyStored({ ...base, ...over })

  it("a v2 row is live", () => {
    expect(classify({ source: "v2", v2 })).toEqual({ kind: "live", criteria: v2 })
  })

  it("v2 wins over filters", () => {
    const r = classify({ source: "generate", v2, filters: [{ field: "zip", operator: "contains", value: "999" }] })
    expect(r).toEqual({ kind: "live", criteria: v2 })
  })

  it("a v2 row with no conditions is a copy", () => {
    expect(classify({ source: "v2", v2: { conditions: [] } })).toEqual({ kind: "copy" })
  })

  it("an invalid v2 falls through to a copy", () => {
    expect(classify({ source: "v2", v2: { conditions: [{ kind: "nope" }] } })).toEqual({ kind: "copy" })
  })

  it("a generate row with filters is live", () => {
    expect(classify({ source: "generate", filters: rows })).toEqual({ kind: "live", criteria: v2 })
  })

  it("a generate row with [] is a copy", () => {
    expect(classify({ source: "generate", filters: [] })).toEqual({ kind: "copy" })
  })

  it("an ai_chat row with filters is live", () => {
    expect(classify({ source: "ai_chat", type: "AI", filters: rows })).toEqual({ kind: "live", criteria: v2 })
  })

  it("filters the engine reads but v2 cannot are a copy", () => {
    expect(classify({ source: "generate", filters: [{ field: "volunteer", operator: "eq", value: 1 }] })).toEqual({
      kind: "copy",
    })
  })

  it("FILTER and AI rows with nothing are copies", () => {
    expect(classify({ type: "FILTER" })).toEqual({ kind: "copy" })
    expect(classify({ type: "AI" })).toEqual({ kind: "copy" })
  })

  it("an upload is a copy even with filters-looking data", () => {
    expect(classify({ source: null, type: "CSV" })).toEqual({ kind: "copy" })
    expect(classify({ source: null, filters: rows })).toEqual({ kind: "copy" })
  })

  it("crm and route are lists, any case", () => {
    expect(classify({ type: "crm" })).toEqual({ kind: "list" })
    expect(classify({ type: "CRM" })).toEqual({ kind: "list" })
    expect(classify({ type: "route" })).toEqual({ kind: "list" })
    expect(classify({ type: "Route", source: "v2", v2 })).toEqual({ kind: "list" })
  })

  it("a null type is not a list", () => {
    expect(classify({ type: null })).toEqual({ kind: "copy" })
  })

  it("no conditions is live only when the report carries a list's columns (an everyone list)", () => {
    const everyone = { conditions: [] }
    expect(classify({ source: "v2", v2: everyone, listColumns: ["email"] })).toEqual({ kind: "live", criteria: everyone })
    expect(classify({ source: "v2", v2: everyone, listColumns: [] })).toEqual({ kind: "live", criteria: everyone })
    expect(classify({ source: "v2", v2: everyone, listColumns: null })).toEqual({ kind: "copy" })
    expect(classify({ source: "v2", v2: everyone, listColumns: "email" })).toEqual({ kind: "copy" })
  })

  it("a list's columns do not make an unreadable report live", () => {
    expect(classify({ source: "v2", v2: { conditions: [{ kind: "nope" }] }, listColumns: ["email"] })).toEqual({
      kind: "copy",
    })
    expect(classify({ source: null, v2: null, listColumns: ["email"] })).toEqual({ kind: "copy" })
    expect(classify({ type: "crm", v2: { conditions: [] }, listColumns: [] })).toEqual({ kind: "list" })
  })
})

describe("buildFilterCriteria", () => {
  it("has exactly the stored keys", () => {
    const criteria: Criteria = { conditions: [{ kind: "zip", text: "328" }] }
    const compiled = compile(criteria, clock())
    const out = buildFilterCriteria({
      criteria,
      compiled,
      rowCount: 12,
      summary: "12 people have a zip code containing 328.",
      visibility: "private",
      exportColumns: ["first_name", "last_name"],
    })
    expect(out).toEqual({
      type: "CSV",
      summary: "12 people have a zip code containing 328.",
      row_count: 12,
      reportSource: "v2",
      filters: compiled.filters,
      selectedColumns: ["first_name", "last_name"],
      visibility: "private",
      v2: criteria,
    })
    expect(Object.keys(out).sort()).toEqual(
      ["filters", "reportSource", "row_count", "selectedColumns", "summary", "type", "v2", "visibility"].sort()
    )
    expect("content" in out).toBe(false)
  })

  it("is read back as live", () => {
    const criteria: Criteria = { conditions: [{ kind: "lifecycle", status: "Lost" }] }
    const out = buildFilterCriteria({
      criteria,
      compiled: compile(criteria, clock()),
      rowCount: 0,
      summary: "",
      visibility: "shared",
      exportColumns: [],
    })
    expect(
      classifyStored({
        id: "x",
        title: "t",
        type: "CSV",
        createdAt: "",
        createdBy: null,
        visibility: "shared",
        folderId: null,
        source: out.reportSource as string,
        filters: out.filters,
        v2: out.v2,
        selectedColumns: out.selectedColumns,
        listColumns: out.listColumns,
      })
    ).toEqual({ kind: "live", criteria })
  })

  const base = () => {
    const criteria: Criteria = { conditions: [{ kind: "zip", text: "328" }] }
    return {
      criteria,
      compiled: compile(criteria, clock()),
      rowCount: 3,
      summary: "s",
      visibility: "private" as const,
      exportColumns: ["first_name"],
    }
  }

  it("carries a list's columns only when given them", () => {
    expect("listColumns" in buildFilterCriteria(base())).toBe(false)
    expect("listColumns" in buildFilterCriteria({ ...base(), listColumns: undefined })).toBe(false)
    expect(buildFilterCriteria({ ...base(), listColumns: ["email"] }).listColumns).toEqual(["email"])
    expect(buildFilterCriteria({ ...base(), listColumns: [] }).listColumns).toEqual([])
    // The export columns are a different key, untouched.
    expect(buildFilterCriteria({ ...base(), listColumns: ["email"] }).selectedColumns).toEqual(["first_name"])
  })

  it("an everyone list is written with no engine rows and read back as live", () => {
    const criteria: Criteria = { conditions: [] }
    const out = buildFilterCriteria({ ...base(), criteria, compiled: compile(criteria, clock()), listColumns: ["email"] })
    expect(out.filters).toEqual([])
    expect(
      classifyStored({
        id: "x",
        title: "t",
        type: "CSV",
        createdAt: "",
        createdBy: null,
        visibility: "private",
        folderId: null,
        source: out.reportSource as string,
        filters: out.filters,
        v2: out.v2,
        selectedColumns: out.selectedColumns,
        listColumns: out.listColumns,
      })
    ).toEqual({ kind: "live", criteria })
  })
})

describe("storedListColumns", () => {
  it("keeps the strings as stored, unknown ids included", () => {
    expect(storedListColumns(["email", "future_part"])).toEqual(["email", "future_part"])
    expect(storedListColumns([])).toEqual([])
    expect(storedListColumns(["a", 1, "b", null, { id: "c" }])).toEqual(["a", "b"])
  })

  it("is undefined for anything that is not a list", () => {
    expect(storedListColumns("x")).toBeUndefined()
    expect(storedListColumns(null)).toBeUndefined()
    expect(storedListColumns(undefined)).toBeUndefined()
    expect(storedListColumns({ 0: "email" })).toBeUndefined()
  })

  it("keeps at most 8", () => {
    const ten = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]
    expect(storedListColumns(ten)).toEqual(ten.slice(0, 8))
  })
})

describe("listColumnsToWrite", () => {
  // Reports rewrites `filter_criteria` whole on "Save changes" and on an export column
  // choice, and neither sends list columns: what was stored must be written back.
  const base = () => {
    const criteria: Criteria = { conditions: [{ kind: "zip", text: "328" }] }
    return {
      criteria,
      compiled: compile(criteria, clock()),
      rowCount: 3,
      summary: "s",
      visibility: "private" as const,
      exportColumns: ["first_name"],
    }
  }
  const rewrite = (stored: unknown, chosen?: string[]) =>
    buildFilterCriteria({ ...base(), listColumns: listColumnsToWrite(chosen, stored) })

  it("writes the stored columns back when a save chooses none", () => {
    const first = buildFilterCriteria({ ...base(), listColumns: ["email", "phone"] })
    const second = rewrite(first.listColumns)
    expect(second.listColumns).toEqual(["email", "phone"])
    // And again: a list stays a list however often Reports saves it.
    expect(rewrite(second.listColumns).listColumns).toEqual(["email", "phone"])
  })

  it("keeps an empty list and ids this version does not know", () => {
    expect(rewrite([]).listColumns).toEqual([])
    expect(rewrite(["email", "future_part"]).listColumns).toEqual(["email", "future_part"])
  })

  it("the columns just chosen win over the stored ones", () => {
    expect(rewrite(["email"], ["phone", "city"]).listColumns).toEqual(["phone", "city"])
    expect(rewrite(["email"], []).listColumns).toEqual([])
    expect(rewrite(null, ["phone"]).listColumns).toEqual(["phone"])
  })

  it("a report that is not a list never gains the key", () => {
    expect("listColumns" in rewrite(null)).toBe(false)
    expect("listColumns" in rewrite(undefined)).toBe(false)
    expect("listColumns" in rewrite("email")).toBe(false)
  })
})

describe("SUGGESTIONS", () => {
  it("has the three in the spec", () => {
    expect(SUGGESTIONS.map((s) => s.label)).toEqual([
      "Who gave last year-end but not yet this year?",
      "Who gave for the first time this month?",
      "Which monthly givers missed a gift?",
    ])
    expect(new Set(SUGGESTIONS.map((s) => s.id)).size).toBe(3)
    expect(SUGGESTIONS[0].criteria).toEqual({
      conditions: [
        { kind: "gave", period: { preset: "last_year_end" } },
        { kind: "no_gift", period: { preset: "this_year" } },
      ],
    })
    expect(SUGGESTIONS[1].criteria).toEqual({
      conditions: [{ kind: "first_gift", when: "in", period: { preset: "this_month" } }],
    })
    expect(SUGGESTIONS[2].criteria).toEqual({ conditions: [{ kind: "monthly_missed" }] })
  })

  it("all parse unchanged and compile", () => {
    for (const s of SUGGESTIONS) {
      expect(parseCriteria(s.criteria)).toEqual(s.criteria)
      expect(() => compile(s.criteria, clock())).not.toThrow()
    }
    expect(compile(SUGGESTIONS[2].criteria, clock()).monthlyMissed).toBe(true)
  })
})

describe("addableKinds", () => {
  const ALL: ConditionKind[] = [
    "gave",
    "no_gift",
    "lifetime",
    "last_gift_amount",
    "last_gift_date",
    "first_gift",
    "gift_count",
    "city",
    "state",
    "zip",
    "paid_by",
    "tagged",
    "lifecycle",
    "owner",
    "monthly_missed",
  ]

  it("lists every kind in the spec's order for a team and an empty report", () => {
    expect(addableKinds({ conditions: [] }, { teamSize: 3 })).toEqual(ALL)
  })

  it("leaves out owner for a team of one", () => {
    expect(addableKinds({ conditions: [] }, { teamSize: 1 })).toEqual(ALL.filter((k) => k !== "owner"))
    expect(addableKinds({ conditions: [] }, { teamSize: 2 })).toContain("owner")
  })

  it("leaves out single kinds already present, keeps repeatable ones", () => {
    const out = addableKinds(
      {
        conditions: [
          { kind: "gave", period: { preset: "this_year" } },
          { kind: "gift_count", op: "gte", amount: 2 },
          { kind: "monthly_missed" },
          { kind: "owner", who: USER },
        ],
      },
      { teamSize: 5 }
    )
    expect(out).toContain("gave")
    expect(out).not.toContain("gift_count")
    expect(out).not.toContain("monthly_missed")
    expect(out).not.toContain("owner")
  })

  it("offers nothing at the limit", () => {
    const full: Criteria = {
      conditions: Array.from({ length: MAX_CONDITIONS }, () => ({ kind: "gave", period: { preset: "this_year" } })),
    }
    expect(addableKinds(full, { teamSize: 3 })).toEqual([])
  })
})

describe("defaultCondition", () => {
  it("starting values for each kind that validate (except where documented)", () => {
    const needsInput: Array<Exclude<ConditionKind, "field">> = ["tagged", "city", "state", "zip"]
    for (const kind of ALL_KINDS) {
      const cond = defaultCondition(kind, { viewerId: USER })
      expect(cond.kind).toBe(kind)
      if (needsInput.includes(kind)) {
        expect(parseCriteria({ conditions: [cond] })).toBeNull()
      } else {
        expect(parseCriteria({ conditions: [cond] })).not.toBeNull()
        expect(() => compile({ conditions: [cond] }, clock())).not.toThrow()
      }
    }
  })

  it("has the documented values", () => {
    const d = (k: Exclude<ConditionKind, "field">) => defaultCondition(k, { viewerId: USER })
    expect(d("gave")).toEqual({ kind: "gave", period: { preset: "this_year" } })
    expect(d("lifetime")).toEqual({ kind: "lifetime", op: "gte", amount: 1000 })
    expect(d("gift_count")).toEqual({ kind: "gift_count", op: "gte", amount: 2 })
    expect(d("owner")).toEqual({ kind: "owner", who: USER })
    expect(d("tagged")).toEqual({ kind: "tagged", tagIds: [] })
  })

  it("becomes valid once the person fills the blanks in", () => {
    expect(parseCriteria({ conditions: [{ ...defaultCondition("tagged", { viewerId: USER }), tagIds: [TAG_A] }] })).not.toBeNull()
    expect(parseCriteria({ conditions: [{ ...defaultCondition("state", { viewerId: USER }), code: "FL" }] })).not.toBeNull()
  })
})

const ALL_KINDS: Array<Exclude<ConditionKind, "field">> = [
  "gave",
  "no_gift",
  "lifetime",
  "last_gift_amount",
  "last_gift_date",
  "first_gift",
  "gift_count",
  "city",
  "state",
  "zip",
  "paid_by",
  "tagged",
  "lifecycle",
  "owner",
  "monthly_missed",
]

describe("sameCriteria", () => {
  const a: Criteria = {
    conditions: [
      { kind: "lifetime", op: "gte", amount: 500 },
      { kind: "tagged", tagIds: [TAG_A, TAG_B] },
    ],
  }

  it("is true for equal criteria", () => {
    expect(sameCriteria(a, structuredClone(a))).toBe(true)
  })

  it("ignores things normalisation removes", () => {
    const b: Criteria = {
      conditions: [
        { kind: "lifetime", op: "gte", amount: 500, amount2: 9 },
        { kind: "tagged", tagIds: [TAG_B, TAG_A, TAG_B] },
      ],
    }
    expect(sameCriteria(a, b)).toBe(true)
  })

  it("ignores text case and spacing where parsing normalises it", () => {
    expect(
      sameCriteria(
        { conditions: [{ kind: "state", code: "fl" }] },
        { conditions: [{ kind: "state", code: "FL" }] }
      )
    ).toBe(true)
    expect(
      sameCriteria(
        { conditions: [{ kind: "city", match: "is", text: " Orlando " }] },
        { conditions: [{ kind: "city", match: "is", text: "Orlando" }] }
      )
    ).toBe(true)
  })

  it("is false for a change, a reorder, an addition or a different period", () => {
    expect(sameCriteria(a, { conditions: [a.conditions[0]] })).toBe(false)
    expect(sameCriteria(a, { conditions: [a.conditions[1], a.conditions[0]] })).toBe(false)
    expect(
      sameCriteria(a, { conditions: [{ kind: "lifetime", op: "gt", amount: 500 }, a.conditions[1]] })
    ).toBe(false)
    expect(
      sameCriteria(
        { conditions: [{ kind: "gave", period: { preset: "this_year" } }] },
        { conditions: [{ kind: "gave", period: { from: "2026-01-01", to: "2026-12-04" } }] }
      )
    ).toBe(false)
  })

  it("is false when either side does not parse", () => {
    const bad: Criteria = { conditions: [{ kind: "tagged", tagIds: [] }] }
    expect(sameCriteria(bad, bad)).toBe(false)
  })
})

// ── Field conditions ─────────────────────────────────────────────────────

const FIELD_A = "44444444-4444-4444-8444-444444444444"
const FIELD_B = "55555555-5555-4555-8555-555555555555"
const FIELD_C = "66666666-6666-4666-8666-666666666666"

const field = (test: FieldTest, fieldId = FIELD_A): FieldCondition => ({ kind: "field", fieldId, test })
const one = (c: unknown) => parseCriteria({ conditions: [c] })

describe("parseCriteria: field conditions", () => {
  it.each<[string, FieldTest]>([
    ["text contains", { type: "text", op: "contains", text: "prayer" }],
    ["text is", { type: "text", op: "is", text: "Grace" }],
    ["number eq", { type: "number", op: "eq", value: 500 }],
    ["number gte", { type: "number", op: "gte", value: -3.5 }],
    ["number lte", { type: "number", op: "lte", value: 0 }],
    ["number between", { type: "number", op: "between", value: 100, value2: 500 }],
    ["number between equal ends", { type: "number", op: "between", value: 100, value2: 100 }],
    ["date on", { type: "date", op: "on", date: "2024-03-01" }],
    ["date on_or_after", { type: "date", op: "on_or_after", date: "2024-03-01" }],
    ["date on_or_before", { type: "date", op: "on_or_before", date: "2024-03-01" }],
    ["date between", { type: "date", op: "between", date: "2024-03-01", date2: "2024-03-31" }],
    ["choice one_of", { type: "choice", op: "one_of", choices: ["Grace", "Hope"] }],
    ["choice not_one_of", { type: "choice", op: "not_one_of", choices: ["Grace"] }],
    ["any filled", { type: "any", op: "filled" }],
    ["any empty", { type: "any", op: "empty" }],
  ])("accepts %s", (_n, test) => {
    expect(one(field(test))).toEqual({ conditions: [field(test)] })
  })

  it("refuses a field id that is not a UUID", () => {
    expect(one(field({ type: "any", op: "filled" }, "church"))).toBeNull()
  })

  it("refuses two conditions on the same field, allows two fields", () => {
    const a = field({ type: "any", op: "filled" })
    const b = field({ type: "choice", op: "one_of", choices: ["Grace"] })
    expect(parseCriteria({ conditions: [a, b] })).toBeNull()
    expect(parseCriteria({ conditions: [a, { ...b, fieldId: FIELD_B }] })).not.toBeNull()
  })

  it("refuses text that is empty or over 100 characters, and trims it", () => {
    expect(one(field({ type: "text", op: "is", text: "x".repeat(101) }))).toBeNull()
    expect(one(field({ type: "text", op: "is", text: "   " }))).toBeNull()
    expect(one(field({ type: "text", op: "is", text: "x".repeat(100) }))).not.toBeNull()
    expect(one(field({ type: "text", op: "is", text: " Grace " }))).toEqual({
      conditions: [field({ type: "text", op: "is", text: "Grace" })],
    })
  })

  it("refuses a number between whose second end is smaller or missing", () => {
    expect(one(field({ type: "number", op: "between", value: 500, value2: 100 }))).toBeNull()
    expect(one(field({ type: "number", op: "between", value: 500 }))).toBeNull()
  })

  it("refuses a number that is not finite (an unfinished row)", () => {
    expect(one(field({ type: "number", op: "eq", value: Number.NaN }))).toBeNull()
    expect(one(field({ type: "number", op: "gte", value: Number.POSITIVE_INFINITY }))).toBeNull()
    expect(one(field({ type: "number", op: "between", value: 1, value2: Number.NaN }))).toBeNull()
  })

  it("refuses a date that is not a real day, or not written YYYY-MM-DD", () => {
    expect(one(field({ type: "date", op: "on", date: "2024-02-30" }))).toBeNull()
    expect(one(field({ type: "date", op: "on", date: "3/1/2024" }))).toBeNull()
    expect(one(field({ type: "date", op: "on", date: "" }))).toBeNull()
    expect(one(field({ type: "date", op: "between", date: "2024-03-01" }))).toBeNull()
    expect(one(field({ type: "date", op: "between", date: "2024-03-31", date2: "2024-03-01" }))).toBeNull()
  })

  it("refuses 31 choices, a choice over 60 characters, and no choices", () => {
    const many = Array.from({ length: 31 }, (_, i) => `C${i}`)
    expect(one(field({ type: "choice", op: "one_of", choices: many }))).toBeNull()
    expect(one(field({ type: "choice", op: "one_of", choices: many.slice(0, 30) }))).not.toBeNull()
    expect(one(field({ type: "choice", op: "one_of", choices: ["x".repeat(61)] }))).toBeNull()
    expect(one(field({ type: "choice", op: "one_of", choices: [] }))).toBeNull()
    expect(one(field({ type: "choice", op: "one_of", choices: ["  "] }))).toBeNull()
  })

  it("refuses an any test with another op, and an unknown test type", () => {
    expect(one({ kind: "field", fieldId: FIELD_A, test: { type: "any", op: "is" } })).toBeNull()
    expect(one({ kind: "field", fieldId: FIELD_A, test: { type: "checkbox", op: "filled" } })).toBeNull()
    expect(one({ kind: "field", fieldId: FIELD_A, test: { type: "text", op: "between", text: "a" } })).toBeNull()
  })

  it("drops a stray second value when the op is not between", () => {
    expect(one(field({ type: "number", op: "gte", value: 5, value2: 9 }))).toEqual({
      conditions: [field({ type: "number", op: "gte", value: 5 })],
    })
    expect(one(field({ type: "date", op: "on", date: "2024-03-01", date2: "2024-04-01" }))).toEqual({
      conditions: [field({ type: "date", op: "on", date: "2024-03-01" })],
    })
  })

  it("removes duplicate choices (after trimming, ignoring capitals), keeping the first", () => {
    expect(one(field({ type: "choice", op: "one_of", choices: ["Grace", " Hope", "grace", "Hope "] }))).toEqual({
      conditions: [field({ type: "choice", op: "one_of", choices: ["Grace", "Hope"] })],
    })
  })

  it("counts field conditions toward the limit of twelve", () => {
    const ids = Array.from({ length: 13 }, (_, i) => `${String(i).padStart(8, "0")}-4444-4444-8444-444444444444`)
    const conds = ids.map((id) => field({ type: "any", op: "filled" }, id))
    expect(parseCriteria({ conditions: conds.slice(0, 12) })).not.toBeNull()
    expect(parseCriteria({ conditions: conds })).toBeNull()
  })
})

describe("compile: field conditions", () => {
  it("adds no engine filter, collects the condition and narrows late", () => {
    const f = field({ type: "choice", op: "one_of", choices: ["Grace"] })
    const out = compile({ conditions: [{ kind: "state", code: "FL" }, f] }, clock())
    expect(out.filters).toEqual([{ field: "state", operator: "is_exactly", value: "FL" }])
    expect(out.fields).toEqual([f])
    expect(out.narrowsLate).toBe(true)
  })

  it("a report of only a field condition compiles to no filters", () => {
    const out = compile({ conditions: [field({ type: "any", op: "empty" })] }, clock())
    expect(out.filters).toEqual([])
    expect(out.fields).toHaveLength(1)
  })
})

describe("classifyStored: field conditions", () => {
  it("a report whose only condition is a field is live", () => {
    const v2 = { conditions: [field({ type: "any", op: "filled" })] }
    expect(
      classifyStored({
        id: "r1",
        title: "A report",
        type: "CSV",
        createdAt: "2026-03-11T00:00:00Z",
        createdBy: null,
        visibility: "private",
        folderId: null,
        source: "v2",
        filters: [],
        v2,
        selectedColumns: null,
        listColumns: null,
      })
    ).toEqual({ kind: "live", criteria: v2 })
  })
})

describe("sameCriteria: field conditions", () => {
  it("ignores the order of choices", () => {
    expect(
      sameCriteria(
        { conditions: [field({ type: "choice", op: "one_of", choices: ["Hope", "Grace"] })] },
        { conditions: [field({ type: "choice", op: "one_of", choices: ["Grace", "Hope"] })] }
      )
    ).toBe(true)
  })

  it("tells one_of from not_one_of and one field from another", () => {
    const a = field({ type: "choice", op: "one_of", choices: ["Grace"] })
    expect(sameCriteria({ conditions: [a] }, { conditions: [{ ...a, test: { ...a.test, op: "not_one_of" } as FieldTest }] })).toBe(false)
    expect(sameCriteria({ conditions: [a] }, { conditions: [{ ...a, fieldId: FIELD_B }] })).toBe(false)
  })
})

describe("addableFields and defaultFieldCondition", () => {
  const defs: FieldDef[] = [
    { id: FIELD_A, key: "church", label: "Church", kind: "choice", choices: ["Grace", "Hope"] },
    { id: FIELD_B, key: "joined", label: "Joined", kind: "date", choices: [] },
    { id: FIELD_C, key: "pledge", label: "Pledge amount", kind: "number", choices: [] },
  ]

  it("offers every field not yet used, in their own order", () => {
    expect(addableFields({ conditions: [] }, defs)).toEqual(defs)
    expect(addableFields({ conditions: [field({ type: "any", op: "filled" }, FIELD_B)] }, defs)).toEqual([defs[0], defs[2]])
  })

  it("offers nothing at twelve conditions", () => {
    const full: Criteria = {
      conditions: Array.from({ length: MAX_CONDITIONS }, () => ({ kind: "gave", period: { preset: "this_year" } })),
    }
    expect(addableFields(full, defs)).toEqual([])
  })

  it("starts a field's row on its kind's first rule, unfinished", () => {
    expect(defaultFieldCondition(defs[0])).toEqual({
      kind: "field",
      fieldId: FIELD_A,
      test: { type: "choice", op: "one_of", choices: [] },
    })
    for (const def of defs) expect(parseCriteria({ conditions: [defaultFieldCondition(def)] })).toBeNull()
  })
})
