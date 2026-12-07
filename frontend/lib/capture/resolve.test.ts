import { describe, expect, it } from "vitest"

import { buildNameIndex } from "./names"
import { redactNote } from "./redact"
import { candidateReason, cardMeters, choosePerson, exceedsCardLimit, idsToLoad, orderCandidates, resolveCards } from "./resolve"
import { MAX_CANDIDATES, type CaptureCard, type CapturePerson, type DueCheckIn, type ModelAnswer, type ModelTouchpoint } from "./types"

const TODAY = "2026-12-06"
const KINDS = [
  { key: "coffee", label: "Coffee", baseType: "meeting" },
  { key: "call", label: "Phone call", baseType: "call" },
  { key: "note", label: "Note", baseType: "note" },
]

function person(id: string, name: string, extra: Partial<CapturePerson> = {}): CapturePerson {
  return { id, name, town: null, lastGift: null, lastTouchpointAt: null, ...extra }
}

const DIRECTORY = [
  { id: "v", displayName: "Vanessa Hart" },
  { id: "r1", displayName: "Ruth Miller" },
  { id: "r2", displayName: "Ruth Adams" },
  { id: "b", displayName: "Bob and Sue Smith" },
]
const index = buildNameIndex(DIRECTORY)
const PEOPLE: Record<string, CapturePerson> = {
  v: person("v", "Vanessa Hart", { town: "Franklin" }),
  r1: person("r1", "Ruth Miller", { town: "Springfield", lastTouchpointAt: "2026-11-01T10:00:00Z" }),
  r2: person("r2", "Ruth Adams", { lastTouchpointAt: "2026-12-01T10:00:00Z" }),
  b: person("b", "Bob and Sue Smith"),
}

function tp(over: Partial<ModelTouchpoint> = {}): ModelTouchpoint {
  return {
    people: ["[PERSON_1]"],
    kind: "coffee",
    happened: { phrase: null, date: null },
    words: "Coffee with [PERSON_1]",
    remember: null,
    planOnly: false,
    followUp: null,
    ...over,
  }
}

function run(note: string, touchpoints: ModelTouchpoint[], dueCheckIns: Record<string, DueCheckIn[]> = {}) {
  const { placeholders } = redactNote(note, index)
  const answer: ModelAnswer = { heardNothing: false, giftMentioned: false, touchpoints }
  return resolveCards({ answer, note, placeholders, people: PEOPLE, dueCheckIns, kinds: KINDS, today: TODAY })
}

