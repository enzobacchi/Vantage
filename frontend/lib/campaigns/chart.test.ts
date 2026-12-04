import { describe, expect, it } from "vitest"

import { buildChart, TICK_BASELINE, textWidth, type ChartModel } from "./chart"
import { computePace } from "./pace"
import type { DayTotal } from "./types"

function day(d: string, amount: number, gifts = 1): DayTotal {
  return { day: d, amount, gifts }
}

type Over = { goal?: number; startsOn?: string; endsOn?: string; today?: string; name?: string }

function chart(days: DayTotal[], width: "wide" | "narrow", over: Over = {}): ChartModel {
  const goal = over.goal ?? 100000
  const startsOn = over.startsOn ?? "2026-11-01"
  const endsOn = over.endsOn ?? "2026-12-31"
  const today = over.today ?? "2026-11-30"
  const pace = computePace({ goal, startsOn, endsOn, days, today })
  return buildChart({ name: over.name ?? "Year-end 2026", goal, startsOn, endsOn, days, today, pace, width })
}

function assertSound(m: ChartModel) {
  const everything = [m.raisedPath, m.steadyPath, m.forecastPath ?? "", m.summary, ...m.labels.map((l) => l.text), ...m.ticks.map((t) => t.text)]
  for (const s of everything) {
    expect(s).not.toMatch(/NaN|Infinity|undefined/)
  }
  for (const n of [m.width, m.height, m.goalY, m.baseY, ...(m.todayX === null ? [] : [m.todayX])]) expect(Number.isFinite(n)).toBe(true)
  expect(m.viewBox).toBe(`0 0 ${m.width} ${m.height}`)
  for (const l of m.labels) {
    const w = textWidth(l.text, l.bold)
    const left = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - w : l.x - w / 2
    const size = l.bold ? 13 : 11
    expect(left, l.text).toBeGreaterThanOrEqual(0)
    expect(left + w, l.text).toBeLessThanOrEqual(m.width)
    expect(l.y - size, l.text).toBeGreaterThanOrEqual(0)
    expect(l.y + 3, l.text).toBeLessThanOrEqual(m.height)
  }
  for (const t of m.ticks) {
    const w = textWidth(t.text, t.bold)
    const left = t.anchor === "start" ? t.x : t.anchor === "end" ? t.x - w : t.x - w / 2
    expect(left, t.text).toBeGreaterThanOrEqual(0)
    expect(left + w, t.text).toBeLessThanOrEqual(m.width)
    expect(m.baseY + TICK_BASELINE + 3).toBeLessThanOrEqual(m.height)
  }
  for (const d of m.dots) {
    expect(d.x).toBeGreaterThanOrEqual(0)
    expect(d.x).toBeLessThanOrEqual(m.width)
    expect(d.y).toBeGreaterThanOrEqual(0)
    expect(d.y).toBeLessThanOrEqual(m.height)
  }
  // No two label boxes overlap.
  const boxes = m.labels.map((l) => {
    const w = textWidth(l.text, l.bold)
    const left = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - w : l.x - w / 2
    return { text: l.text, left, right: left + w, top: l.y - (l.bold ? 13 : 11), bottom: l.y + 3 }
  })
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]
      const b = boxes[j]
      const clash = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
      expect(clash, `${a.text} / ${b.text}`).toBe(false)
    }
  }
}

const ahead = [day("2026-11-10", 30000, 10), day("2026-11-20", 38400, 12)]
const behind = [day("2026-11-10", 20000, 10), day("2026-11-20", 20000, 12)]
const closeAhead = [day("2026-11-10", 26000, 10), day("2026-11-20", 27000, 12)]
const closeBehind = [day("2026-11-10", 23000, 10), day("2026-11-20", 24000, 12)]

describe("size and axes", () => {
  it("draws 688 by 240 wide and 340 by 220 narrow", () => {
    const wide = chart(ahead, "wide")
    expect([wide.width, wide.height]).toEqual([688, 240])
    expect(wide.viewBox).toBe("0 0 688 240")
    const narrow = chart(ahead, "narrow")
    expect([narrow.width, narrow.height]).toEqual([340, 220])
  })
  it("puts the goal line near the top and above the baseline", () => {
    const m = chart(ahead, "wide")
    expect(m.goalY).toBeLessThan(m.baseY)
    expect(m.goalY).toBeLessThan(60)
  })
  it("scales to a total above the goal", () => {
    const m = chart([day("2026-11-10", 150000, 10)], "wide")
    expect(m.goalY).toBeGreaterThan(40)
    assertSound(m)
  })
})

