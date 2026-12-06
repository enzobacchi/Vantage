import { describe, expect, it } from "vitest"

import { firstWord } from "./which-person"

describe("firstWord", () => {
  it("gives the first word of a name", () => {
    expect(firstWord("Ruth Lee")).toBe("Ruth")
  })
  it("skips articles and titles, with or without a full stop", () => {
    expect(firstWord("the Smiths")).toBe("Smiths")
    expect(firstWord("Dr. Ruth Lee")).toBe("Ruth")
    expect(firstWord("Pastor Dan")).toBe("Dan")
  })
  it("keeps the word when nothing else is there", () => {
    expect(firstWord("Dr.")).toBe("Dr.")
    expect(firstWord("  ")).toBe("")
  })
})
