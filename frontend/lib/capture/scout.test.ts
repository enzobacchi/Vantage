import { describe, expect, it } from "vitest"

import { cantFindLine, meterLine, moreMatchesLine, giftAmountIn, heardSummary, numberWord, saveBlockedReason, saveButtonLabel, savedSentence } from "./scout"
import type { CaptureCard } from "./types"

function card(key: string, status: "matched" | "choose" | "missing", typed = "Ruth"): CaptureCard {
  return {
    key,
    person:
      status === "matched"
        ? { status, personId: "p", typed }
        : status === "choose"
          ? { status, typed, candidateIds: ["a", "b"], matchCount: 2 }
          : { status, typed },
    planOnly: false,
    kindKey: "coffee",
    happenedOn: "2026-12-06",
    words: "w",
    remember: null,
    followUp: null,
    followUpDroppedPast: false,
    checkIn: null,
    checkInTicked: false,
  }
}
const ready = (n: number) => Array.from({ length: n }, (_, i) => card(`c${i + 1}`, "matched"))
const base = { heardNothing: false, giftMentioned: false, tooMany: false }

describe("numberWord", () => {
  it("spells to ten then uses digits", () => {
    expect(numberWord(1)).toBe("one")
    expect(numberWord(3)).toBe("three")
    expect(numberWord(10)).toBe("ten")
    expect(numberWord(11)).toBe("11")
  })
})

describe("heardSummary", () => {
  it("reads all ready", () => {
    expect(heardSummary({ ...base, cards: ready(1) })).toBe("I heard one touchpoint. It's ready to save.")
    expect(heardSummary({ ...base, cards: ready(2) })).toBe("I heard two touchpoints. Both are ready to save.")
    expect(heardSummary({ ...base, cards: ready(3) })).toBe("I heard three touchpoints. All three are ready to save.")
  })
  it("counts the cards that need an eye", () => {
    const cards = [card("c1", "matched"), card("c2", "choose"), card("c3", "matched")]
    expect(heardSummary({ ...base, cards })).toBe("I heard three touchpoints. One needs your eye.")
    expect(heardSummary({ ...base, cards: [card("c1", "choose"), card("c2", "missing"), card("c3", "matched")] })).toBe(
      "I heard three touchpoints. Two need your eye.",
    )
    expect(heardSummary({ ...base, cards: [card("c1", "missing")] })).toBe("I heard one touchpoint. It needs your eye.")
  })
  it("says when nothing was heard", () => {
    expect(heardSummary({ ...base, cards: [], heardNothing: true })).toBe("I didn't hear a touchpoint in that.")
    expect(heardSummary({ ...base, cards: [] })).toBe("I didn't hear a touchpoint in that.")
  })
  it("adds a sentence for a gift, with the amount when it is known", () => {
    expect(heardSummary({ ...base, cards: ready(1), giftMentioned: true })).toBe(
      "I heard one touchpoint. It's ready to save. Gifts are logged under Giving, so I left the gift out.",
    )
    expect(heardSummary({ ...base, cards: ready(1), giftMentioned: true, giftAmount: 500 })).toBe(
      "I heard one touchpoint. It's ready to save. Gifts are logged under Giving, so I left the $500 out.",
    )
    expect(heardSummary({ ...base, cards: [], giftMentioned: true, giftAmount: 1250 })).toBe(
      "I didn't hear a touchpoint in that. Gifts are logged under Giving, so I left the $1,250 out.",
    )
  })
  it("says when there are too many", () => {
    expect(heardSummary({ ...base, cards: ready(10), tooMany: true })).toBe("That's more than ten touchpoints. Try it in two goes.")
  })
})

describe("giftAmountIn", () => {
  it("returns one clear amount or null", () => {
    expect(giftAmountIn("She pledged $500 today")).toBe(500)
    expect(giftAmountIn("Gave $1,250.50 and later $1,250.50")).toBe(1250.5)
    expect(giftAmountIn("$500 then $200")).toBeNull()
    expect(giftAmountIn("a gift of five hundred")).toBeNull()
  })
})

describe("saveButtonLabel", () => {
  it("names the count", () => {
    expect(saveButtonLabel(1)).toBe("Save this one")
    expect(saveButtonLabel(2)).toBe("Save both")
    expect(saveButtonLabel(3)).toBe("Save all three")
    expect(saveButtonLabel(10)).toBe("Save all ten")
  })
})

describe("saveBlockedReason", () => {
  it("is null when everyone is chosen", () => {
    expect(saveBlockedReason(ready(2), {})).toBeNull()
  })
  it("says which person to choose", () => {
    expect(saveBlockedReason([card("c1", "matched"), card("c2", "choose", "Ruth Miller")], {})).toBe("Choose which Ruth first.")
    expect(saveBlockedReason([card("c1", "missing", "Bob")], {})).toBe("Choose a person first.")
    expect(saveBlockedReason([card("c1", "missing"), card("c2", "choose")], {})).toBe("Choose a person for 2 cards first.")
  })
})

