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
      "whose birthday is this month",
      "Give me the top five",
      "tell me about the Smiths",
      "where is Ruth",
      "Which donors are lapsed",
      "Why did giving drop",
      "How many donors gave",
      "\"Who is next\"",
    ]) {
      expect(isQuestion(t), t).toBe(true)
    }
  })

  it("is true for words that often start a note only with a question mark", () => {
    expect(isQuestion("Did Bob give?")).toBe(true)
    expect(isQuestion("When did Bob last give?")).toBe(true)
  })

  it("is false for notes", () => {
    for (const t of [
      "Coffee with Vanessa",
      "Call with Sam about who to ask",
      "Will call Dan tomorrow",
      "Gave Ruth a ride",
      "Did coffee with Ruth",
      "did a call with Bob, he is in",
      "Is giving in March",
      "Can't make Friday, moved to Monday",
      "When I saw Dan he asked about the gala",
      "Does a walk every Sunday with Sue",
      "Should call Sue next week",
      "Visited the Smiths. Told me about how they met.",
      "",
      "   ",
    ]) {
      expect(isQuestion(t), t).toBe(false)
    }
  })
})