describe("resolveCards: people", () => {
  it("matches a known person and keys the cards", () => {
    const cards = run("Coffee with Vanessa", [tp()])
    expect(cards).toHaveLength(1)
    expect(cards[0].key).toBe("c1")
    expect(cards[0].person).toEqual({ status: "matched", personId: "v", typed: "Vanessa" })
    expect(cards[0].words).toBe("Coffee with Vanessa")
    expect(cards[0].kindKey).toBe("coffee")
    expect(cards[0].happenedOn).toBe(TODAY)
  })

  it("asks which person when several match, most recent touchpoint first", () => {
    const [card] = run("Coffee with Ruth", [tp()])
    expect(card.person).toEqual({ status: "choose", typed: "Ruth", candidateIds: ["r2", "r1"], matchCount: 2 })
  })

  it("offers at most MAX_CANDIDATES people, the most recently in touch, and says how many matched", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ id: `j${i}`, displayName: `John Doe${String.fromCharCode(97 + i)}` }))
    const people: Record<string, CapturePerson> = {}
    many.forEach((m, i) => {
      people[m.id] = person(m.id, m.displayName, { lastTouchpointAt: i % 2 === 0 ? `2026-11-${String(10 + i).padStart(2, "0")}T10:00:00Z` : null })
    })
    const note = "Coffee with John"
    const { placeholders } = redactNote(note, buildNameIndex(many))
    const answer: ModelAnswer = { heardNothing: false, giftMentioned: false, touchpoints: [tp()] }
    const [card] = resolveCards({ answer, note, placeholders, people, dueCheckIns: {}, kinds: KINDS, today: TODAY })
    expect(card.person.status).toBe("choose")
    if (card.person.status !== "choose") return
    expect(card.person.candidateIds).toHaveLength(MAX_CANDIDATES)
    expect(card.person.candidateIds).toEqual(["j10", "j8", "j6", "j4", "j2"])
    expect(card.person.matchCount).toBe(12)
  })

  it("marks someone missing for plain words, unknown tokens and no people", () => {
    expect(run("Coffee with Bob Jones", [tp({ people: ["Bob Jones"], words: "Coffee with Bob Jones" })])[0].person).toEqual({
      status: "missing",
      typed: "Bob Jones",
    })
    expect(run("Coffee with Vanessa", [tp({ people: ["[PERSON_7]"] })])[0].person).toEqual({ status: "missing", typed: "someone" })
    expect(run("Coffee", [tp({ people: [] })])[0].person).toEqual({ status: "missing", typed: "someone" })
  })

  it("ignores email and phone placeholders as people", () => {
    const cards = run("Emailed vanessa@x.org, met Vanessa", [tp({ people: ["[EMAIL_1]", "[PERSON_1]"], words: "met [PERSON_1]" })])
    expect(cards).toHaveLength(1)
    expect(cards[0].person.status).toBe("matched")
    expect(run("Emailed vanessa@x.org", [tp({ people: ["[EMAIL_1]"] })])[0].person).toEqual({ status: "missing", typed: "someone" })
  })

  it("makes one card per person for one contact, and one card for a couple", () => {
    const two = run("Lunch with Vanessa and Ruth Miller", [tp({ people: ["[PERSON_1]", "[PERSON_2]"], words: "Lunch with [PERSON_1] and [PERSON_2]" })])
    expect(two.map((c) => c.key)).toEqual(["c1", "c2"])
    expect(two.map((c) => c.person.status === "matched" && c.person.personId)).toEqual(["v", "r1"])
    expect(two[0].words).toBe(two[1].words)
    const couple = run("Dinner with Bob and Sue", [tp({ people: ["[PERSON_1]", "[PERSON_2]"], words: "Dinner with [PERSON_1] and [PERSON_2]" })])
    expect(couple.length).toBe(1)
  })

  it("truncates to the maximum number of cards", () => {
    const cards = run("Coffee with Vanessa", Array.from({ length: 13 }, () => tp()))
    expect(cards).toHaveLength(10)
    expect(cards[9].key).toBe("c10")
  })
})

describe("resolveCards: fields", () => {
  it("falls back to the offered kind or note", () => {
    expect(run("Coffee with Vanessa", [tp({ kind: "COFFEE" })])[0].kindKey).toBe("coffee")
    expect(run("Coffee with Vanessa", [tp({ kind: "Phone call" })])[0].kindKey).toBe("call")
    expect(run("Coffee with Vanessa", [tp({ kind: "skydiving" })])[0].kindKey).toBe("note")
  })

  it("uses the sentence of the note when the model's words are not in it", () => {
    const note = "Busy morning. Coffee with Vanessa, she is thinking about year-end. Then lunch."
    const [card] = run(note, [tp({ words: "A lovely coffee with [PERSON_1]" })])
    expect(card.words).toBe("Coffee with Vanessa, she is thinking about year-end.")
  })

  it("uses the first 280 characters when no sentence has the name", () => {
    const note = `${"x".repeat(300)}`
    const [card] = run(note, [tp({ people: ["someone"], words: "nothing like it" })])
    expect(card.words).toBe("x".repeat(280))
  })

  it("accepts words that differ only in case and spacing", () => {
    const [card] = run("Coffee   with Vanessa today", [tp({ words: "coffee with [PERSON_1]" })])
    expect(card.words).toBe("coffee with Vanessa")
  })

  it("restores and cuts remember at a word boundary", () => {
    const long = `${"word ".repeat(80)}end`
    const [card] = run("Coffee with Vanessa", [tp({ remember: `[PERSON_1]'s ${long}` })])
    expect(card.remember?.length).toBeLessThanOrEqual(280)
    expect(card.remember?.startsWith("Vanessa's word")).toBe(true)
    expect(card.remember?.endsWith("word")).toBe(true)
    expect(run("Coffee with Vanessa", [tp({ remember: "   " })])[0].remember).toBeNull()
  })

  it("reads the follow-up with the code first and drops past dates", () => {
    const [ok] = run("Coffee with Vanessa", [
      tp({ followUp: { what: "Call [PERSON_1] about the pledge", phrase: "in two weeks", date: "2030-01-01" } }),
    ])
    expect(ok.followUp).toEqual({ what: "Call Vanessa about the pledge", date: "2026-12-20" })
    expect(ok.followUpDroppedPast).toBe(false)
    const [past] = run("Coffee with Vanessa", [tp({ followUp: { what: "Call", phrase: null, date: "2026-11-01" } })])
    expect(past.followUp).toBeNull()
    expect(past.followUpDroppedPast).toBe(true)
    const [none] = run("Coffee with Vanessa", [tp({ followUp: { what: "Call", phrase: "whenever", date: null } })])
    expect(none.followUp).toBeNull()
    expect(none.followUpDroppedPast).toBe(false)
    const [long] = run("Coffee with Vanessa", [tp({ followUp: { what: "w ".repeat(150), phrase: "tomorrow", date: null } })])
    expect(long.followUp?.what.length).toBeLessThanOrEqual(200)
  })

  it("reads when it happened", () => {
    expect(run("Coffee with Vanessa yesterday", [tp({ happened: { phrase: "yesterday", date: null } })])[0].happenedOn).toBe("2026-12-05")
  })
})

