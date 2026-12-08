import { describe, expect, it } from "vitest"

import { DEFAULT_TOUCHPOINT_KINDS } from "@/lib/meter/rules"

import { buildFollowUps, buildTimeline, filterTimeline } from "./timeline"
import type { AskInput, GiftInput, InteractionInput } from "./types"

const TODAY = "2026-12-02"
const TZ = "America/New_York"
const people = { u1: "Dan", u2: "Maria" }

let n = 0
const touch = (over: Partial<InteractionInput> = {}): InteractionInput => ({
  id: `i${++n}`,
  type: "note",
  touchpointType: "text",
  subject: null,
  content: null,
  date: "2026-11-18T15:00:00Z",
  status: "completed",
  points: 10,
  createdBy: "u1",
  ...over,
})
const gift = (over: Partial<GiftInput> = {}): GiftInput => ({
  id: `g${++n}`,
  date: "2026-11-18",
  amount: 15000,
  paymentMethod: null,
  source: null,
  memo: null,
  designation: null,
  thankedAt: null,
  ...over,
})
const ask = (over: Partial<AskInput> = {}): AskInput => ({
  id: `a${++n}`,
  askedAt: "2026-11-18T12:00:00Z",
  outcome: "gave_full",
  amountAsked: 15000,
  amountGiven: 15000,
  fillBefore: 100,
  capacityBefore: 100,
  fillAfter: 0,
  capacityAfter: 100,
  note: null,
  recordedBy: "u2",
  ...over,
})

function run(
  over: Partial<{
    interactions: InteractionInput[]
    gifts: GiftInput[]
    asks: AskInput[]
    meterOn: boolean
    timeZone: string
  }> = {}
) {
  return buildTimeline({
    interactions: [],
    gifts: [],
    asks: [],
    kinds: DEFAULT_TOUCHPOINT_KINDS,
    people,
    timeZone: TZ,
    today: TODAY,
    meterOn: true,
    ...over,
  })
}

describe("buildTimeline ordering", () => {
  it("puts a gift first, then touchpoint and ask by instant, on one day", () => {
    const t = run({
      interactions: [touch({ id: "t1", date: "2026-11-18T15:00:00Z" })],
      gifts: [gift({ id: "g1" })],
      asks: [ask({ id: "a1", askedAt: "2026-11-18T18:00:00Z" })],
    })
    expect(t.rows.map((r) => r.key)).toEqual(["gift:g1", "ask:a1", "touchpoint:t1"])
  })

  it("orders newest day first and undated gifts last", () => {
    const t = run({
      interactions: [touch({ id: "old", date: "2026-01-05T15:00:00Z" })],
      gifts: [gift({ id: "nodate", date: null }), gift({ id: "new", date: "2026-11-20" })],
    })
    expect(t.rows.map((r) => r.key)).toEqual(["gift:new", "touchpoint:old", "gift:nodate"])
    const last = t.rows[2]
    expect(last.date).toBeNull()
    expect(last.dateLabel).toBe("No date")
    expect(t.rows[0].dateLabel).toBe("Nov 20")
    expect(t.rows[1].dateLabel).toBe("Jan 5")
  })

  it("uses the local day, not the UTC day", () => {
    const t = run({ interactions: [touch({ date: "2026-11-19T02:30:00Z" })] })
    expect(t.rows[0].date).toBe("2026-11-18")
  })

  it("does not throw on an invalid instant", () => {
    const t = run({
      interactions: [touch({ id: "bad", date: "not a date" })],
      asks: [ask({ id: "badask", askedAt: "" })],
    })
    expect(t.rows.map((r) => [r.key, r.date, r.dateLabel])).toEqual([
      ["ask:badask", null, "No date"],
      ["touchpoint:bad", null, "No date"],
    ])
  })

  it("shows years for other years", () => {
    const t = run({ gifts: [gift({ date: "2025-12-19" })] })
    expect(t.rows[0].dateLabel).toBe("Dec 19, 2025")
  })
})

