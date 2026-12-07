import { describe, expect, it } from "vitest"

import { tasksSummary } from "./scout"
import type { TaskCounts } from "./types"

const TODAY = "2026-12-06" // a Sunday

const counts = (over: Partial<TaskCounts> = {}): TaskCounts => ({
  overdue: 0,
  today: 0,
  upcoming: 0,
  nextDueDay: null,
  ...over,
})

describe("tasksSummary", () => {
  it("overdue and today together", () => {
    expect(tasksSummary(counts({ overdue: 3, today: 2 }), TODAY)).toBe("Three are overdue. Two are due today.")
    expect(tasksSummary(counts({ overdue: 1, today: 1 }), TODAY)).toBe("One is overdue. One is due today.")
    expect(tasksSummary(counts({ overdue: 1, today: 2 }), TODAY)).toBe("One is overdue. Two are due today.")
    expect(tasksSummary(counts({ overdue: 2, today: 1 }), TODAY)).toBe("Two are overdue. One is due today.")
  })
  it("overdue only", () => {
    expect(tasksSummary(counts({ overdue: 3 }), TODAY)).toBe("Three are overdue.")
    expect(tasksSummary(counts({ overdue: 1 }), TODAY)).toBe("One is overdue.")
  })
  it("today only", () => {
    expect(tasksSummary(counts({ today: 2 }), TODAY)).toBe("Two are due today.")
    expect(tasksSummary(counts({ today: 1 }), TODAY)).toBe("One is due today.")
  })
  it("ignores upcoming when something is due", () => {
    expect(tasksSummary(counts({ today: 1, upcoming: 4, nextDueDay: "2026-12-07" }), TODAY)).toBe("One is due today.")
  })
  it("words numbers up to twelve and digits from thirteen", () => {
    expect(tasksSummary(counts({ overdue: 12 }), TODAY)).toBe("Twelve are overdue.")
    expect(tasksSummary(counts({ overdue: 13 }), TODAY)).toBe("13 are overdue.")
    expect(tasksSummary(counts({ overdue: 14, today: 20 }), TODAY)).toBe("14 are overdue. 20 are due today.")
    expect(tasksSummary(counts({ today: 11 }), TODAY)).toBe("Eleven are due today.")
  })
  it("names the next day when nothing is due", () => {
    expect(tasksSummary(counts({ upcoming: 2, nextDueDay: "2026-12-07" }), TODAY)).toBe(
      "Nothing is due today. Next up is tomorrow."
    )
    expect(tasksSummary(counts({ upcoming: 1, nextDueDay: "2026-12-08" }), TODAY)).toBe(
      "Nothing is due today. Next up is Tuesday."
    )
    expect(tasksSummary(counts({ upcoming: 1, nextDueDay: "2026-12-12" }), TODAY)).toBe(
      "Nothing is due today. Next up is Saturday."
    )
    expect(tasksSummary(counts({ upcoming: 1, nextDueDay: "2026-12-13" }), TODAY)).toBe(
      "Nothing is due today. Next up is December 13."
    )
    expect(tasksSummary(counts({ upcoming: 1, nextDueDay: "2026-12-18" }), TODAY)).toBe(
      "Nothing is due today. Next up is December 18."
    )
  })
  it("says nothing is waiting", () => {
    expect(tasksSummary(counts(), TODAY)).toBe("Nothing is waiting.")
    expect(tasksSummary(counts({ upcoming: 2, nextDueDay: null }), TODAY)).toBe("Nothing is waiting.")
  })
})
