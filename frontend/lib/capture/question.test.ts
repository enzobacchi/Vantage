import { describe, expect, it } from "vitest"

import { isQuestion } from "./question"

describe("isQuestion", () => {
  it("is true for a trailing question mark", () => {
    expect(isQuestion("Coffee with Vanessa?")).toBe(true)
    expect(isQuestion("  anything at all ?  ")).toBe(true)
  })

  it("is true for a leading question word", () => {
    for (const t of [
      "Who gave the most this year",
      "what happened with Ruth",
      "Show me donors in Ohio",
      "list lapsed donors",
      "find the Smiths",
      "Is Vanessa ready",
      "are there any overdue pledges",
      "Did Bob give",
      "Does Sue have a meter",
      "do I have check-ins",
      "Can you list gifts",
      "could you show it",
      "Should I call",
      "would it help",
      "whose birthday is this month",
      "Give me the top five",
      "tell me about the Smiths",
      "where is Ruth",
      "When did Bob last give",
      "Which donors are lapsed",
      "Why did giving drop",
      "How many donors gave",
      "\"Who is next\"",
    ]) {
      expect(isQuestion(t), t).toBe(true)
    }
  })

  it("is false for notes", () => {
    for (const t of [
      "Coffee with Vanessa",
      "Call with Sam about who to ask",
      "Will call Dan tomorrow",
      "Gave Ruth a ride",
      "Visited the Smiths. Told me about how they met.",
      "",
      "   ",
    ]) {
      expect(isQuestion(t), t).toBe(false)
    }
  })
})
