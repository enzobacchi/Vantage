import { describe, expect, it } from "vitest"

import { COMMON_WORD_NAMES, ORGANISATION_WORDS, SHORT_WORDS, TITLES, fold, foldWithMap } from "./name-words"

describe("fold", () => {
  it("lower-cases and removes accents and invisible characters", () => {
    expect(fold("José Núñez")).toBe("jose nunez")
    expect(fold("Zo​e")).toBe("zoe")
    expect(fold("Søren")).toBe("soren")
  })
})

describe("foldWithMap", () => {
  it("maps each folded character back to the original span", () => {
    const { folded, starts, ends } = foldWithMap("Núñez ß")
    expect(folded).toBe("nunez ss")
    expect(starts).toHaveLength(folded.length)
    expect("Núñez ß".slice(starts[0], ends[0])).toBe("N")
    expect("Núñez ß".slice(starts[1], ends[1])).toBe("ú")
    // Both letters of "ss" point at the one original character.
    expect("Núñez ß".slice(starts[6], ends[7])).toBe("ß")
  })
})

describe("word lists", () => {
  it("are folded lower case", () => {
    for (const w of [...COMMON_WORD_NAMES, ...TITLES, ...SHORT_WORDS, ...ORGANISATION_WORDS]) {
      expect(w).toBe(fold(w))
    }
  })
  it("hold the ordinary-word names and titles", () => {
    for (const w of ["will", "may", "grace", "hope", "mark", "hall", "rose"]) expect(COMMON_WORD_NAMES.has(w)).toBe(true)
    expect(COMMON_WORD_NAMES.has("vanessa")).toBe(false)
    expect(COMMON_WORD_NAMES.has("moore")).toBe(false)
    expect(COMMON_WORD_NAMES.size).toBeGreaterThan(150)
    expect(TITLES.has("pastor")).toBe(true)
    expect(ORGANISATION_WORDS.has("church")).toBe(true)
  })
})