describe("touchpoint rows", () => {
  it("excludes pending tasks and shows completed tasks as Follow-up done", () => {
    const t = run({
      interactions: [
        touch({ id: "p", type: "task", touchpointType: null, status: "pending", subject: "Call back" }),
        touch({ id: "d", type: "task", touchpointType: null, status: "completed", subject: " Call back ", content: "x" }),
        touch({ id: "d2", type: "task", touchpointType: null, status: "completed", subject: null, content: " thanks " }),
        touch({ id: "d3", type: "task", touchpointType: null, status: "completed", points: 0 }),
      ],
    })
    expect(t.rows.map((r) => r.key).sort()).toEqual(["touchpoint:d", "touchpoint:d2", "touchpoint:d3"])
    const byKey = Object.fromEntries(t.rows.map((r) => [r.key, r]))
    expect(byKey["touchpoint:d"]).toMatchObject({ title: "Follow-up done", subject: null, note: "Call back" })
    expect(byKey["touchpoint:d2"].note).toBe("thanks")
    expect(byKey["touchpoint:d3"].note).toBeNull()
  })

  it("never dates a finished follow-up after today", () => {
    // A follow-up keeps its due day; nothing records when it was marked done.
    const t = run({
      interactions: [
        touch({ id: "early", type: "task", touchpointType: null, subject: "Call back", date: "2026-12-04T12:00:00Z" }),
        touch({ id: "late", type: "task", touchpointType: null, subject: "Send card", date: "2026-11-30T12:00:00Z" }),
        touch({ id: "text", date: "2026-12-02T15:00:00Z" }),
      ],
    })
    expect(t.rows.map((r) => [r.key, r.date])).toEqual([
      ["touchpoint:early", TODAY],
      ["touchpoint:text", TODAY],
      ["touchpoint:late", "2026-11-30"],
    ])
    expect(t.rows[0].dateLabel).toBe(t.rows[1].dateLabel)
  })

  it("does not repeat the kind's label as the subject", () => {
    const t = run({ interactions: [touch({ subject: "Text", content: "Said hello" })] })
    expect(t.rows[0]).toMatchObject({ title: "Text", subject: null, note: "Said hello", who: "Dan" })
  })

  it("does not repeat the note as the subject", () => {
    const t = run({ interactions: [touch({ subject: "said HELLO", content: "Said hello" })] })
    expect(t.rows[0].subject).toBeNull()
  })

  it("keeps a subject that adds something", () => {
    const t = run({ interactions: [touch({ subject: "Lunch plans", content: "Chose a date" })] })
    expect(t.rows[0]).toMatchObject({ subject: "Lunch plans", note: "Chose a date" })
  })

  it("falls back to the base type's label", () => {
    const t = run({ interactions: [touch({ type: "call", touchpointType: null })] })
    expect(t.rows[0].title).toBe("Call")
  })

  it("shows points only with the meter on and points above zero", () => {
    const on = run({ interactions: [touch({ points: 10 }), touch({ points: 0, id: "z" })] })
    expect(on.rows.map((r) => r.effect).sort()).toEqual(["+10", null])
    const off = run({ interactions: [touch({ points: 10 })], meterOn: false })
    expect(off.rows[0].effect).toBeNull()
  })

  it("has no who when the author is unknown", () => {
    expect(run({ interactions: [touch({ createdBy: null })] }).rows[0].who).toBeNull()
    expect(run({ interactions: [touch({ createdBy: "zz" })] }).rows[0].who).toBeNull()
  })
})

