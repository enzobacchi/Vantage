import { describe, expect, it } from "vitest"

import { buildNameIndex } from "./names"
import { answerSchema, buildSystemPrompt, buildUserPrompt } from "./prompt"
import { readerInputContainsNames, redactNote } from "./redact"

const KINDS = [
  { key: "coffee", label: "Coffee" },
  { key: "call", label: "Phone call" },
  { key: "note", label: "Note" },
]

describe("answerSchema", () => {
  it("accepts a full answer and trims strings", () => {
    const parsed = answerSchema.parse({
      heardNothing: false,
      giftMentioned: true,
      touchpoints: [
        {
          people: [" [PERSON_1] "],
          kind: " coffee ",
          happened: { phrase: "yesterday", date: "2026-12-05" },
          words: " Coffee with [PERSON_1] ",
          remember: "Dog is sick",
          followUp: { what: "Call about the pledge", phrase: "in two weeks", date: "2026-12-20" },
        },
      ],
    })
    expect(parsed.touchpoints[0].kind).toBe("coffee")
    expect(parsed.touchpoints[0].people).toEqual(["[PERSON_1]"])
    expect(parsed.touchpoints[0].words).toBe("Coffee with [PERSON_1]")
  })

  it("fills the optional parts", () => {
    const parsed = answerSchema.parse({ touchpoints: [{ people: [], kind: "note", words: "Hi" }] })
    expect(parsed.heardNothing).toBe(false)
    expect(parsed.giftMentioned).toBe(false)
    expect(parsed.touchpoints[0].remember).toBeNull()
    expect(parsed.touchpoints[0].followUp).toBeNull()
    expect(parsed.touchpoints[0].happened).toEqual({ phrase: null, date: null })
    expect(answerSchema.parse({}).touchpoints).toEqual([])
  })

  it("rejects the wrong shape and over-long fields", () => {
    const tp = { people: ["[PERSON_1]"], kind: "note", words: "x" }
    expect(answerSchema.safeParse({ touchpoints: "no" }).success).toBe(false)
    expect(answerSchema.safeParse({ touchpoints: Array(21).fill(tp) }).success).toBe(false)
    expect(answerSchema.safeParse({ touchpoints: Array(20).fill(tp) }).success).toBe(true)
    expect(answerSchema.safeParse({ touchpoints: [{ ...tp, people: Array(7).fill("a") }] }).success).toBe(false)
    expect(answerSchema.safeParse({ touchpoints: [{ ...tp, kind: "k".repeat(61) }] }).success).toBe(false)
    expect(answerSchema.safeParse({ touchpoints: [{ ...tp, words: "w".repeat(2001) }] }).success).toBe(false)
    expect(answerSchema.safeParse({ touchpoints: [{ ...tp, remember: "r".repeat(501) }] }).success).toBe(false)
    expect(
      answerSchema.safeParse({ touchpoints: [{ ...tp, followUp: { what: "w".repeat(301), phrase: null, date: null } }] }).success,
    ).toBe(false)
  })
})

describe("prompts", () => {
  it("lists the kinds and the rules", () => {
    const system = buildSystemPrompt(KINDS)
    for (const k of KINDS) {
      expect(system).toContain(k.key)
      expect(system).toContain(k.label)
    }
    for (const word of ["[PERSON_1]", "placeholder", "giftMentioned", "heardNothing", "followUp", "remember", "words"]) {
      expect(system).toContain(word)
    }
  })

  it("puts today and the note in the user message", () => {
    const user = buildUserPrompt({ redactedNote: "Coffee with [PERSON_1]", today: "2026-12-06", weekday: "Sunday" })
    expect(user).toBe("Today is Sunday, 2026-12-06.\n\nNote:\n<<<\nCoffee with [PERSON_1]\n>>>")
  })

  it("never contains a donor name", () => {
    const people = [
      { id: "1", displayName: "Vanessa Hart" },
      { id: "2", displayName: "Bob and Sue Smith" },
      { id: "3", displayName: "Grace Community Church" },
    ]
    const note = "Coffee with Vanessa Hart, then dinner with Bob and Sue Smith. Grace Community Church called."
    const { redacted } = redactNote(note, buildNameIndex(people))
    const all = `${buildSystemPrompt(KINDS)}\n${buildUserPrompt({ redactedNote: redacted, today: "2026-12-06", weekday: "Sunday" })}`
    expect(readerInputContainsNames(all, people)).toEqual([])
  })
})

describe("buildUserPrompt: maybe-words", () => {
  it("lists placeholders that may be an everyday word, and nothing else", () => {
    const user = buildUserPrompt({ redactedNote: "[PERSON_1] call Dan", today: "2026-12-06", weekday: "Sunday", maybeWords: ["[PERSON_1]", "not a token"] })
    expect(user).toContain("May be an everyday word, not a person: [PERSON_1]")
    expect(user).not.toContain("not a token")
    expect(buildUserPrompt({ redactedNote: "x", today: "2026-12-06", weekday: "Sunday" })).not.toContain("everyday word")
  })
})
