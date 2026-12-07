import { randomUUID } from "node:crypto"

import { describe, expect, it } from "vitest"

import { parseSaveInput, parseUndoInput, toSaveCards } from "./save"
import type { CaptureCard } from "./types"

const TODAY = "2026-12-06"

function card(over: Record<string, unknown> = {}) {
  return {
    key: "c1",
    personId: randomUUID(),
    kindKey: "coffee",
    happenedOn: TODAY,
    words: "Coffee with Vanessa",
    remember: null,
    followUp: null,
    checkInId: null,
    planOnly: false,
    ...over,
  }
}
function input(cards: unknown[], over: Record<string, unknown> = {}) {
  return { saveId: randomUUID(), timeZone: "America/Chicago", cards, ...over }
}

describe("parseSaveInput", () => {
  it("accepts a good save and trims words", () => {
    const raw = input([card({ words: "  Coffee  " })])
    const parsed = parseSaveInput(raw, TODAY)
    expect(parsed?.cards[0].words).toBe("Coffee")
    expect(parsed?.timeZone).toBe("America/Chicago")
  })

  it("accepts a plan that carries only its follow-up", () => {
    const parsed = parseSaveInput(input([card({ planOnly: true, followUp: { what: "Call", date: "2026-12-19" } })]), TODAY)
    expect(parsed?.cards[0].planOnly).toBe(true)
  })

  it("accepts a follow-up, a remember and a check-in", () => {
    const id = randomUUID()
    const parsed = parseSaveInput(
      input([card({ remember: "Dog is sick", followUp: { what: "Call", date: "2026-12-19" }, checkInId: id })]),
      TODAY,
    )
    expect(parsed?.cards[0].checkInId).toBe(id)
  })

  it.each([
    ["not an object", "nope"],
    ["no cards", input([])],
    ["too many cards", input(Array.from({ length: 11 }, (_, i) => card({ key: `c${i + 1}` })))],
    ["bad saveId", input([card()], { saveId: "x" })],
    ["long time zone", input([card()], { timeZone: "x".repeat(65) })],
    ["bad key", input([card({ key: "card1" })])],
    ["bad person id", input([card({ personId: "p1" })])],
    ["empty kind", input([card({ kindKey: "" })])],
    ["long kind", input([card({ kindKey: "k".repeat(61) })])],
    ["future happenedOn", input([card({ happenedOn: "2026-12-07" })])],
    ["impossible happenedOn", input([card({ happenedOn: "2026-02-30" })])],
    ["too old happenedOn", input([card({ happenedOn: "2026-09-06" })])],
    ["empty words", input([card({ words: "   " })])],
    ["long words", input([card({ words: "w".repeat(2001) })])],
    ["empty remember", input([card({ remember: "" })])],
    ["plan with no follow-up", input([card({ planOnly: true })])],
    ["plan with a remember", input([card({ planOnly: true, remember: "Dog", followUp: { what: "Call", date: "2026-12-19" } })])],
    ["plan with a check-in", input([card({ planOnly: true, checkInId: randomUUID(), followUp: { what: "Call", date: "2026-12-19" } })])],
    ["no planOnly", input([card({ planOnly: undefined })])],
    ["long remember", input([card({ remember: "r".repeat(281) })])],
    ["empty follow-up what", input([card({ followUp: { what: "", date: "2026-12-19" } })])],
    ["long follow-up what", input([card({ followUp: { what: "w".repeat(201), date: "2026-12-19" } })])],
    ["past follow-up", input([card({ followUp: { what: "x", date: "2026-12-05" } })])],
    ["far follow-up", input([card({ followUp: { what: "x", date: "2028-12-06" } })])],
    ["bad check-in id", input([card({ checkInId: "i1" })])],
  ])("refuses %s", (_name, raw) => {
    expect(parseSaveInput(raw, TODAY)).toBeNull()
  })

  it("accepts the edges", () => {
    expect(parseSaveInput(input([card({ happenedOn: "2026-09-07" })]), TODAY)).not.toBeNull()
    expect(parseSaveInput(input([card({ followUp: { what: "x", date: TODAY } })]), TODAY)).not.toBeNull()
    expect(parseSaveInput(input([card({ followUp: { what: "x", date: "2028-12-05" } })]), TODAY)).not.toBeNull()
    expect(parseSaveInput(input(Array.from({ length: 10 }, (_, i) => card({ key: `c${i + 1}` }))), TODAY)).not.toBeNull()
  })

  it("refuses repeated keys and a check-in on two cards", () => {
    expect(parseSaveInput(input([card(), card()]), TODAY)).toBeNull()
    const same = randomUUID()
    expect(parseSaveInput(input([card({ checkInId: same }), card({ key: "c2", checkInId: same })]), TODAY)).toBeNull()
  })
})