describe("savedSentence", () => {
  it("covers the plain save", () => {
    expect(savedSentence({ count: 1, readyNames: [], followUpDates: [], checkInDone: false })).toBe("Saved one touchpoint.")
    expect(savedSentence({ count: 2, readyNames: [], followUpDates: [], checkInDone: false })).toBe("Saved two touchpoints.")
  })
  it("joins ready, follow-up and check-in clauses", () => {
    expect(savedSentence({ count: 3, readyNames: ["Vanessa Hart"], followUpDates: ["2026-12-19"], checkInDone: false })).toBe(
      "Saved three touchpoints. Vanessa Hart is ready to ask, and a check-in is set for December 19.",
    )
    expect(savedSentence({ count: 2, readyNames: ["A", "B"], followUpDates: [], checkInDone: false })).toBe(
      "Saved two touchpoints. A and B are ready to ask.",
    )
    expect(savedSentence({ count: 2, readyNames: [], followUpDates: ["2026-12-19", "2027-01-02"], checkInDone: false })).toBe(
      "Saved two touchpoints. Two check-ins are set.",
    )
    expect(savedSentence({ count: 1, readyNames: ["Ann"], followUpDates: ["2026-12-19"], checkInDone: true })).toBe(
      "Saved one touchpoint. Ann is ready to ask, a check-in is set for December 19, and today's check-in is marked done.",
    )
    expect(savedSentence({ count: 1, readyNames: [], followUpDates: [], checkInDone: true })).toBe(
      "Saved one touchpoint. Today's check-in is marked done.",
    )
  })
})

describe("cantFindLine", () => {
  it("says it", () => {
    expect(cantFindLine("Bob")).toBe("I can't find Bob.")
  })
})

describe("moreMatchesLine", () => {
  it("says how many are shown of how many, and how to reach the rest", () => {
    expect(moreMatchesLine("Ruth", 5, 100)).toBe(
      "The 5 you were in touch with most recently, of 100 named Ruth. For anyone else, choose Someone else and type their full name.",
    )
  })
  it("is null when everyone is shown", () => {
    expect(moreMatchesLine("Ruth", 2, 2)).toBeNull()
  })
})

describe("meterLine", () => {
  it("counts up while the meter is not full", () => {
    expect(meterLine({ before: 40, after: 70, capacity: 100 })).toBe("was 40, now 70 of 100")
  })
  it("says full instead of a number past the capacity", () => {
    expect(meterLine({ before: 80, after: 110, capacity: 100 })).toBe("was 80 of 100, now full")
    expect(meterLine({ before: 80, after: 100, capacity: 100 })).toBe("was 80 of 100, now full")
  })
  it("says already full when it was full before this touchpoint", () => {
    expect(meterLine({ before: 100, after: 150, capacity: 100 })).toBe("already full")
  })
})

describe("plans in Scout's lines", () => {
  const plan = (key: string, followUp: CaptureCard["followUp"] = { what: "Call", date: "2026-12-07" }): CaptureCard => ({
    ...card(key, "matched"),
    planOnly: true,
    followUp,
  })
  it("counts plans apart from touchpoints", () => {
    const line = (cards: CaptureCard[]) => heardSummary({ cards, heardNothing: false, giftMentioned: false, tooMany: false })
    expect(line([plan("c1")])).toBe("I heard a plan for later. It's ready to save.")
    expect(line([card("c1", "matched"), plan("c2")])).toBe("I heard one touchpoint and a plan for later. Both are ready to save.")
    expect(line([card("c1", "matched"), plan("c2"), plan("c3")])).toBe("I heard one touchpoint and two plans for later. All three are ready to save.")
  })
  it("blocks Save while a plan has no follow-up", () => {
    expect(saveBlockedReason([plan("c1", null)], {})).toBe("Add a follow-up date to the plan, or remove it.")
    expect(saveBlockedReason([plan("c1", null), plan("c2", null)], {})).toBe("Add a follow-up date to each plan, or remove it.")
    expect(saveBlockedReason([plan("c1")], {})).toBeNull()
  })
  it("says what was saved when only plans were saved", () => {
    expect(savedSentence({ count: 0, readyNames: [], followUpDates: ["2026-12-07"], checkInDone: false })).toBe("Saved. A check-in is set for December 7.")
    expect(savedSentence({ count: 1, readyNames: [], followUpDates: ["2026-12-07"], checkInDone: false })).toBe("Saved one touchpoint. A check-in is set for December 7.")
  })
})