describe("ahead (the spec's example)", () => {
  for (const width of ["wide", "narrow"] as const) {
    it(`${width}: lines, dots, labels and summary`, () => {
      const m = chart(ahead, width)
      assertSound(m)
      expect(m.raisedPath.startsWith("M")).toBe(true)
      expect(m.raisedPath.match(/L/g)).toHaveLength(3) // two gift days and today
      expect(m.steadyPath).toMatch(/^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/)
      expect(m.forecastPath).not.toBeNull()
      expect(m.dots.map((d) => d.kind).sort()).toEqual(["forecast", "steady", "today"])
      expect(m.todayX).not.toBeNull()
      const texts = m.labels.map((l) => l.text)
      expect(texts).toContain("$68,400")
      expect(texts).toContain("$49,180 at a steady pace")
      expect(texts).toContain("Goal around Dec 14")
      expect(texts).toContain("$100,000 goal")
      expect(m.summary).toBe(
        "Year-end 2026 since November 1. Raised $68,400 by November 30, against $49,180 at a steady pace toward the $100,000 goal. At this rate the goal is reached around December 14."
      )
    })
  }
  it("the raised label sits above its dot when ahead and the steady label below, when they collide", () => {
    const m = chart(closeAhead, "wide")
    assertSound(m)
    const today = m.dots.find((d) => d.kind === "today")!
    const steady = m.dots.find((d) => d.kind === "steady")!
    const raised = m.labels.find((l) => l.text === "$53,000")!
    const label = m.labels.find((l) => l.text.endsWith("steady pace"))!
    expect(today.y).toBeLessThan(steady.y)
    expect(raised.y).toBeLessThan(today.y)
    expect(label.y).toBeGreaterThan(steady.y)
  })
  it("ticks: start, today, end and room for the middle", () => {
    const wide = chart(ahead, "wide")
    expect(wide.ticks.map((t) => t.text)).toContain("Nov 1")
    expect(wide.ticks.find((t) => t.bold)?.text).toBe("Today, Nov 30")
    expect(wide.ticks.map((t) => t.text)).toContain("Dec 31")
    const narrow = chart(ahead, "narrow")
    expect(narrow.ticks.map((t) => t.text)).toEqual(["Nov 1", "Today, Nov 30", "Dec 31"])
  })
})

describe("behind", () => {
  for (const width of ["wide", "narrow"] as const) {
    it(`${width}: forecast by amount, raised label below when colliding`, () => {
      const m = chart(behind, width)
      assertSound(m)
      expect(m.labels.map((l) => l.text)).toContain("About $81,300 by Dec 31")
      expect(m.summary).toBe(
        "Year-end 2026 since November 1. Raised $40,000 by November 30, against $49,180 at a steady pace toward the $100,000 goal. At this rate you would reach about $81,300 by December 31."
      )
    })
  }
  it("puts the raised label below its dot and the steady label above when they collide", () => {
    const m = chart(closeBehind, "wide")
    assertSound(m)
    const today = m.dots.find((d) => d.kind === "today")!
    const steady = m.dots.find((d) => d.kind === "steady")!
    const raised = m.labels.find((l) => l.text === "$47,000")!
    const label = m.labels.find((l) => l.text.endsWith("steady pace"))!
    expect(today.y).toBeGreaterThan(steady.y)
    expect(raised.y).toBeGreaterThan(today.y)
    expect(label.y).toBeLessThan(steady.y)
  })
  it("no forecast when it is not allowed", () => {
    const m = chart([day("2026-11-03", 100, 3)], "wide", { today: "2026-11-05" })
    assertSound(m)
    expect(m.forecastPath).toBeNull()
    expect(m.dots.map((d) => d.kind)).not.toContain("forecast")
    expect(m.summary).not.toMatch(/At this rate/)
  })
})