describe("resolveCards: a sentence of detail joins its contact", () => {
  // What the real model answered on 2026-12-06 for the dinner note.
  const note = "Had dinner with Vanessa Hart. Vanessa asked about the matching gift. Remind me to send the brochure Friday."
  const dinner = tp({ people: ["[PERSON_1]"], kind: "coffee", words: "Had dinner with [PERSON_1]." })
  const detail = tp({
    people: ["[PERSON_2]"],
    kind: "note",
    words: "[PERSON_2] asked about the matching gift.",
    followUp: { what: "Send the brochure", phrase: "Friday", date: null },
  })

  it("adds the detail's words and follow-up to the earlier touchpoint for the same person", () => {
    const cards = run(note, [dinner, detail])
    expect(cards).toHaveLength(1)
    expect(cards[0].kindKey).toBe("coffee")
    expect(cards[0].words).toBe("Had dinner with Vanessa Hart. Vanessa asked about the matching gift.")
    expect(cards[0].followUp).toEqual({ what: "Send the brochure", date: "2026-12-11" })
  })

  it("keeps a note about someone not in an earlier touchpoint, and one with a time of its own", () => {
    expect(run("Called Ruth. Vanessa asked about the gala.", [tp({ people: ["[PERSON_1]"], kind: "call" }), tp({ people: ["[PERSON_2]"], kind: "note" })])).toHaveLength(2)
    const timed = tp({ people: ["[PERSON_2]"], kind: "note", happened: { phrase: "yesterday", date: null } })
    expect(run(note, [dinner, timed])).toHaveLength(2)
  })

  it("never folds a plan, or into a plan", () => {
    const plan = tp({ people: ["[PERSON_1]"], kind: "note", planOnly: true, followUp: { what: "Call", phrase: "tomorrow", date: null } })
    expect(run("Will call Vanessa tomorrow. Vanessa asked about the gala.", [plan, tp({ people: ["[PERSON_2]"], kind: "note" })])).toHaveLength(2)
  })
})

describe("resolveCards: plans", () => {
  const due: DueCheckIn = { interactionId: "i1", subject: "Call about the pledge", dueDate: TODAY }
  const planTp = tp({
    planOnly: true,
    kind: "note",
    words: "Will call [PERSON_1] tomorrow about the pledge",
    remember: "should be dropped",
    followUp: { what: "Call about the pledge", phrase: "tomorrow", date: null },
  })

  it("makes a follow-up-only card: no detail, no check-in, the follow-up kept", () => {
    const [card] = run("Will call Vanessa tomorrow about the pledge", [planTp], { v: [due] })
    expect(card.planOnly).toBe(true)
    expect(card.remember).toBeNull()
    expect(card.checkIn).toBeNull()
    expect(card.checkInTicked).toBe(false)
    expect(card.followUp).toEqual({ what: "Call about the pledge", date: "2026-12-07" })
  })

  it("never offers a check-in on a plan, even when its person is chosen later", () => {
    const [card] = run("Will call Vanessa tomorrow about the pledge", [planTp])
    expect(choosePerson(card, "v", { v: [due] }).checkIn).toBeNull()
  })

  it("shows no meter for a plan", () => {
    const [card] = run("Will call Vanessa tomorrow about the pledge", [planTp])
    expect(cardMeters([card], { v: { fill: 10, capacity: 100 } }, () => 50)[card.key]).toBeNull()
  })

  it("reads a date phrase with a hidden name put back first (\"in May\" with a donor named May)", () => {
    const people = [{ id: "m", displayName: "May Okafor" }]
    const note = "Coffee with Vanessa. Follow up in May"
    const { placeholders } = redactNote(note, buildNameIndex([...people, { id: "v", displayName: "Vanessa Hart" }]))
    const may = placeholders.find((p) => p.typed === "May")?.token as string
    const vanessa = placeholders.find((p) => p.typed === "Vanessa")?.token as string
    const answer: ModelAnswer = {
      heardNothing: false,
      giftMentioned: false,
      touchpoints: [tp({ people: [vanessa], followUp: { what: "Follow up", phrase: `in ${may}`, date: null } })],
    }
    const [card] = resolveCards({ answer, note, placeholders, people: PEOPLE, dueCheckIns: {}, kinds: KINDS, today: TODAY })
    expect(card.followUp).toEqual({ what: "Follow up", date: "2027-05-01" })
  })
})

