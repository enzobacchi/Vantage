import { describe, expect, it } from "vitest"

import { DEFAULT_TOUCHPOINT_KINDS, type TouchpointKind } from "@/lib/meter/rules"
import type { DonorMeter, MeterAskSummary, MeterTouchpoint } from "@/lib/meter/service"

import {
  buildMeterView,
  buildNotes,
  buildStanding,
  buildSummary,
  headerLine,
  oneAway,
  type SummaryInput,
} from "./summary"
import type { GiftInput, InteractionInput } from "./types"

const TODAY = "2026-11-20"
const TZ = "America/New_York"
const KINDS = DEFAULT_TOUCHPOINT_KINDS

const tp = (id: string, kind: string, type: string, points: number): MeterTouchpoint => ({
  id,
  kind,
  type,
  points,
  date: "2026-10-01T15:00:00Z",
  subject: null,
  createdBy: null,
})

const ask = (over: Partial<MeterAskSummary> = {}): MeterAskSummary => ({
  askedAt: "2026-06-10T15:00:00Z",
  outcome: "gave_full",
  amountAsked: 15000,
  amountGiven: 15000,
  fillBefore: 150,
  capacityBefore: 150,
  ...over,
})

/** `fill` is the full fill; carried points are whatever the touchpoints do not explain. */
const meterOf = (
  capacity: number,
  fill: number,
  touchpoints: MeterTouchpoint[] = [],
  lastAsk: MeterAskSummary | null = null
): DonorMeter => ({
  status: { fill, capacity, percent: Math.min(100, Math.round((fill / capacity) * 100)), ready: fill >= capacity },
  capacitySource: "suggested",
  suggestedCapacity: capacity,
  cycleStartedAt: "2026-06-10T15:00:00Z",
  touchpoints,
  lastAsk,
  tracked: true,
})

/** Newest first, as the meter delivers them: Text 10, Call 15, Email 5, Text 10, Text 10 (oldest). */
const REFERENCE_TOUCHPOINTS = [
  tp("a", "text", "note", 10),
  tp("b", "call", "call", 15),
  tp("c", "email", "email", 5),
  tp("d", "text", "note", 10),
  tp("e", "text", "note", 10),
]

const gift = (over: Partial<GiftInput> = {}): GiftInput => ({
  id: "g",
  date: "2026-03-03",
  amount: 250,
  paymentMethod: null,
  source: null,
  memo: null,
  designation: null,
  thankedAt: null,
  ...over,
})

const interaction = (over: Partial<InteractionInput> = {}): InteractionInput => ({
  id: "i",
  type: "meeting",
  touchpointType: "coffee",
  subject: null,
  content: null,
  date: "2026-11-02T15:00:00Z",
  status: "completed",
  points: 50,
  createdBy: null,
  ...over,
})

const input = (over: Partial<SummaryInput> = {}): SummaryInput => ({
  name: "Vanessa",
  today: TODAY,
  timeZone: TZ,
  meter: null,
  kinds: KINDS,
  gifts: [],
  interactions: [],
  ...over,
})

describe("headerLine", () => {
  const base = { city: null, state: null, firstGiftYear: null, assigneeName: null, assigneeIsViewer: false }
  it("joins every part", () => {
    expect(
      headerLine({ city: "Austin", state: "TX", firstGiftYear: 2019, assigneeName: "Dan", assigneeIsViewer: false })
    ).toBe("Austin, TX · Giving since 2019 · Dan looks after this relationship")
  })
  it("says you when the viewer looks after the donor", () => {
    expect(headerLine({ ...base, assigneeName: "Enzo", assigneeIsViewer: true })).toBe(
      "You look after this relationship"
    )
  })
  it("keeps only the known parts and trims", () => {
    expect(headerLine({ ...base, city: " Austin ", state: "  ", firstGiftYear: 2021 })).toBe(
      "Austin · Giving since 2021"
    )
    expect(headerLine({ ...base, state: "TX" })).toBe("TX")
  })
  it("is null when nothing is known", () => {
    expect(headerLine(base)).toBeNull()
    expect(headerLine({ ...base, city: " ", assigneeName: "  " })).toBeNull()
  })
})

