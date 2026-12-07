import { describe, expect, it } from "vitest"

import { buildNameIndex } from "./names"
import { readerInputContainsNames, redactNote, restoreText } from "./redact"
import type { IndexPerson } from "./types"

const NAMES = [
  "Vanessa Hart",
  "Bob and Sue Smith",
  "Hart, Daniel",
  "The Okafor Family",
  "Grace Community Church",
  "The Hillcrest Foundation",
  "José Núñez",
  "Patrick O'Neil",
  "Mary-Ann Lee",
  "Ruth Miller",
  "Ruth Adams",
  "Hart Bishop",
  "Bishop Thomas Quill",
  "Mary Ann Jones",
  "Dr. Priya Raman Jr.",
  "Will Turner",
  "Joan Hope",
  "Michael Q. Public",
  "Li Wei",
  "Anders Søren Berg",
  "Tomasz Kowalski and Anna Nowak",
  "Kimberly Oyelaran",
  "Rosa Delgado",
  "Henry Fairweather",
  "Zhang, Mei",
  "The Abernathy Household",
  "Marcus Thibodeaux",
  "Ethan Lindqvist",
  "Fatima Al-Sayed",
  "Oliver Brandt",
]

const people: IndexPerson[] = NAMES.map((displayName, i) => ({ id: `id${i + 1}`, displayName }))
const index = buildNameIndex(people)

const NOTES = [
  "Coffee with Vanessa Hart, she wants to talk about year-end. Her email is vanessa@hartfamily.org.",
  "Dinner with Bob and Sue Smith, then a quick call with Sue about the auction.",
  "Visited Daniel. He mentioned his dog is sick. Daniel's number is (555) 123-4567.",
  "Lunch with the Okafors; the Okafor Family might give again.",
  "Grace Community Church asked for a tour. The Hillcrest Foundation sent a letter.",
  "Called Jose Nunez, then José called back about Núñez's pledge.",
  "Met Patrick O'Neil and later Oneil texted. O'Neil's wife is Mary Ann.",
  "Mary-Ann Lee visited, maryann said she is moving. Mary Ann Jones also dropped by.",
  "Ruth Miller liked the update. Ruth is still thinking. Left Ruth Adams a voicemail.",
  "Hart Bishop and Thomas Quill came to the event. Pastor Thomas spoke.",
  "Priya Raman sent thanks; Dr. Raman will visit in March. Dan is the contact.",
  "Great call. Joan Hope was happy, and Mrs. Hope wants a report. Will Turner agreed to host.",
  "Tomasz and Anna Nowak hosted. Kowalski called from 555-0182 afterwards.",
  "Lunch with Rosa Delgado, Henry Fairweather and Mei Zhang. Abernathy family stopped by too. Fatima Al-Sayed joined later, plus Marcus Thibodeaux and Ethan Lindqvist.",
  "Anders Berg and Oliver Brandt were at the picnic with Kimberly Oyelaran and Li Wei. Michael Public rang.",
]

describe("redactNote: placeholders", () => {
  it("replaces emails, phones and names in order of appearance", () => {
    const { redacted, placeholders } = redactNote(
      "Coffee with Vanessa Hart. Email vanessa@hart.org or call (555) 123-4567. Then Vanessa Hart again.",
      index,
    )
    expect(redacted).toBe("Coffee with [PERSON_1]. Email [EMAIL_1] or call [PHONE_1]. Then [PERSON_1] again.")
    expect(placeholders.map((p) => [p.token, p.kind, p.typed])).toEqual([
      ["[PERSON_1]", "person", "Vanessa Hart"],
      ["[EMAIL_1]", "email", "vanessa@hart.org"],
      ["[PHONE_1]", "phone", "(555) 123-4567"],
    ])
    expect(placeholders[0].personIds).toEqual(["id1"])
  })

  it("gives the same typed words the same token and different words different tokens", () => {
    const { redacted, placeholders } = redactNote("Vanessa called. Vanessa Hart wrote. vanessa again.", index)
    expect(redacted).toBe("[PERSON_1] called. [PERSON_2] wrote. [PERSON_1] again.")
    expect(placeholders).toHaveLength(2)
  })

  it("does not read an email's local part as a name, or a date as a phone number", () => {
    const { redacted } = redactNote("Send to vanessa@hart.org on 2026-12-19 or 12/19/2026.", index)
    expect(redacted).toBe("Send to [EMAIL_1] on 2026-12-19 or 12/19/2026.")
  })

  it("finds phone numbers in several shapes", () => {
    const { redacted } = redactNote("Call 555-123-4567, +1 555 123 4567, 5559876543 or 123-4567.", index)
    expect(redacted).toBe("Call [PHONE_1], [PHONE_2], [PHONE_3] or [PHONE_4].")
  })

  it("keeps the same token for the same phone written the same digits", () => {
    const { redacted, placeholders } = redactNote("555-123-4567 then 555.123.4567", index)
    expect(redacted).toBe("[PHONE_1] then [PHONE_1]")
    expect(placeholders).toHaveLength(1)
  })

  it("defuses text that already looks like a placeholder", () => {
    const { redacted, placeholders } = redactNote("Typed [PERSON_1] by hand, met Vanessa.", index)
    expect(redacted).toBe("Typed (PERSON_1) by hand, met [PERSON_1].")
    expect(placeholders).toHaveLength(1)
    expect(placeholders[0].typed).toBe("Vanessa")
  })

  it("leaves a note with no names alone", () => {
    const { redacted, placeholders } = redactNote("Long day of calls.", index)
    expect(redacted).toBe("Long day of calls.")
    expect(placeholders).toEqual([])
  })
})

