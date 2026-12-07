import { describe, expect, it } from "vitest"

import {
  MORE_CAP,
  buildNeedsYou,
  detectSlipping,
  followUpLine,
  headline,
  qualifiesForThanks,
  readyLine,
  slippingLine,
  thanksLine,
} from "./needs-you"
import type {
  GiftRecord,
  ReadyCandidate,
  SlippingCandidate,
  TaskCandidate,
  ThanksCandidate,
} from "./types"

const TODAY = "2026-12-02" // a Wednesday

const ready = (id: string, over: Partial<ReadyCandidate> = {}): ReadyCandidate => ({
  donorId: id,
  name: `Ready ${id}`,
  fill: 10,
  capacity: 10,
  lastGiftAmount: null,
  lastGiftDate: null,
  ...over,
})
const task = (id: string, donorId: string, over: Partial<TaskCandidate> = {}): TaskCandidate => ({
  taskId: id,
  donorId,
  name: `Task ${donorId}`,
  dueDate: TODAY,
  text: null,
  ...over,
})
const thanks = (id: string, over: Partial<ThanksCandidate> = {}): ThanksCandidate => ({
  donorId: id,
  name: `Thanks ${id}`,
  donationIds: [`don-${id}`],
  amount: 1000,
  giftDate: TODAY,
  isFirstGift: false,
  isLargestGift: false,
  ...over,
})
const slip = (id: string, over: Partial<SlippingCandidate> = {}): SlippingCandidate => ({
  donorId: id,
  name: `Slip ${id}`,
  kind: "monthly_stopped",
  streakMonths: 8,
  missedMonths: ["October", "November"],
  lastGiftDate: "2026-09-10",
  recentTotal: 800,
  ...over,
})

const many = <T,>(n: number, make: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => make(i))

describe("qualifiesForThanks", () => {
  it("accepts first, largest, or at least $500", () => {
    expect(qualifiesForThanks({ amount: 25, isFirstGift: true, isLargestGift: false })).toBe(true)
    expect(qualifiesForThanks({ amount: 25, isFirstGift: false, isLargestGift: true })).toBe(true)
    expect(qualifiesForThanks({ amount: 500, isFirstGift: false, isLargestGift: false })).toBe(true)
    expect(qualifiesForThanks({ amount: 499.99, isFirstGift: false, isLargestGift: false })).toBe(false)
  })
})