describe("oneAway", () => {
  it("picks the cheapest kind that still fills it", () => {
    expect(oneAway(KINDS, 50)).toBe("coffee or meal")
    expect(oneAway(KINDS, 20)).toBe("meeting")
    expect(oneAway(KINDS, 1)).toBe("email")
  })
  it("is null when nothing is to go or no kind fills it", () => {
    expect(oneAway(KINDS, 0)).toBeNull()
    expect(oneAway(KINDS, -5)).toBeNull()
    expect(oneAway(KINDS, 300)).toBeNull()
  })
  it("ignores tasks and zero-point kinds", () => {
    const kinds: TouchpointKind[] = [
      { key: "task", label: "Task", baseType: "task", points: 100 },
      { key: "bulk", label: "Bulk email", baseType: "email", points: 0 },
    ]
    expect(oneAway(kinds, 10)).toBeNull()
  })
  it("breaks ties by array order", () => {
    expect(oneAway([...KINDS].reverse(), 50)).toBe("visit")
  })
})

describe("buildMeterView", () => {
  const view = (meter: DonorMeter) => buildMeterView({ meter, kinds: KINDS, timeZone: TZ, today: TODAY })

  it("builds the reference case", () => {
    const v = view(meterOf(150, 100, REFERENCE_TOUCHPOINTS, ask()))
    expect(v.fill).toBe(100)
    expect(v.toGo).toBe(50)
    expect(v.ready).toBe(false)
    expect(v.countLabel).toBe("100 of 150")
    expect(v.hint).toBe("50 to go. A coffee or meal or a visit fills it.")
    expect(v.segments.map((s) => s.label)).toEqual([
      "50 left after the June ask",
      "Text +10",
      "Text +10",
      "Email +5",
      "Call +15",
      "Text +10",
    ])
    expect(v.segments.map((s) => s.carried)).toEqual([true, false, false, false, false, false])
    expect(v.segments.map((s) => s.key)).toEqual(["carried", "e", "d", "c", "b", "a"])
    expect(v.segments[0].widthPct).toBe(33.3)
    expect(v.segments[1].widthPct).toBe(6.7)
    expect(v.ariaLabel).toBe("Meter: 100 of 150 points. 50 carried over, 50 added by five touchpoints since.")
    expect(v.capacitySource).toBe("suggested")
    expect(v.suggestedCapacity).toBe(150)
    expect(v.ask.cycleStartedAt).toBe("2026-06-10T15:00:00Z")
    expect(v.ask.status.fill).toBe(100)
  })

  it("labels carried points without a last ask", () => {
    const v = view(meterOf(150, 60, [tp("a", "text", "note", 10)]))
    expect(v.segments[0].label).toBe("50 carried over")
  })

  it("names the year when the last ask was in a previous year", () => {
    const v = view(meterOf(150, 60, [tp("a", "text", "note", 10)], ask({ askedAt: "2025-06-10T15:00:00Z" })))
    expect(v.segments[0].label).toBe("50 left after the June 2025 ask")
  })

  it("has no carried segment when the touchpoints explain the fill", () => {
    const v = view(meterOf(100, 15, [tp("a", "call", "call", 15)]))
    expect(v.segments).toHaveLength(1)
    expect(v.ariaLabel).toBe("Meter: 15 of 100 points. 15 added by one touchpoint.")
  })

  it("describes carried points alone", () => {
    const v = view(meterOf(100, 30))
    expect(v.ariaLabel).toBe("Meter: 30 of 100 points. 30 carried over.")
    expect(v.segments.map((s) => s.key)).toEqual(["carried"])
  })

  it("describes an empty meter", () => {
    const v = view(meterOf(400, 0))
    expect(v.segments).toEqual([])
    expect(v.ariaLabel).toBe("Meter: 0 of 400 points.")
    expect(v.countLabel).toBe("0 of 400")
    expect(v.hint).toBe("400 to go.")
  })

  it("gives no single-kind suggestion when none fills it", () => {
    const v = view(meterOf(400, 100, [tp("a", "visit", "meeting", 50), tp("b", "visit", "meeting", 50)]))
    expect(v.hint).toBe("300 to go.")
  })

  it("offers one kind when only one fills it", () => {
    const kinds: TouchpointKind[] = [{ key: "coffee", label: "Coffee or meal", baseType: "meeting", points: 50 }]
    const v = buildMeterView({ meter: meterOf(100, 60), kinds, timeZone: TZ, today: TODAY })
    expect(v.hint).toBe("40 to go. A coffee or meal fills it.")
  })

  it("says Full when ready and has no hint", () => {
    const v = view(meterOf(100, 100, [tp("a", "visit", "meeting", 50), tp("b", "visit", "meeting", 50)]))
    expect(v.ready).toBe(true)
    expect(v.hint).toBeNull()
    expect(v.countLabel).toBe("100 of 100 · Ready")
    expect(v.ariaLabel).toBe("Meter: 100 of 100 points. Full. 100 added by two touchpoints.")
  })

  it("caps the fill and keeps widths within the track when over capacity", () => {
    const v = view(meterOf(100, 120, [tp("a", "visit", "meeting", 40), tp("b", "visit", "meeting", 40), tp("c", "visit", "meeting", 40)]))
    expect(v.fill).toBe(100)
    expect(v.toGo).toBe(0)
    expect(v.countLabel).toBe("100 of 100 · Ready")
    expect(v.segments.map((s) => s.widthPct)).toEqual([33.3, 33.3, 33.3])
    expect(v.segments.reduce((sum, s) => sum + s.widthPct, 0)).toBeLessThanOrEqual(100)
  })

  it("merges the oldest touchpoints beyond twelve", () => {
    const many = Array.from({ length: 13 }, (_, i) => tp(`t${i + 1}`, "email", "email", 5))
    const v = view(meterOf(200, 65, many))
    expect(v.segments).toHaveLength(12)
    expect(v.segments[0]).toMatchObject({ key: "earlier", points: 10, carried: false, label: "Two earlier touchpoints +10" })
    expect(v.segments[1].key).toBe("t11")
    expect(v.segments[11].key).toBe("t1")
  })

  it("does not merge exactly twelve", () => {
    const twelve = Array.from({ length: 12 }, (_, i) => tp(`t${i + 1}`, "email", "email", 5))
    const v = view(meterOf(200, 60, twelve))
    expect(v.segments).toHaveLength(12)
    expect(v.segments[0].key).toBe("t12")
  })

  it("labels a merged run of 12 or more in digits", () => {
    const many = Array.from({ length: 23 }, (_, i) => tp(`t${i + 1}`, "email", "email", 1))
    const v = view(meterOf(500, 23, many))
    expect(v.segments[0].label).toBe("12 earlier touchpoints +12")
  })
})

