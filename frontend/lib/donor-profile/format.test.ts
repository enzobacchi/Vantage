import { describe, expect, it } from "vitest"

import {
  capitalise,
  countWord,
  fullDate,
  longDate,
  lowerFirst,
  money,
  monthAndYear,
  monthNameOf,
  monthNear,
  plural,
  shortDate,
  withArticle,
  yearOf,
} from "./format"

describe("yearOf", () => {
  it("reads the year", () => expect(yearOf("2025-12-19")).toBe(2025))
})

describe("money", () => {
  it("drops cents for whole dollars", () => {
    expect(money(8640)).toBe("$8,640")
    expect(money(0)).toBe("$0")
  })
  it("keeps cents when present", () => {
    expect(money(12.5)).toBe("$12.50")
    expect(money(1234.56)).toBe("$1,234.56")
  })
})

describe("countWord", () => {
  it("spells out zero to ten", () => {
    expect(countWord(0)).toBe("zero")
    expect(countWord(6)).toBe("six")
    expect(countWord(10)).toBe("ten")
  })
  it("uses digits above ten", () => {
    expect(countWord(11)).toBe("11")
    expect(countWord(1204)).toBe("1,204")
  })
  it("uses digits for non-integers and negatives", () => {
    expect(countWord(2.5)).toBe("2.5")
    expect(countWord(-1)).toBe("-1")
  })
})

describe("capitalise", () => {
  it("raises the first letter only", () => {
    expect(capitalise("coffee or meal")).toBe("Coffee or meal")
    expect(capitalise("")).toBe("")
  })
})

describe("lowerFirst", () => {
  it("lowers a normal first letter", () => expect(lowerFirst("Coffee or meal")).toBe("coffee or meal"))
  it("leaves an acronym alone", () => expect(lowerFirst("DAF lunch")).toBe("DAF lunch"))
  it("handles one letter", () => expect(lowerFirst("A")).toBe("a"))
})

describe("withArticle", () => {
  it("uses a before consonants", () => expect(withArticle("Visit")).toBe("a visit"))
  it("uses an before vowels", () => expect(withArticle("Email")).toBe("an email"))
  it("keeps acronyms", () => expect(withArticle("DAF lunch")).toBe("a DAF lunch"))
})

describe("plural", () => {
  it("singular and plural", () => {
    expect(plural(1, "gift")).toBe("one gift")
    expect(plural(8, "gift")).toBe("eight gifts")
    expect(plural(0, "gift")).toBe("zero gifts")
    expect(plural(12, "touchpoint")).toBe("12 touchpoints")
  })
  it("takes an explicit plural form", () => expect(plural(2, "person", "people")).toBe("two people"))
})

describe("dates", () => {
  const today = "2026-11-20"
  it("shortDate: same year and other year", () => {
    expect(shortDate("2026-11-18", today)).toBe("Nov 18")
    expect(shortDate("2025-12-19", today)).toBe("Dec 19, 2025")
  })
  it("longDate: same year and other year", () => {
    expect(longDate("2026-11-04", today)).toBe("November 4")
    expect(longDate("2025-11-04", today)).toBe("November 4, 2025")
  })
  it("fullDate always has the year", () => expect(fullDate("2026-03-03")).toBe("March 3, 2026"))
  it("monthAndYear", () => expect(monthAndYear("2026-06-15")).toBe("June 2026"))
  it("monthNear", () => {
    expect(monthNear("2026-06-15", today)).toBe("June")
    expect(monthNear("2025-06-15", today)).toBe("June 2025")
  })
  it("monthNameOf", () => {
    expect(monthNameOf(1)).toBe("January")
    expect(monthNameOf(12)).toBe("December")
  })
})