describe("resolveCards: check-ins", () => {
  const due: DueCheckIn = { interactionId: "i1", subject: "Call about the pledge", dueDate: TODAY }
  it("ticks the single due check-in of a matched person", () => {
    const [card] = run("Coffee with Vanessa", [tp()], { v: [due] })
    expect(card.checkIn).toEqual(due)
    expect(card.checkInTicked).toBe(true)
  })
  it("does not tick when there are two, or when the person is not chosen", () => {
    expect(run("Coffee with Vanessa", [tp()], { v: [due, { ...due, interactionId: "i2" }] })[0].checkIn).toBeNull()
    expect(run("Coffee with Ruth", [tp()], { r1: [due] })[0].checkIn).toBeNull()
  })
  it("gives the check-in to the first card of a person only", () => {
    const cards = run("Coffee with Vanessa. Called Vanessa.", [tp(), tp({ kind: "call" })], { v: [due] })
    expect(cards[0].checkIn).toEqual(due)
    expect(cards[1].checkIn).toBeNull()
    expect(cards[1].checkInTicked).toBe(false)
  })
})

describe("choosePerson", () => {
  it("matches the card to the chosen person and recomputes the check-in", () => {
    const [card] = run("Coffee with Ruth", [tp()])
    const due: DueCheckIn = { interactionId: "i9", subject: "x", dueDate: TODAY }
    const chosen = choosePerson(card, "r1", { r1: [due] })
    expect(chosen.person).toEqual({ status: "matched", personId: "r1", typed: "Ruth" })
    expect(chosen.checkIn).toEqual(due)
    expect(chosen.checkInTicked).toBe(true)
    expect(choosePerson(card, "r2", {}).checkIn).toBeNull()
    expect(card.person.status).toBe("choose")
  })
})

describe("orderCandidates", () => {
  it("puts the most recent touchpoint first, nulls last, then by name", () => {
    const people = {
      a: person("a", "Zed", { lastTouchpointAt: null }),
      b: person("b", "Ann", { lastTouchpointAt: null }),
      c: person("c", "Cy", { lastTouchpointAt: "2026-01-01T00:00:00Z" }),
      d: person("d", "Di", { lastTouchpointAt: "2026-06-01T00:00:00Z" }),
    }
    expect(orderCandidates(["a", "b", "c", "d"], people)).toEqual(["d", "c", "b", "a"])
  })
})

describe("candidateReason", () => {
  const due: DueCheckIn = { interactionId: "i", subject: "s", dueDate: TODAY }
  it("joins town, last gift and check-in", () => {
    const p = person("x", "X", { town: "Springfield", lastGift: { amount: 250, date: "2026-10-15" } })
    expect(candidateReason(p, [due], TODAY)).toBe("Springfield · last gave $250 in October · check-in due today")
  })
  it("adds the year for an earlier year, and thousands separators", () => {
    const p = person("x", "X", { lastGift: { amount: 12500.4, date: "2025-10-15" } })
    expect(candidateReason(p, [], TODAY)).toBe("last gave $12,500 in October 2025")
  })
  it("says overdue and ignores several check-ins", () => {
    const p = person("x", "X", { town: "Ames" })
    expect(candidateReason(p, [{ ...due, dueDate: "2026-12-01" }], TODAY)).toBe("Ames · check-in overdue")
    expect(candidateReason(p, [due, { ...due, interactionId: "j" }], TODAY)).toBe("Ames")
  })
  it("has words for nothing", () => {
    expect(candidateReason(person("x", "X"), [], TODAY)).toBe("No gifts or touchpoints yet")
  })
})