describe("sentences", () => {
  it("readyLine", () => {
    expect(readyLine(ready("a", { fill: 80, capacity: 80, lastGiftAmount: 50000, lastGiftDate: "2025-12-14" }))).toBe(
      "The meter is full, 80 of 80. Last gift was $50,000 in December 2025."
    )
    expect(readyLine(ready("a", { fill: 95, capacity: 80 }))).toBe("The meter is full, 80 of 80. No gift on record yet.")
    expect(readyLine(ready("a", { fill: 7.6, capacity: 7.6 }))).toBe("The meter is full, 8 of 8. No gift on record yet.")
    expect(readyLine(ready("a", { lastGiftAmount: 42.5, lastGiftDate: "2026-01-03" }))).toBe(
      "The meter is full, 10 of 10. Last gift was $42.50 in January 2026."
    )
    expect(readyLine(ready("a", { lastGiftAmount: 50, lastGiftDate: null }))).toBe(
      "The meter is full, 10 of 10. No gift on record yet."
    )
  })

  it("followUpLine", () => {
    expect(followUpLine("2026-12-02", TODAY)).toBe("Due today.")
    expect(followUpLine("2026-12-01", TODAY)).toBe("Due yesterday.")
    expect(followUpLine("2026-11-30", TODAY)).toBe("Due 2 days ago.")
    expect(followUpLine("2026-11-02", TODAY)).toBe("Due 30 days ago.")
  })

  it("thanksLine", () => {
    const t = (giftDate: string, over: Partial<ThanksCandidate> = {}) => thanksLine(thanks("a", { giftDate, ...over }), TODAY)
    expect(t("2026-12-02", { amount: 750 })).toBe("Their $750 gift arrived today.")
    expect(t("2026-12-01", { isFirstGift: true, amount: 20 })).toBe("Their $20 gift arrived yesterday, their first gift.")
    expect(t("2026-11-27", { amount: 5000, isLargestGift: true })).toBe(
      "Their $5,000 gift arrived on Friday, their largest yet."
    )
    expect(t("2026-11-20", { amount: 1200.5 })).toBe("Their $1,200.50 gift arrived on November 20.")
    expect(t("2026-11-26")).toBe("Their $1,000 gift arrived on Thursday.")
    expect(t("2026-11-25", { isFirstGift: true, isLargestGift: true })).toBe(
      "Their $1,000 gift arrived on November 25, their first gift."
    )
  })

  it("slippingLine durations", () => {
    const line = (streakMonths: number) => slippingLine(slip("a", { streakMonths }))
    expect(line(6)).toBe("Gave every month for six months. October and November did not arrive.")
    expect(line(9)).toBe("Gave every month for nine months. October and November did not arrive.")
    expect(line(11)).toBe("Gave every month for eleven months. October and November did not arrive.")
    expect(line(12)).toBe("Gave every month for a year. October and November did not arrive.")
    expect(line(23)).toBe("Gave every month for a year. October and November did not arrive.")
    expect(line(24)).toBe("Gave every month for two years. October and November did not arrive.")
    expect(line(35)).toBe("Gave every month for two years. October and November did not arrive.")
    expect(line(36)).toBe("Gave every month for three years. October and November did not arrive.")
    expect(line(50)).toBe("Gave every month for three years. October and November did not arrive.")
  })

  it("slippingLine annual", () => {
    expect(
      slippingLine(slip("a", { kind: "annual_lapsed", streakMonths: 0, missedMonths: null, lastGiftDate: "2025-06-15" }))
    ).toBe("Gave two years running. Nothing has arrived since June 2025.")
  })

  it("headline", () => {
    expect(headline({ firstName: "Dana", count: 4, hour: 9 })).toBe("Good morning, Dana. Four people need you today.")
    expect(headline({ firstName: "Dana", count: 1, hour: 11 })).toBe("Good morning, Dana. One person needs you today.")
    expect(headline({ firstName: "Dana", count: 0, hour: 12 })).toBe("Good afternoon, Dana. Nobody needs you right now.")
    expect(headline({ firstName: "Dana", count: 0, hour: 9, hasPeople: false })).toBe(
      "Good morning, Dana. Let's get your people in."
    )
    expect(headline({ firstName: null, count: 0, hour: 9, hasPeople: true })).toBe(
      "Good morning. Nobody needs you right now."
    )
    expect(headline({ firstName: null, count: 0, hour: 9, hasPeople: null })).toBe(
      "Good morning. Nobody needs you right now."
    )
    expect(headline({ firstName: "Dana", count: 2, hour: 9, hasPeople: false })).toBe(
      "Good morning, Dana. Two people need you today."
    )
    expect(headline({ firstName: null, count: 2, hour: 16 })).toBe("Good afternoon. Two people need you today.")
    expect(headline({ firstName: "  ", count: 6, hour: 17 })).toBe("Good evening. Six people need you today.")
    expect(headline({ firstName: " Sam ", count: 3, hour: 23 })).toBe("Good evening, Sam. Three people need you today.")
    expect(headline({ firstName: "", count: 5, hour: 0 })).toBe("Good morning. Five people need you today.")
    expect(headline({ firstName: "Dana", count: 7, hour: 8 })).toBe("Good morning, Dana. 7 people need you today.")
    expect(headline({ firstName: "Dana", count: 12, hour: 8 })).toBe("Good morning, Dana. 12 people need you today.")
  })
})

