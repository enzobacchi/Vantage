import { describe, expect, it } from "vitest"

import {
  TEMPLATE_BODY_MAX,
  TEMPLATE_NAME_MAX,
  TEMPLATE_SUBJECT_MAX,
  TEMPLATES_WORDS,
  auditLine,
  canManageTemplates,
  checkTemplate,
  deleteLine,
  editedLine,
  existsLine,
  insertAt,
  templateNameTaken,
} from "./rules"

const GOOD = { name: "Thank you", subject: "Thank you, {{donor_name}}", body: "Dear {{donor_name}},\n\nThank you.\n\n{{org_name}}" }

describe("canManageTemplates", () => {
  it("is owners and admins", () => {
    expect(canManageTemplates("owner")).toBe(true)
    expect(canManageTemplates("admin")).toBe(true)
    expect(canManageTemplates("member")).toBe(false)
    expect(canManageTemplates(null)).toBe(false)
    expect(canManageTemplates(undefined)).toBe(false)
  })
})

describe("checkTemplate", () => {
  it("accepts a template and tidies it", () => {
    expect(checkTemplate({ name: "  Thank   you ", subject: " Hello ", body: "\n Dear friend,\n\nThanks. \n" })).toEqual({
      ok: true,
      value: { name: "Thank you", subject: "Hello", body: "Dear friend,\n\nThanks." },
    })
  })

  it("keeps the blanks Vantage knows", () => {
    expect(checkTemplate(GOOD)).toEqual({ ok: true, value: GOOD })
  })

  it("asks for each missing part, in the order of the form", () => {
    const result = checkTemplate({ name: " ", subject: "", body: "  \n" })
    expect(result).toEqual({
      ok: false,
      problems: [
        { field: "name", message: TEMPLATES_WORDS.needName },
        { field: "subject", message: TEMPLATES_WORDS.needSubject },
        { field: "body", message: TEMPLATES_WORDS.needBody },
      ],
    })
  })

  it("refuses anything that is not three pieces of text", () => {
    expect(checkTemplate(null).ok).toBe(false)
    expect(checkTemplate({ name: 1, subject: [], body: {} }).ok).toBe(false)
    expect(checkTemplate("Thank you").ok).toBe(false)
  })

  it("holds each part to its length", () => {
    const long = (n: number) => "a".repeat(n + 1)
    const result = checkTemplate({
      name: long(TEMPLATE_NAME_MAX),
      subject: long(TEMPLATE_SUBJECT_MAX),
      body: long(TEMPLATE_BODY_MAX),
    })
    expect(result).toEqual({
      ok: false,
      problems: [
        { field: "name", message: TEMPLATES_WORDS.nameTooLong },
        { field: "subject", message: TEMPLATES_WORDS.subjectTooLong },
        { field: "body", message: TEMPLATES_WORDS.bodyTooLong },
      ],
    })
  })

  it("refuses a blank Vantage does not know, under the field it is in", () => {
    expect(checkTemplate({ ...GOOD, body: "Dear {{donor_nam}}," })).toEqual({
      ok: false,
      problems: [{ field: "body", message: "This template has a blank Vantage doesn't know: {{donor_nam}}." }],
    })
    expect(checkTemplate({ ...GOOD, subject: "Your {{year}} giving" })).toEqual({
      ok: false,
      problems: [{ field: "subject", message: "This template has a blank Vantage doesn't know: {{year}}." }],
    })
  })
})

describe("templateNameTaken", () => {
  const list = [
    { id: "1", name: "Thank you" },
    { id: "2", name: "Welcome" },
  ]

  it("matches without regard to case or outer spaces", () => {
    expect(templateNameTaken(list, " thank YOU ")).toBe(true)
    expect(templateNameTaken(list, "Follow up")).toBe(false)
  })

  it("does not count the template being edited", () => {
    expect(templateNameTaken(list, "Thank you", "1")).toBe(false)
    expect(templateNameTaken(list, "Welcome", "1")).toBe(true)
  })
})

describe("insertAt", () => {
  it("puts the blank where the cursor is and says where the cursor goes next", () => {
    expect(insertAt("Dear ,", "{{donor_name}}", 5, 5)).toEqual({ text: "Dear {{donor_name}},", cursor: 19 })
  })

  it("replaces what is selected", () => {
    expect(insertAt("Dear NAME,", "{{donor_name}}", 5, 9)).toEqual({ text: "Dear {{donor_name}},", cursor: 19 })
  })

  it("adds to the end when the whole field is selected (a browser selects it all on Tab)", () => {
    expect(insertAt("Thank you", " {{donor_name}}", 0, 9)).toEqual({ text: "Thank you {{donor_name}}", cursor: 24 })
    expect(insertAt("", "{{date}}", 0, 0)).toEqual({ text: "{{date}}", cursor: 8 })
  })

  it("adds to the end when there is no cursor", () => {
    expect(insertAt("Dear ", "{{donor_name}}", null, null)).toEqual({ text: "Dear {{donor_name}}", cursor: 19 })
  })

  it("copes with a cursor outside the text", () => {
    expect(insertAt("Hi", "{{date}}", 99, 120)).toEqual({ text: "Hi{{date}}", cursor: 10 })
    expect(insertAt("Hi", "{{date}}", -4, 1)).toEqual({ text: "{{date}}i", cursor: 8 })
  })
})

describe("words", () => {
  it("says when a template was last edited", () => {
    expect(editedLine("2026-12-04T15:00:00Z", "2026-12-11T15:00:00Z", "America/Chicago")).toBe("Edited December 4")
    expect(editedLine("2025-12-04T15:00:00Z", "2026-12-11T15:00:00Z", "America/Chicago")).toBe(
      "Edited December 4, 2025",
    )
  })

  it("names the template in its confirm and its refusal", () => {
    expect(deleteLine("Thank you")).toBe(
      "Delete Thank you? Emails already sent stay as they are. This can't be undone.",
    )
    expect(existsLine("Thank you")).toBe("There's already a template called Thank you.")
  })

  it("writes the activity log lines", () => {
    expect(auditLine.created("Thank you")).toBe("Added the email template Thank you")
    expect(auditLine.changed("Thank you", "Thank you")).toBe("Changed the email template Thank you")
    expect(auditLine.changed("Thanks", "Thank you")).toBe("Changed the email template Thanks, now called Thank you")
    expect(auditLine.deleted("Thank you")).toBe("Deleted the email template Thank you")
  })
})