describe("met", () => {
  it("has no forecast and says what was raised", () => {
    for (const width of ["wide", "narrow"] as const) {
      const m = chart([day("2026-11-14", 104000, 20)], width)
      assertSound(m)
      expect(m.forecastPath).toBeNull()
      expect(m.summary).toBe(
        "Year-end 2026 since November 1. Raised $104,000 by November 30, against $49,180 at a steady pace toward the $100,000 goal."
      )
    }
  })
})

describe("finished", () => {
  const over = { startsOn: "2026-10-01", endsOn: "2026-11-15", today: "2026-11-30" }
  for (const width of ["wide", "narrow"] as const) {
    it(`${width}: whole line, no today marker, no forecast`, () => {
      const m = chart([day("2026-10-20", 60000, 20), day("2026-11-12", 44000, 20)], width, over)
      assertSound(m)
      expect(m.todayX).toBeNull()
      expect(m.dots).toEqual([])
      expect(m.forecastPath).toBeNull()
      expect(m.ticks.some((t) => t.bold)).toBe(false)
      expect(m.labels.map((l) => l.text)).toContain("$104,000")
      expect(m.summary).toBe("Year-end 2026, October 1 to November 15. Raised $104,000 against a $100,000 goal.")
      // the line ends at the right edge: the last point is the end of the window
      expect(m.raisedPath).toContain(`L${m.width - 12} `)
    })
  }
  it("adds the year to dates outside this year", () => {
    const m = chart([day("2026-12-20", 92000, 20)], "wide", { today: "2027-02-01" })
    assertSound(m)
    expect(m.summary).toBe("Year-end 2026, November 1, 2026 to December 31, 2026. Raised $92,000 against a $100,000 goal.")
  })
})

describe("long and short windows", () => {
  it("a 400-day window", () => {
    const over = { startsOn: "2026-01-01", endsOn: "2027-02-04", today: "2026-09-01" }
    const days = [day("2026-02-10", 8000, 5), day("2026-05-10", 12000, 8), day("2026-08-30", 9000, 6)]
    for (const width of ["wide", "narrow"] as const) {
      const m = chart(days, width, over)
      assertSound(m)
    }
    const wide = chart(days, "wide", over)
    expect(wide.ticks.length).toBeGreaterThanOrEqual(3)
  })
  it("middle dates keep 12% of the width from every other date", () => {
    const m = chart(ahead, "wide", { today: "2026-11-30" })
    for (let i = 0; i < m.ticks.length; i++) {
      for (let j = i + 1; j < m.ticks.length; j++) {
        const pair = [m.ticks[i], m.ticks[j]]
        if (pair.some((t) => t.anchor === "middle")) {
          expect(Math.abs(pair[0].x - pair[1].x)).toBeGreaterThanOrEqual(0.12 * m.width)
        }
      }
    }
  })
  it("narrow never has middle dates", () => {
    const over = { startsOn: "2026-01-01", endsOn: "2027-02-04", today: "2026-09-01" }
    expect(chart([day("2026-02-10", 8000, 5)], "narrow", over).ticks.every((t) => t.anchor !== "middle" || t.bold)).toBe(true)
  })
})