describe("buildSummary with the meter on", () => {
  it("reference case", () => {
    expect(buildSummary(input({ meter: meterOf(150, 100, REFERENCE_TOUCHPOINTS, ask()) }))).toBe(
      "Vanessa is one coffee or meal from ready. The June ask for $15,000 was a yes. Five touchpoints since have brought the meter to 100 of 150."
    )
  })

  it("partial gift in the reference case", () => {
    expect(
      buildSummary(input({ meter: meterOf(150, 100, REFERENCE_TOUCHPOINTS, ask({ outcome: "gave_partial", amountGiven: 9000 })) }))
    ).toBe(
      "Vanessa is one coffee or meal from ready. The June ask for $15,000 brought in $9,000. Five touchpoints since have brought the meter to 100 of 150."
    )
  })

  it("one touchpoint and no ask", () => {
    expect(buildSummary(input({ meter: meterOf(60, 15, [tp("a", "call", "call", 15)]) }))).toBe(
      "Vanessa is one coffee or meal from ready. One touchpoint so far has brought the meter to 15 of 60."
    )
  })

  it("one touchpoint since an ask uses has", () => {
    expect(buildSummary(input({ meter: meterOf(60, 15, [tp("a", "call", "call", 15)], ask({ amountAsked: null })) }))).toBe(
      "Vanessa is one coffee or meal from ready. The June ask was a yes. One touchpoint since has brought the meter to 15 of 60."
    )
  })

  it("ask in a previous year", () => {
    expect(buildSummary(input({ meter: meterOf(60, 15, [tp("a", "call", "call", 15)], ask({ askedAt: "2025-06-10T15:00:00Z" })) }))).toContain(
      "The June 2025 ask for $15,000 was a yes."
    )
  })

  it("part-full meter where no single kind fills it", () => {
    expect(buildSummary(input({ meter: meterOf(400, 100, [tp("a", "visit", "meeting", 50), tp("b", "visit", "meeting", 50)]) }))).toBe(
      "Vanessa's meter is at 100 of 400. Two touchpoints so far."
    )
    expect(
      buildSummary(input({ meter: meterOf(400, 100, [tp("a", "visit", "meeting", 50), tp("b", "visit", "meeting", 50)], ask()) }))
    ).toBe("Vanessa's meter is at 100 of 400. The June ask for $15,000 was a yes. Two touchpoints logged since.")
  })

  it("empty meter", () => {
    expect(buildSummary(input({ meter: meterOf(400, 0) }))).toBe(
      "Vanessa's meter is empty. No touchpoints have been logged yet."
    )
    expect(buildSummary(input({ meter: meterOf(400, 0, [], ask({ outcome: "declined_lower_meter" })) }))).toBe(
      "Vanessa's meter is empty. The June ask for $15,000 was a no. Nothing has been logged since."
    )
  })

  it("says an empty meter is empty even when one touchpoint would fill it", () => {
    // Capacity 20: a meeting (25) fills it from nothing, but nothing has happened yet.
    expect(buildSummary(input({ meter: meterOf(20, 0) }))).toBe(
      "Vanessa's meter is empty. No touchpoints have been logged yet."
    )
    expect(buildMeterView({ meter: meterOf(20, 0), kinds: KINDS, timeZone: TZ, today: TODAY }).hint).toBe(
      "20 to go. A meeting or an event fills it."
    )
  })

  it("carried points with no touchpoints", () => {
    expect(buildSummary(input({ meter: meterOf(400, 100) }))).toBe(
      "Vanessa's meter is at 100 of 400. No touchpoints have been logged yet."
    )
  })

  describe("full meter", () => {
    const full = (lastAsk: MeterAskSummary | null) => meterOf(100, 100, [tp("a", "visit", "meeting", 50), tp("b", "visit", "meeting", 50)], lastAsk)

    it("with no ask and no gifts", () => {
      expect(buildSummary(input({ meter: full(null) }))).toBe(
        "Vanessa is ready to ask. The meter is full at 100 of 100. No gifts have arrived yet."
      )
    })
    it("with no ask and a gift", () => {
      expect(buildSummary(input({ meter: full(null), gifts: [gift({ date: "2026-03-03", amount: 250 })] }))).toBe(
        "Vanessa is ready to ask. The meter is full at 100 of 100. The last gift was $250 in March 2026."
      )
    })
    it("with an ask and the latest of several gifts", () => {
      const gifts = [gift({ id: "1", date: "2025-12-01", amount: 100 }), gift({ id: "2", date: "2026-02-01", amount: 75.5 }), gift({ id: "3", date: null, amount: 9 })]
      expect(buildSummary(input({ meter: full(ask({ outcome: "gave_partial", amountGiven: null })), gifts }))).toBe(
        "Vanessa is ready to ask. The meter is full at 100 of 100. The June ask for $15,000 was a yes in part. The last gift was $75.50 in February 2026."
      )
    })
    it("says nothing about gifts when none is dated", () => {
      expect(buildSummary(input({ meter: full(null), gifts: [gift({ date: null })] }))).toBe(
        "Vanessa is ready to ask. The meter is full at 100 of 100."
      )
    })
    it("caps the fill in the lead", () => {
      expect(buildSummary(input({ meter: meterOf(100, 120, [tp("a", "visit", "meeting", 120)]) }))).toContain(
        "The meter is full at 100 of 100."
      )
    })
  })

  describe("ask outcomes", () => {
    const sentence = (over: Partial<MeterAskSummary>) =>
      buildSummary(input({ meter: meterOf(400, 100, [], ask(over)) }))
    it("gave_full", () => expect(sentence({ outcome: "gave_full" })).toContain("The June ask for $15,000 was a yes."))
    it("gave_partial with an amount", () =>
      expect(sentence({ outcome: "gave_partial", amountGiven: 8000.5 })).toContain("The June ask for $15,000 brought in $8,000.50."))
    it("gave_partial without an amount", () =>
      expect(sentence({ outcome: "gave_partial", amountGiven: null })).toContain("The June ask for $15,000 was a yes in part."))
    it("declined_lower_meter", () => expect(sentence({ outcome: "declined_lower_meter" })).toContain("The June ask for $15,000 was a no."))
    it("declined_raise_capacity", () =>
      expect(sentence({ outcome: "declined_raise_capacity", amountAsked: null })).toContain("The June ask was a no."))
    it("any other outcome says nothing", () =>
      expect(sentence({ outcome: "postponed" })).toBe(
        "Vanessa's meter is at 100 of 400. Nothing has been logged since."
      ))
  })

  it("uses a custom kind list, with its own vowel article and label", () => {
    const kinds: TouchpointKind[] = [{ key: "office", label: "Office visit", baseType: "meeting", points: 30 }]
    expect(buildSummary(input({ kinds, meter: meterOf(100, 70, [tp("a", "office", "meeting", 70)]) }))).toBe(
      "Vanessa is one office visit from ready. One touchpoint so far has brought the meter to 70 of 100."
    )
  })
})