describe("restoreText", () => {
  it("puts typed words back and turns unknown tokens into someone", () => {
    const { placeholders } = redactNote("Coffee with Vanessa", index)
    expect(restoreText("Coffee with [PERSON_1]", placeholders)).toBe("Coffee with Vanessa")
    expect(restoreText("Coffee with [PERSON_9] and [EMAIL_4]", placeholders)).toBe("Coffee with someone and someone")
    expect(restoreText("Met  [PERSON_1]   today", placeholders)).toBe("Met Vanessa today")
  })
})

describe("readerInputContainsNames", () => {
  it("reports name words that appear as whole words", () => {
    expect(readerInputContainsNames("Coffee with Vanessa", people)).toEqual(["vanessa"])
    expect(readerInputContainsNames("Coffee with [PERSON_1]", people)).toEqual([])
    expect(readerInputContainsNames("vanessas", people)).toEqual([])
  })
  it("ignores ordinary-word names and organisation words", () => {
    expect(readerInputContainsNames("will you come to church in grace and hope", people)).toEqual([])
  })
})

describe("name boundary: no donor name word reaches the model input", () => {
  NOTES.forEach((note, i) => {
    it(`note ${i + 1}`, () => {
      const { redacted } = redactNote(note, index)
      expect(readerInputContainsNames(redacted, people)).toEqual([])
      // The restored text is the note as typed.
      const again = redactNote(note, index)
      expect(restoreText(again.redacted, again.placeholders)).toBe(note.replace(/\s+/g, " "))
    })
  })

  it("hides an ordinary-word name wherever it could be a name, and marks it as maybe a word", () => {
    const { redacted, placeholders } = redactNote("Will came by. Hope is nice. coffee with will", index)
    expect(redacted).toBe("[PERSON_1] came by. [PERSON_2] is nice. coffee with [PERSON_1]")
    expect(placeholders.map((p) => p.maybeWord)).toEqual([true, true])
  })

  it("leaves an ordinary word alone where it cannot be a name", () => {
    const text = "we will hope for grace and a good day"
    expect(redactNote(text, index).redacted).toBe(text)
  })

  it("is a sure name throughout once one use is clearly a name", () => {
    const { redacted, placeholders } = redactNote("Will called. Lunch with Will tomorrow.", index)
    expect(redacted).toBe("[PERSON_1] called. Lunch with [PERSON_1] tomorrow.")
    expect(placeholders[0].maybeWord).toBeUndefined()
  })

  it("hides every name field, not only the display name", () => {
    const withOthers: IndexPerson[] = [{ id: "x", displayName: "Okonkwo, Adaeze", otherNames: ["Ada", "Okonkwo", "Ada Okonkwo", "Ada and Chidi"] }]
    const { redacted } = redactNote("Coffee with Ada, then Chidi joined.", buildNameIndex(withOthers))
    expect(redacted).toBe("Coffee with [PERSON_1], then [PERSON_2] joined.")
    expect(readerInputContainsNames(redacted, withOthers)).toEqual([])
  })

  it("still hides an ordinary-word name written with a capital mid-sentence", () => {
    const { redacted } = redactNote("Lunch with Will and Mrs. Hope.", index)
    expect(redacted).toBe("Lunch with [PERSON_1] and Mrs. [PERSON_2].")
  })

  it("hides the other half of a couple, the family and the plural", () => {
    const { redacted } = redactNote("Dinner with Sue, the Okafors and Abernathy", index)
    expect(redacted).toBe("Dinner with [PERSON_1], the [PERSON_2] and [PERSON_3]")
  })
})