describe("cardMeters", () => {
  const card = (key: string, personId: string | null, kindKey = "coffee"): CaptureCard => ({
    key,
    person: personId ? { status: "matched", personId, typed: "x" } : { status: "missing", typed: "x" },
    planOnly: false,
    kindKey,
    happenedOn: TODAY,
    words: "w",
    remember: null,
    followUp: null,
    followUpDroppedPast: false,
    checkIn: null,
    checkInTicked: false,
  })
  const points = (k: string) => (k === "coffee" ? 50 : 10)

  it("runs totals per person in card order", () => {
    const result = cardMeters([card("c1", "v"), card("c2", "v", "call"), card("c3", "r1")], { v: { fill: 80, capacity: 150 }, r1: { fill: 0, capacity: 100 } }, points)
    expect(result.c1).toEqual({ before: 80, after: 130, capacity: 150, filled: false })
    expect(result.c2).toEqual({ before: 130, after: 140, capacity: 150, filled: false })
    expect(result.c3).toEqual({ before: 0, after: 50, capacity: 100, filled: false })
  })
  it("marks the card that fills the meter, once", () => {
    const result = cardMeters([card("c1", "v"), card("c2", "v")], { v: { fill: 100, capacity: 150 } }, points)
    expect(result.c1).toEqual({ before: 100, after: 150, capacity: 150, filled: true })
    expect(result.c2?.filled).toBe(false)
  })
  it("is null for unmatched cards, people without a meter and when meters are off", () => {
    const m = cardMeters([card("c1", null), card("c2", "zz")], { v: { fill: 0, capacity: 10 } }, points)
    expect(m).toEqual({ c1: null, c2: null })
    expect(cardMeters([card("c1", "v")], null, points)).toEqual({ c1: null })
  })
  it("in 'chosen' mode, gives a meter only to the people who have one", () => {
    // donor_meter_fills leaves out untracked donors in 'chosen' mode, so they are absent from the map.
    const m = cardMeters([card("c1", "v"), card("c2", "r1"), card("c3", "v", "call")], { v: { fill: 100, capacity: 150 } }, points)
    expect(m.c1).toEqual({ before: 100, after: 150, capacity: 150, filled: true })
    expect(m.c2).toBeNull()
    expect(m.c3).toEqual({ before: 150, after: 160, capacity: 150, filled: false })
  })
})

describe("exceedsCardLimit", () => {
  it("counts cards, not touchpoints: six two-person touchpoints are twelve cards", () => {
    const { placeholders } = redactNote("Vanessa Hart and Ruth Miller", index)
    const answer: ModelAnswer = {
      heardNothing: false,
      giftMentioned: false,
      touchpoints: Array.from({ length: 6 }, () => tp({ people: ["[PERSON_1]", "[PERSON_2]"] })),
    }
    const args = { answer, note: "Vanessa Hart and Ruth Miller", placeholders, people: PEOPLE, dueCheckIns: {}, kinds: KINDS, today: TODAY }
    expect(exceedsCardLimit(args)).toBe(true)
    expect(resolveCards(args)).toHaveLength(10)
  })
})


describe("idsToLoad", () => {
  const names = new Map(Array.from({ length: 8 }, (_, i) => [`p${i}`, `Ruth ${String.fromCharCode(72 - i)}`] as const))
  it("keeps every id of a small group, and the most recently in touch of a big one, in resolve's order", () => {
    const big = Array.from({ length: 8 }, (_, i) => `p${i}`)
    const lastTouch = { p1: "2026-11-01", p3: "2026-12-01", p5: "2026-10-01" }
    const ids = idsToLoad([["v"], ["a", "b"], big], names, lastTouch)
    // p3, p1, p5 by date; then the rest by name (p7 "Ruth A", p6 "Ruth B").
    expect(ids).toEqual(["v", "a", "b", "p3", "p1", "p5", "p7", "p6"])
  })
  it("lists an id once when two groups share it", () => {
    expect(idsToLoad([["a", "b"], ["b", "c"]], names, {})).toEqual(["a", "b", "c"])
  })
})