describe("buildSummary with the meter off", () => {
  it("no gifts, no touchpoints", () => {
    expect(buildSummary(input())).toBe("Vanessa has not given yet. No touchpoints have been logged yet.")
  })

  it("one dated gift", () => {
    expect(buildSummary(input({ gifts: [gift({ amount: 250 })] }))).toBe(
      "Vanessa has given once: $250 in March 2026. No touchpoints have been logged yet."
    )
  })

  it("one undated gift", () => {
    expect(buildSummary(input({ gifts: [gift({ date: null, amount: 40.25 })] }))).toBe(
      "Vanessa has given once: $40.25. No touchpoints have been logged yet."
    )
  })

  it("several gifts with a last touchpoint", () => {
    const gifts = [
      gift({ id: "1", date: "2024-05-01", amount: 1000 }),
      gift({ id: "2", date: "2026-03-03", amount: 250.5 }),
      gift({ id: "3", date: "2025-01-10", amount: 100 }),
    ]
    expect(buildSummary(input({ gifts, interactions: [interaction()] }))).toBe(
      "Vanessa has given $1,350.50 across three gifts since 2024. The last was $250.50 in March 2026. The last touchpoint was a coffee or meal on November 2."
    )
  })

  it("several gifts, none dated", () => {
    expect(buildSummary(input({ gifts: [gift({ id: "1", date: null, amount: 10 }), gift({ id: "2", date: null, amount: 20 })] }))).toBe(
      "Vanessa has given $30 across two gifts. No touchpoints have been logged yet."
    )
  })

  it("on the same day the larger gift is the last", () => {
    const gifts = [gift({ id: "1", date: "2026-03-03", amount: 10 }), gift({ id: "2", date: "2026-03-03", amount: 90 })]
    expect(buildSummary(input({ gifts }))).toContain("The last was $90 in March 2026.")
  })

  it("sums in cents", () => {
    const gifts = [gift({ id: "1", amount: 0.1 }), gift({ id: "2", amount: 0.2 })]
    expect(buildSummary(input({ gifts }))).toContain("$0.30 across two gifts")
  })

  it("uses the latest non-task interaction and names a vowel kind with an", () => {
    const interactions = [
      interaction({ id: "1", type: "email", touchpointType: "email", date: "2025-12-19T15:00:00Z" }),
      interaction({ id: "2", type: "task", touchpointType: "task", date: "2026-12-01T15:00:00Z" }),
      interaction({ id: "3", type: "email", touchpointType: null, date: "2026-01-05T15:00:00Z" }),
    ]
    expect(buildSummary(input({ interactions }))).toBe(
      "Vanessa has not given yet. The last touchpoint was an email on January 5."
    )
  })

  it("ignores tasks alone", () => {
    expect(buildSummary(input({ interactions: [interaction({ type: "task", touchpointType: "task" })] }))).toBe(
      "Vanessa has not given yet. No touchpoints have been logged yet."
    )
  })

  it("puts a previous-year touchpoint date in full", () => {
    expect(buildSummary(input({ interactions: [interaction({ date: "2025-12-19T15:00:00Z" })] }))).toContain(
      "on December 19, 2025."
    )
  })

  it("reads the touchpoint's date in the viewer's time zone", () => {
    expect(buildSummary(input({ interactions: [interaction({ date: "2026-11-03T02:00:00Z" })] }))).toContain(
      "on November 2."
    )
  })
})