describe("gift rows", () => {
  it("builds title, effect and how it arrived", () => {
    const t = run({ gifts: [gift({ paymentMethod: "check", source: "quickbooks" })] })
    expect(t.rows[0]).toMatchObject({
      title: "Gift of $15,000",
      effect: "$15,000",
      subject: null,
      who: "Check · arrived through QuickBooks",
    })
  })

  it("shows only the source when the method is QuickBooks", () => {
    const t = run({ gifts: [gift({ paymentMethod: "quickbooks", source: "quickbooks" })] })
    expect(t.rows[0].who).toBe("arrived through QuickBooks")
  })

  it("leaves out a payment method that says nothing", () => {
    const who = (source: string | null, paymentMethod: string | null) =>
      run({ gifts: [gift({ source, paymentMethod })] }).rows[0].who
    expect(who("quickbooks", "other")).toBe("arrived through QuickBooks")
    expect(who(null, "other")).toBeNull()
    expect(who(null, " Other ")).toBeNull()
  })

  it("covers other sources and missing values", () => {
    const who = (source: string | null, paymentMethod: string | null = null) =>
      run({ gifts: [gift({ source, paymentMethod })] }).rows[0].who
    expect(who("manual")).toBe("entered by hand")
    expect(who("csv_import", "cash")).toBe("Cash · imported")
    expect(who("sample")).toBe("sample data")
    expect(who("other")).toBeNull()
    expect(who(null, "zelle")).toBe("Zelle")
    expect(who(null)).toBeNull()
  })

  it("hides QuickBooks memos and keeps real ones", () => {
    expect(run({ gifts: [gift({ memo: "qb_sales_receipt_id: 123" })] }).rows[0].note).toBeNull()
    expect(run({ gifts: [gift({ memo: " For the roof " })] }).rows[0].note).toBe("For the roof.")
    expect(run({ gifts: [gift({ memo: "Thank you!" })] }).rows[0].note).toBe("Thank you!")
  })

  it("joins designation, memo and thanked date", () => {
    const t = run({
      gifts: [
        gift({
          designation: "Building fund",
          memo: "In memory of Jo",
          thankedAt: "2026-11-20T15:00:00Z",
        }),
      ],
    })
    expect(t.rows[0].note).toBe("Building fund. In memory of Jo. Thanked November 20.")
  })

  it("uses the local day for the thanked date", () => {
    const t = run({ gifts: [gift({ thankedAt: "2025-01-01T03:00:00Z" })] })
    expect(t.rows[0].note).toBe("Thanked December 31, 2024.")
  })
})

describe("ask rows", () => {
  const rowFor = (over: Partial<AskInput>) => run({ asks: [ask(over)] }).rows[0]

  it("is ignored when the meter is off", () => {
    const t = run({ asks: [ask()], meterOn: false })
    expect(t.rows).toEqual([])
    expect(t.counts.asks).toBe(0)
  })

  it("gave in full", () => {
    expect(rowFor({})).toMatchObject({
      key: expect.stringMatching(/^ask:/),
      kind: "ask",
      title: "Asked for $15,000",
      who: "Maria",
      subject: null,
      effect: "Yes",
      note: "The answer was yes. The meter went from 100 to 0.",
    })
  })

  it("gave in part", () => {
    const r = rowFor({ outcome: "gave_partial", amountGiven: 5000 })
    expect(r.effect).toBe("In part")
    expect(r.note).toContain("They gave $5,000 of the $15,000 asked.")
    expect(rowFor({ outcome: "gave_partial", amountGiven: null }).note).toContain("They gave part of it.")
    expect(rowFor({ outcome: "gave_partial", amountAsked: null, amountGiven: 5000 }).note).toContain(
      "They gave part of it."
    )
  })

  it("declined", () => {
    for (const outcome of ["declined_lower_meter", "declined_raise_capacity"]) {
      const r = rowFor({ outcome })
      expect(r.effect).toBe("No")
      expect(r.note).toContain("The answer was no.")
    }
  })

  it("unknown outcome", () => {
    const r = rowFor({ outcome: "mystery", amountAsked: null })
    expect(r.effect).toBeNull()
    expect(r.title).toBe("Recorded an ask")
    expect(r.note).toBe("The meter went from 100 to 0.")
  })

  it("meter sentences", () => {
    expect(rowFor({ capacityAfter: 150, fillAfter: 0 }).note).toContain("Full now means 150, up from 100.")
    expect(rowFor({ capacityAfter: 80 }).note).toContain("Full now means 80, down from 100.")
    expect(rowFor({ fillAfter: 100 }).note).toContain("The meter stayed at 100.")
  })

  it("puts the person's own note first", () => {
    const r = rowFor({ note: "  Over lunch  " })
    expect(r.note?.startsWith("Over lunch. The answer was yes.")).toBe(true)
  })
})

describe("counts and sinceYear", () => {
  it("counts rows by kind and finds the oldest year", () => {
    const t = run({
      interactions: [touch({ date: "2023-03-01T15:00:00Z" }), touch({ type: "task", status: "pending" })],
      gifts: [gift({ date: "2021-06-01" }), gift({ date: null })],
      asks: [ask()],
    })
    expect(t.counts).toEqual({ all: 4, touchpoints: 1, gifts: 2, asks: 1 })
    expect(t.sinceYear).toBe(2021)
  })

  it("has no sinceYear without dated rows", () => {
    expect(run({ gifts: [gift({ date: null })] }).sinceYear).toBeNull()
    expect(run().sinceYear).toBeNull()
  })
})