describe("detectSlipping", () => {
  const gift = (date: string, amount = 100): GiftRecord => ({ date, amount })
  const input = (gifts: GiftRecord[]) => ({ donorId: "d", name: "Donor", gifts })
  // today 2026-12-02: M-8 = April, M-3 = September, M-2 = October, M-1 = November
  const months = (...ms: string[]) => ms.map((m) => gift(`${m}-10`))
  const APR_SEP = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]

  it("finds a monthly donor who stopped", () => {
    const r = detectSlipping(input([...months(...APR_SEP), gift("2026-03-05", 50)]), TODAY)
    expect(r).toEqual({
      donorId: "d",
      name: "Donor",
      kind: "monthly_stopped",
      streakMonths: 7,
      missedMonths: ["October", "November"],
      lastGiftDate: "2026-09-10",
      recentTotal: 650,
    })
  })

  it("counts the streak back as far as the history goes, in any order", () => {
    const all = many(12, (i) => gift(`${2025 + Math.floor((8 + i) / 12)}-${String(((8 + i) % 12) + 1).padStart(2, "0")}-01`))
    // Sep 2025 .. Aug 2026 is 12 months, add Sep 2026
    const r = detectSlipping(input([...all, gift("2026-09-01")].reverse()), TODAY)
    expect(r?.kind).toBe("monthly_stopped")
    expect(r?.streakMonths).toBe(13)
  })

  it("stops the streak at the first empty month", () => {
    const r = detectSlipping(input(months("2026-01", "2026-02", ...APR_SEP)), TODAY)
    expect(r?.streakMonths).toBe(6)
  })

  it("misses with five of the six months", () => {
    expect(detectSlipping(input(months("2026-05", "2026-06", "2026-07", "2026-08", "2026-09")), TODAY)).toBeNull()
  })

  it("misses with a gift in M-1, M-2 or this month", () => {
    expect(detectSlipping(input([...months(...APR_SEP), gift("2026-11-20")]), TODAY)).toBeNull()
    expect(detectSlipping(input([...months(...APR_SEP), gift("2026-10-01")]), TODAY)).toBeNull()
    expect(detectSlipping(input([...months(...APR_SEP), gift("2026-12-01")]), TODAY)).toBeNull()
  })

  it("ignores gifts dated after today", () => {
    const r = detectSlipping(input([...months(...APR_SEP), gift("2026-12-20", 999)]), TODAY)
    expect(r?.kind).toBe("monthly_stopped")
    expect(r?.recentTotal).toBe(600)
  })

  it("handles the December to January boundary", () => {
    // today 2027-01-15: M-8 = May 2026, M-3 = October 2026, missed Nov + Dec
    const r = detectSlipping(
      input(months("2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10")),
      "2027-01-15"
    )
    expect(r?.missedMonths).toEqual(["November", "December"])
    // today 2026-02-10: missed December + January
    const r2 = detectSlipping(
      input(months("2025-06", "2025-07", "2025-08", "2025-09", "2025-10", "2025-11")),
      "2026-02-10"
    )
    expect(r2?.missedMonths).toEqual(["December", "January"])
    expect(r2?.kind).toBe("monthly_stopped")
  })

  it("finds an annual donor who lapsed", () => {
    const r = detectSlipping(input([gift("2024-06-15", 300), gift("2025-06-15", 400)]), TODAY)
    expect(r).toEqual({
      donorId: "d",
      name: "Donor",
      kind: "annual_lapsed",
      streakMonths: 0,
      missedMonths: null,
      lastGiftDate: "2025-06-15",
      recentTotal: 700,
    })
  })

  it("misses an annual donor with a gift in the last 12 months", () => {
    expect(detectSlipping(input([gift("2024-06-15"), gift("2025-06-15"), gift("2026-01-15")]), TODAY)).toBeNull()
  })

  it("misses with only one of the two prior years", () => {
    expect(detectSlipping(input([gift("2025-06-15")]), TODAY)).toBeNull()
    expect(detectSlipping(input([gift("2024-06-15")]), TODAY)).toBeNull()
    // both gifts in the same window
    expect(detectSlipping(input([gift("2025-02-01"), gift("2025-06-15")]), TODAY)).toBeNull()
  })

  it("respects the rolling window edges", () => {
    // exactly 12 months ago is in (24, 12], not in the last 12 months
    expect(detectSlipping(input([gift("2023-12-03"), gift("2025-12-02")]), TODAY)?.kind).toBe("annual_lapsed")
    // exactly 36 months ago is outside the window
    expect(detectSlipping(input([gift("2023-12-02"), gift("2025-06-01")]), TODAY)).toBeNull()
  })

  it("returns null with no gifts", () => {
    expect(detectSlipping(input([]), TODAY)).toBeNull()
  })
})