describe("buildStanding", () => {
  it("has no meter when off", () => {
    expect(buildStanding(input())).toEqual({
      summary: "Vanessa has not given yet. No touchpoints have been logged yet.",
      meter: null,
    })
  })
  it("carries the summary and the meter view", () => {
    const s = buildStanding(input({ meter: meterOf(150, 100, REFERENCE_TOUCHPOINTS, ask()) }))
    expect(s.summary).toBe(buildSummary(input({ meter: meterOf(150, 100, REFERENCE_TOUCHPOINTS, ask()) })))
    expect(s.meter?.countLabel).toBe("100 of 150")
  })
})

describe("buildNotes", () => {
  const base = { timeZone: TZ, today: TODAY }
  it("puts the record note first, then newest first", () => {
    expect(
      buildNotes({
        ...base,
        recordNotes: "  Met at the gala.  ",
        notes: [
          { id: "old", note: "Older", createdAt: "2025-11-04T15:00:00Z" },
          { id: "new", note: " Newer ", createdAt: "2026-11-04T15:00:00Z" },
        ],
      })
    ).toEqual([
      { id: "record", text: "Met at the gala.", sourceLabel: "From the donor record" },
      { id: "new", text: "Newer", sourceLabel: "Added November 4" },
      { id: "old", text: "Older", sourceLabel: "Added November 4, 2025" },
    ])
  })
  it("skips blanks and a blank record note", () => {
    expect(
      buildNotes({
        ...base,
        recordNotes: "   ",
        notes: [{ id: "x", note: "  ", createdAt: "2026-11-04T15:00:00Z" }],
      })
    ).toEqual([])
    expect(buildNotes({ ...base, recordNotes: null, notes: [] })).toEqual([])
  })
})