describe("parseUndoInput", () => {
  const written = (over: Record<string, unknown> = {}) => ({
    key: "c1",
    touchpointId: randomUUID(),
    touchpointCreatedAt: "2026-12-06T15:04:05.123Z",
    noteId: null,
    followUpId: randomUUID(),
    checkInId: null,
    ...over,
  })
  it("accepts what a save wrote", () => {
    const saveId = randomUUID()
    expect(parseUndoInput({ saveId, written: [written(), written({ key: "c2", noteId: randomUUID() })] })?.saveId).toBe(saveId)
    const plan = written({ key: "c3", touchpointId: null, followUpId: randomUUID(), noteId: null, checkInId: null })
    expect(parseUndoInput({ saveId, written: [plan] })?.written[0].touchpointId).toBeNull()
  })
  it.each([
    ["no saveId", { written: [written()] }],
    ["empty written", { saveId: randomUUID(), written: [] }],
    ["too many", { saveId: randomUUID(), written: Array.from({ length: 11 }, () => written()) }],
    ["bad id", { saveId: randomUUID(), written: [written({ touchpointId: "t" })] }],
    ["bad stamp", { saveId: randomUUID(), written: [written({ touchpointCreatedAt: "yesterday" })] }],
    ["bad note id", { saveId: randomUUID(), written: [written({ noteId: "n" })] }],
    ["not an object", 7],
    ["plan with no follow-up", { saveId: randomUUID(), written: [written({ touchpointId: null, followUpId: null })] }],
    ["plan with a note", { saveId: randomUUID(), written: [written({ touchpointId: null, followUpId: randomUUID(), noteId: randomUUID() })] }],
    ["plan with a check-in", { saveId: randomUUID(), written: [written({ touchpointId: null, followUpId: randomUUID(), checkInId: randomUUID() })] }],
  ])("refuses %s", (_name, raw) => {
    expect(parseUndoInput(raw)).toBeNull()
  })
})

describe("toSaveCards", () => {
  const base: CaptureCard = {
    key: "c1",
    person: { status: "matched", personId: "p1", typed: "Vanessa" },
    planOnly: false,
    kindKey: "coffee",
    happenedOn: TODAY,
    words: "Coffee",
    remember: "Dog is sick",
    followUp: { what: "Call", date: "2026-12-19" },
    followUpDroppedPast: false,
    checkIn: { interactionId: "i1", subject: "s", dueDate: TODAY },
    checkInTicked: true,
  }
  it("maps matched cards and sends the ticked check-in", () => {
    expect(toSaveCards([base])).toEqual([
      {
        key: "c1",
        personId: "p1",
        planOnly: false,
        kindKey: "coffee",
        happenedOn: TODAY,
        words: "Coffee",
        remember: "Dog is sick",
        followUp: { what: "Call", date: "2026-12-19" },
        checkInId: "i1",
      },
    ])
    expect(toSaveCards([{ ...base, checkInTicked: false }])?.[0].checkInId).toBeNull()
  })
  it("sends a plan with its follow-up only, never a remember or a check-in", () => {
    const [plan] = toSaveCards([{ ...base, planOnly: true }]) ?? []
    expect(plan).toMatchObject({ planOnly: true, remember: null, checkInId: null, followUp: { what: "Call", date: "2026-12-19" } })
  })
  it("is null when any card has no person yet", () => {
    expect(toSaveCards([base, { ...base, key: "c2", person: { status: "choose", typed: "Ruth", candidateIds: ["a"], matchCount: 1 } }])).toBeNull()
    expect(toSaveCards([{ ...base, person: { status: "missing", typed: "Bob" } }])).toBeNull()
  })
})