describe("filterTimeline", () => {
  const t = run({
    interactions: [touch({ id: "t1" })],
    gifts: [gift({ id: "g1" })],
    asks: [ask({ id: "a1" })],
  })
  it("returns everything for all", () => expect(filterTimeline(t.rows, "all")).toEqual(t.rows))
  it("filters by kind and keeps order", () => {
    expect(filterTimeline(t.rows, "touchpoints").map((r) => r.key)).toEqual(["touchpoint:t1"])
    expect(filterTimeline(t.rows, "gifts").map((r) => r.key)).toEqual(["gift:g1"])
    expect(filterTimeline(t.rows, "asks").map((r) => r.key)).toEqual(["ask:a1"])
  })
})

describe("buildFollowUps", () => {
  const task = (id: string, date: string, over: Partial<InteractionInput> = {}) =>
    touch({ id, type: "task", touchpointType: null, status: "pending", date, points: 0, ...over })
  const team = { ...people, me: "Sam", u3: "Seho" }
  const run2 = (items: InteractionInput[], showOwner = false) =>
    buildFollowUps(items, { today: TODAY, timeZone: TZ, userId: "me", people: team, showOwner })

  it("labels by distance", () => {
    const out = run2([
      task("today", "2026-12-02T17:00:00Z", { subject: "Call Vanessa" }),
      task("tomorrow", "2026-12-03T17:00:00Z"),
      task("later", "2026-12-12T17:00:00Z", { subject: " ", content: "Send card" }),
      task("yesterday", "2026-12-01T17:00:00Z"),
      task("older", "2026-11-04T17:00:00Z"),
      task("lastyear", "2025-12-30T17:00:00Z"),
    ])
    const by = Object.fromEntries(out.map((f) => [f.id, f]))
    expect(by.today).toMatchObject({ text: "Call Vanessa", dueLabel: "Due today", overdue: false })
    expect(by.tomorrow).toMatchObject({ text: "Follow up", dueLabel: "Due tomorrow", overdue: false })
    expect(by.later).toMatchObject({ text: "Send card", dueLabel: "Due December 12", overdue: false })
    expect(by.yesterday).toMatchObject({ dueLabel: "Due yesterday", overdue: true })
    expect(by.older).toMatchObject({ dueLabel: "Was due November 4", overdue: true })
    expect(by.lastyear.dueLabel).toBe("Was due December 30, 2025")
  })

  it("sorts by due day then id and skips done tasks and other types", () => {
    const out = run2([
      task("b", "2026-12-05T17:00:00Z"),
      task("a", "2026-12-05T18:00:00Z"),
      task("first", "2026-12-04T17:00:00Z"),
      task("done", "2026-12-04T17:00:00Z", { status: "completed" }),
      touch({ id: "note", date: "2026-12-04T17:00:00Z" }),
    ])
    expect(out.map((f) => f.id)).toEqual(["first", "a", "b"])
  })

  it("words the owner: for you, for a teammate, or who added it", () => {
    const out = run2(
      [
        task("mine", "2026-12-04T17:00:00Z", { assignedTo: "me", createdBy: "u1" }),
        task("theirs", "2026-12-05T17:00:00Z", { assignedTo: "u3", createdBy: "u1" }),
        task("nobody", "2026-12-06T17:00:00Z", { assignedTo: null, createdBy: "u1" }),
        task("unknown", "2026-12-07T17:00:00Z", { assignedTo: null, createdBy: null }),
      ],
      true
    )
    const by = Object.fromEntries(out.map((f) => [f.id, f]))
    expect(by.mine).toMatchObject({ ownerId: "me", ownerLabel: "For you" })
    expect(by.theirs).toMatchObject({ ownerId: "u3", ownerLabel: "For Seho" })
    expect(by.nobody).toMatchObject({ ownerId: null, ownerLabel: "Added by Dan" })
    expect(by.unknown.ownerLabel).toBeNull()
  })

  it("shows no owner wording when the owner column is not shown", () => {
    const out = run2([task("a", "2026-12-04T17:00:00Z", { assignedTo: "u3" })], false)
    expect(out[0].ownerLabel).toBeNull()
  })

  it("uses the local day", () => {
    // 02:00 UTC on Dec 3 is still Dec 2 in New York.
    expect(run2([task("x", "2026-12-03T02:00:00Z")])[0].dueLabel).toBe("Due today")
  })
})