describe("buildNeedsYou", () => {
  const base = { today: TODAY, ready: [], tasks: [], thanks: [], slipping: [] }

  it("takes 2 ready, 2 follow-ups, 1 thank-you, 1 slipping when there is plenty", () => {
    const r = buildNeedsYou({
      today: TODAY,
      ready: many(5, (i) => ready(`r${i}`)),
      tasks: many(5, (i) => task(`t${i}`, `f${i}`)),
      thanks: many(5, (i) => thanks(`h${i}`)),
      slipping: many(5, (i) => slip(`s${i}`)),
    })
    expect(r.rows).toHaveLength(6)
    const counts = (reason: string) => r.rows.filter((x) => x.reason === reason).length
    expect([counts("ready_to_ask"), counts("follow_up_due"), counts("thank_them"), counts("slipping_away")]).toEqual([
      2, 2, 1, 1,
    ])
    expect(r.rows.map((x) => x.reason)).toEqual([
      "ready_to_ask",
      "ready_to_ask",
      "follow_up_due",
      "follow_up_due",
      "thank_them",
      "slipping_away",
    ])
    expect(r.total).toBe(20)
    expect(r.more.ready_to_ask).toHaveLength(3)
    expect(r.more.follow_up_due).toHaveLength(3)
    expect(r.more.thank_them).toHaveLength(4)
    expect(r.more.slipping_away).toHaveLength(4)
  })

  it("caps ready at 3 when it is all there is", () => {
    const r = buildNeedsYou({ ...base, ready: many(5, (i) => ready(`r${i}`)) })
    expect(r.rows).toHaveLength(3)
    expect(r.more.ready_to_ask).toHaveLength(2)
    expect(r.total).toBe(5)
  })

  it("returns nothing when nothing qualifies", () => {
    const r = buildNeedsYou(base)
    expect(r).toEqual({
      rows: [],
      total: 0,
      more: { ready_to_ask: [], follow_up_due: [], thank_them: [], slipping_away: [] },
      moreCounts: { ready_to_ask: 0, follow_up_due: 0, thank_them: 0, slipping_away: 0 },
    })
  })

  it("keeps at most MORE_CAP extras per reason but counts all in total", () => {
    const r = buildNeedsYou({ ...base, ready: many(40, (i) => ready(`r${String(i).padStart(2, "0")}`)) })
    expect(r.rows).toHaveLength(3)
    expect(r.more.ready_to_ask).toHaveLength(MORE_CAP)
    expect(r.moreCounts.ready_to_ask).toBe(37)
    expect(r.total).toBe(40)
  })

  it("fills up to six from what exists", () => {
    const r = buildNeedsYou({
      ...base,
      ready: many(3, (i) => ready(`r${i}`)),
      thanks: many(2, (i) => thanks(`h${i}`)),
      slipping: [slip("s0"), slip("s1")],
    })
    expect(r.rows.map((x) => x.reason)).toEqual([
      "ready_to_ask",
      "ready_to_ask",
      "ready_to_ask",
      "thank_them",
      "thank_them",
      "slipping_away",
    ])
    expect(r.more.slipping_away).toHaveLength(1)
    expect(r.total).toBe(7)
  })

  it("filters: meter not full, future task, small repeat gift", () => {
    const r = buildNeedsYou({
      today: TODAY,
      ready: [ready("a", { fill: 9, capacity: 10 }), ready("zero", { fill: 0, capacity: 0 }), ready("b")],
      tasks: [task("t1", "f1", { dueDate: "2026-12-03" }), task("t2", "f2", { dueDate: "2026-12-01" })],
      thanks: [thanks("small", { amount: 100 }), thanks("big", { amount: 100, isLargestGift: true })],
      slipping: [],
    })
    expect(r.rows.map((x) => x.key)).toEqual(["ready_to_ask:b", "follow_up_due:t2", "thank_them:big"])
    expect(r.total).toBe(3)
  })

  it("sorts within each reason", () => {
    const r = buildNeedsYou({
      today: TODAY,
      ready: [
        ready("a", { name: "Bea", capacity: 10, fill: 10 }),
        ready("b", { name: "Cal", capacity: 80, fill: 80 }),
        ready("c", { name: "Abe", capacity: 10, fill: 12 }),
        ready("d", { name: "Dee", capacity: 10, fill: 10 }),
      ],
      tasks: [
        task("t1", "f1", { name: "Zed", dueDate: "2026-11-01" }),
        task("t2", "f2", { name: "Yan", dueDate: "2026-12-02" }),
        task("t3", "f3", { name: "Xia", dueDate: "2026-12-02" }),
      ],
      thanks: [thanks("h1", { name: "Low", amount: 600 }), thanks("h2", { name: "High", amount: 9000 })],
      slipping: [
        slip("s1", { name: "Ann", kind: "annual_lapsed", recentTotal: 9999 }),
        slip("s2", { name: "Bob", recentTotal: 100 }),
        slip("s3", { name: "Cy", recentTotal: 500 }),
      ],
    })
    const all = [...r.rows, ...Object.values(r.more).flat()]
    const keys = (reason: string) => all.filter((x) => x.reason === reason).map((x) => x.key)
    expect(keys("ready_to_ask")).toEqual(["ready_to_ask:b", "ready_to_ask:c", "ready_to_ask:a", "ready_to_ask:d"])
    expect(keys("follow_up_due")).toEqual(["follow_up_due:t3", "follow_up_due:t2", "follow_up_due:t1"])
    expect(keys("thank_them")).toEqual(["thank_them:h2", "thank_them:h1"])
    expect(keys("slipping_away")).toEqual(["slipping_away:s3", "slipping_away:s2", "slipping_away:s1"])
  })

  it("lists each donor once, under the earliest reason", () => {
    const r = buildNeedsYou({
      today: TODAY,
      ready: [ready("x")],
      tasks: [task("t1", "x"), task("t2", "y", { dueDate: "2026-12-01" }), task("t3", "y", { dueDate: "2026-11-01" })],
      thanks: [thanks("x"), thanks("y")],
      slipping: [slip("y"), slip("z")],
    })
    const all = [...r.rows, ...Object.values(r.more).flat()]
    expect(all.map((x) => x.key).sort()).toEqual(
      ["follow_up_due:t2", "ready_to_ask:x", "slipping_away:z"].sort()
    )
    expect(r.total).toBe(3)
  })

  it("builds rows with sentences, details and meters", () => {
    const meters = { f1: { fill: 4, capacity: 10 }, h1: { fill: 6, capacity: 12 }, s1: { fill: 1, capacity: 5 } }
    const r = buildNeedsYou({
      today: TODAY,
      ready: [ready("r1", { fill: 12, capacity: 10, lastGiftAmount: 250, lastGiftDate: "2026-05-01" })],
      tasks: [task("t1", "f1", { dueDate: "2026-12-01", text: "  Call about the gala  " }), task("t2", "f2", { text: "   " })],
      thanks: [thanks("h1", { amount: 5000, giftDate: "2026-11-27", isLargestGift: true })],
      slipping: [slip("s1")],
      meters,
    })
    expect(r.rows).toEqual([
      {
        key: "ready_to_ask:r1",
        reason: "ready_to_ask",
        donorId: "r1",
        name: "Ready r1",
        scoutLine: "The meter is full, 10 of 10. Last gift was $250 in May 2026.",
        detail: null,
        meter: { fill: 12, capacity: 10 },
      },
      {
        key: "follow_up_due:t2",
        reason: "follow_up_due",
        donorId: "f2",
        name: "Task f2",
        scoutLine: "Due today.",
        detail: null,
        meter: null,
        taskId: "t2",
      },
      {
        key: "follow_up_due:t1",
        reason: "follow_up_due",
        donorId: "f1",
        name: "Task f1",
        scoutLine: "Due yesterday.",
        detail: "Call about the gala",
        meter: { fill: 4, capacity: 10 },
        taskId: "t1",
      },
      {
        key: "thank_them:h1",
        reason: "thank_them",
        donorId: "h1",
        name: "Thanks h1",
        scoutLine: "Their $5,000 gift arrived on Friday, their largest yet.",
        detail: null,
        meter: { fill: 6, capacity: 12 },
        donationIds: ["don-h1"],
      },
      {
        key: "slipping_away:s1",
        reason: "slipping_away",
        donorId: "s1",
        name: "Slip s1",
        scoutLine: "Gave every month for eight months. October and November did not arrive.",
        detail: null,
        meter: { fill: 1, capacity: 5 },
      },
    ])
  })
})