describe("edges", () => {
  it("day 1, nothing raised", () => {
    for (const width of ["wide", "narrow"] as const) {
      const m = chart([], width, { today: "2026-11-01" })
      assertSound(m)
      expect(m.summary).toContain("Raised $0 by November 1")
    }
  })
  it("the last day", () => {
    for (const width of ["wide", "narrow"] as const) {
      const m = chart([day("2026-12-20", 80000, 10)], width, { today: "2026-12-31" })
      assertSound(m)
    }
  })
  it("drops the today date when it would overlap an end date", () => {
    const early = chart([day("2026-11-02", 500, 2)], "narrow", { today: "2026-11-03" })
    assertSound(early)
    expect(early.ticks.find((t) => t.bold)?.text).toBe("")
    const late = chart([day("2026-12-20", 80000, 10)], "narrow", { today: "2026-12-30" })
    expect(late.ticks.find((t) => t.bold)?.text).toBe("")
  })
  it("a negative running total is drawn at zero", () => {
    const m = chart([day("2026-11-05", -300, 1)], "wide")
    assertSound(m)
  })
  it("a window of 14 days and a 29 February start", () => {
    assertSound(chart([day("2026-11-03", 100, 3)], "wide", { startsOn: "2026-11-01", endsOn: "2026-11-14", today: "2026-11-09", goal: 1000 }))
    assertSound(
      chart([day("2028-03-02", 100, 3)], "narrow", { startsOn: "2028-02-29", endsOn: "2028-03-31", today: "2028-03-10", goal: 1000 })
    )
  })
  it("before the start nothing is drawn beyond the axis and the summary says so", () => {
    const m = chart([], "wide", { today: "2026-10-20" })
    assertSound(m)
    expect(m.todayX).toBeNull()
    expect(m.dots).toEqual([])
    expect(m.summary).toBe("Year-end 2026 starts on November 1, with a $100,000 goal.")
  })
  it("a tiny rate gives an amount, never a bad date", () => {
    const m = chart([day("2026-11-02", 0.01, 3)], "wide", { today: "2026-11-10", goal: 1e11 })
    assertSound(m)
  })
})

describe("labels keep off the lines", () => {
  /** Points one pixel apart along a two-point path ("Mx y Lx y"). */
  function along(path: string): { x: number; y: number }[] {
    const [x1, y1, x2, y2] = path.replace(/[ML]/g, " ").trim().split(/\s+/).map(Number)
    const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1))
    return Array.from({ length: steps + 1 }, (_, i) => ({ x: x1 + ((x2 - x1) * i) / steps, y: y1 + ((y2 - y1) * i) / steps }))
  }
  function struck(m: ChartModel, path: string): string[] {
    const points = along(path)
    return m.labels
      .filter((l) => {
        const w = textWidth(l.text, l.bold)
        const left = l.anchor === "start" ? l.x : l.anchor === "end" ? l.x - w : l.x - w / 2
        const top = l.y - (l.bold ? 13 : 11)
        return points.some((p) => p.x > left && p.x < left + w && p.y > top && p.y < l.y + 3)
      })
      .map((l) => l.text)
  }
  for (const [name, days] of [["ahead", ahead], ["close ahead", closeAhead], ["close behind", closeBehind]] as const) {
    for (const width of ["wide", "narrow"] as const) {
      it(`${name}, ${width}: no label is crossed by the steady or the forecast line`, () => {
        const m = chart(days, width)
        expect(struck(m, m.steadyPath)).toEqual([])
        expect(struck(m, m.forecastPath!)).toEqual([])
      })
    }
  }
  it("ahead: the raised label is up and to the left of its dot, the steady label down and to the right", () => {
    const m = chart(ahead, "wide")
    const today = m.dots.find((d) => d.kind === "today")!
    const steady = m.dots.find((d) => d.kind === "steady")!
    const raised = m.labels.find((l) => l.text === "$68,400")!
    const label = m.labels.find((l) => l.text.endsWith("steady pace"))!
    expect([raised.anchor, raised.x < today.x, raised.y < today.y]).toEqual(["end", true, true])
    expect([label.anchor, label.x > steady.x, label.y > steady.y]).toEqual(["start", true, true])
  })
})

describe("a little ahead, on the narrow drawing", () => {
  // Seen on the sample organisation: no room right of today for the steady label.
  const days = [day("2026-11-05", 12000, 40), day("2026-11-20", 9000, 40), day("2026-12-03", 7955, 30)]
  const over = { goal: 50000, today: "2026-12-04", name: "Year-End Appeal" }
  for (const width of ["wide", "narrow"] as const) {
    it(`${width}: the raised figure is above its dot and the steady figure below its own`, () => {
      const m = chart(days, width, over)
      assertSound(m)
      const today = m.dots.find((d) => d.kind === "today")!
      const steady = m.dots.find((d) => d.kind === "steady")!
      const raised = m.labels.find((l) => l.text === "$28,955")!
      const label = m.labels.find((l) => l.text.endsWith("steady pace"))!
      expect(today.y).toBeLessThan(steady.y)
      expect(raised.y).toBeLessThan(today.y)
      expect(label.y).toBeGreaterThan(steady.y)
    })
  }
})
