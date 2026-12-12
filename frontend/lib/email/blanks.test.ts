import { describe, expect, it } from "vitest"

import {
  BLANKS,
  blankDate,
  blankToken,
  checkBlanks,
  fillBlanks,
  needsBlank,
  unknownBlankSentence,
  unknownBlanks,
} from "./blanks"

const VALUES = { donor_name: "Maria Lopez", org_name: "Sample Outreach", date: "December 11, 2026" }

describe("fillBlanks", () => {
  it("fills the three blanks Vantage knows", () => {
    expect(fillBlanks("Dear {{donor_name}}, from {{org_name}} on {{date}}.", VALUES)).toBe(
      "Dear Maria Lopez, from Sample Outreach on December 11, 2026.",
    )
  })

  it("fills a blank every time it appears", () => {
    expect(fillBlanks("{{donor_name}} {{donor_name}}", VALUES)).toBe("Maria Lopez Maria Lopez")
  })

  it("allows spaces and capitals inside the braces", () => {
    expect(fillBlanks("Hi {{ donor_name }} / {{Org_Name}}", VALUES)).toBe("Hi Maria Lopez / Sample Outreach")
  })

  it("leaves a blank it does not know as typed", () => {
    expect(fillBlanks("Hi {{donor_nam}}", VALUES)).toBe("Hi {{donor_nam}}")
  })

  it("puts a value in as it is, even when it looks like a pattern or a blank", () => {
    expect(fillBlanks("Hi {{donor_name}}", { ...VALUES, donor_name: "A$&B $1 {{date}}" })).toBe(
      "Hi A$&B $1 {{date}}",
    )
  })

  it("leaves text with no blanks alone", () => {
    expect(fillBlanks("Thank you {so} much.", VALUES)).toBe("Thank you {so} much.")
  })
})

describe("unknownBlanks", () => {
  it("finds nothing when every blank is known", () => {
    expect(unknownBlanks("{{donor_name}}", "{{ org_name }} {{DATE}}")).toEqual([])
  })

  it("names a misspelt blank as it was typed", () => {
    expect(unknownBlanks("Thanks", "Dear {{donor_nam}},")).toEqual(["{{donor_nam}}"])
  })

  it("lists each unknown blank once, in the order found, across subject and message", () => {
    expect(unknownBlanks("{{year}} for {{donor_name}}", "{{total_giving}} in {{ year }} {{year}}")).toEqual([
      "{{year}}",
      "{{total_giving}}",
    ])
  })

  it("treats empty braces as an unknown blank", () => {
    expect(unknownBlanks("Hi {{}}")).toEqual(["{{}}"])
  })

  it("catches a blank with a brace missing", () => {
    expect(unknownBlanks("Dear {{donor_name},")).toEqual(["{{donor_name}"])
    expect(unknownBlanks("Dear {donor_name}},")).toEqual(["{donor_name}}"])
    expect(unknownBlanks("Dear {{donor_name")).toEqual(["{{donor_name"])
  })

  it("is not fooled by single braces", () => {
    expect(unknownBlanks("Use {this} and that.")).toEqual([])
  })

  it("names each broken blank once, with a bare pair of braces too", () => {
    expect(unknownBlanks("Dear { donor_name }}, {{date")).toEqual(["{ donor_name }}", "{{date"])
    expect(unknownBlanks("this and }} then {{ date")).toEqual(["and }}", "{{ date"])
    expect(unknownBlanks("{{ date and }}")).toEqual(["{{date and}}"])
    expect(unknownBlanks("- }} - }}")).toEqual(["}}"])
    expect(unknownBlanks("a }} b }}")).toEqual(["a }}", "b }}"])
    expect(unknownBlanks("{{{donor_name}}}")).toEqual([])
  })

  it("reads a very long text once, whatever is in it", () => {
    const started = Date.now()
    expect(unknownBlanks("a".repeat(400_000))).toEqual([])
    expect(unknownBlanks(" ".repeat(400_000) + "-")).toEqual([])
    expect(unknownBlanks("{{".repeat(100_000))).toEqual(["{{"])
    expect(unknownBlanks("a ".repeat(200_000) + "}}")).toEqual(["a }}"])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})

describe("checkBlanks", () => {
  it("passes text whose blanks are all known", () => {
    expect(checkBlanks("Hello {{donor_name}}", "From {{org_name}}")).toEqual({ ok: true })
  })

  it("refuses with the blanks and the sentence to show", () => {
    expect(checkBlanks("Hello", "Dear {{donor_nam}}")).toEqual({
      ok: false,
      blanks: ["{{donor_nam}}"],
      sentence: "This email has a blank Vantage doesn't know: {{donor_nam}}.",
    })
  })
})

describe("unknownBlankSentence", () => {
  it("says one blank", () => {
    expect(unknownBlankSentence(["{{donor_nam}}"])).toBe(
      "This email has a blank Vantage doesn't know: {{donor_nam}}.",
    )
  })

  it("says two blanks", () => {
    expect(unknownBlankSentence(["{{a}}", "{{b}}"])).toBe(
      "This email has blanks Vantage doesn't know: {{a}} and {{b}}.",
    )
  })

  it("says three or more blanks", () => {
    expect(unknownBlankSentence(["{{a}}", "{{b}}", "{{c}}"])).toBe(
      "This email has blanks Vantage doesn't know: {{a}}, {{b}} and {{c}}.",
    )
  })

  it("can name a template", () => {
    expect(unknownBlankSentence(["{{a}}"], "template")).toBe(
      "This template has a blank Vantage doesn't know: {{a}}.",
    )
  })
})

describe("needsBlank", () => {
  it("says whether a blank is used anywhere", () => {
    expect(needsBlank("org_name", "Hi", "From {{ Org_Name }}")).toBe(true)
    expect(needsBlank("org_name", "Hi {{donor_name}}", "Bye")).toBe(false)
  })
})

describe("blankToken", () => {
  it("writes each blank the way it is typed", () => {
    expect(BLANKS.map(blankToken)).toEqual(["{{donor_name}}", "{{org_name}}", "{{date}}"])
  })
})

describe("blankDate", () => {
  const lateEvening = new Date("2026-12-12T04:30:00Z")

  it("writes the day in the sender's time zone", () => {
    expect(blankDate(lateEvening, "America/Chicago")).toBe("December 11, 2026")
    expect(blankDate(lateEvening, "Europe/Berlin")).toBe("December 12, 2026")
  })

  it("falls back to UTC with no time zone or one it cannot read", () => {
    expect(blankDate(lateEvening)).toBe("December 12, 2026")
    expect(blankDate(lateEvening, "Not/AZone")).toBe("December 12, 2026")
    expect(blankDate(lateEvening, "")).toBe("December 12, 2026")
  })
})
