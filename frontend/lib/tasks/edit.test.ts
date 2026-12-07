import { describe, expect, it } from "vitest"

import {
  deleteTaskSchema,
  editTaskSchema,
  isCalendarDay,
  isUnchanged,
  nextFollowUpContent,
  ownerIdSchema,
  taskDaySchema,
  taskFormErrors,
  taskKindSchema,
  taskTextSchema,
} from "./edit"

const ID = "6f1c2a9e-1b3d-4c5e-8f70-123456789abc"

describe("isCalendarDay", () => {
  it("accepts real days", () => {
    expect(isCalendarDay("2026-12-09")).toBe(true)
    expect(isCalendarDay("2028-02-29")).toBe(true)
  })
  it("refuses impossible or malformed days", () => {
    expect(isCalendarDay("2026-02-30")).toBe(false)
    expect(isCalendarDay("2027-02-29")).toBe(false)
    expect(isCalendarDay("2026-13-01")).toBe(false)
    expect(isCalendarDay("2026-1-1")).toBe(false)
    expect(isCalendarDay("")).toBe(false)
  })
})

describe("field schemas", () => {
  it("trims text and bounds its length", () => {
    expect(taskTextSchema.parse("  Call Ruth  ")).toBe("Call Ruth")
    expect(taskTextSchema.safeParse("   ").success).toBe(false)
    expect(taskTextSchema.safeParse("a".repeat(500)).success).toBe(true)
    expect(taskTextSchema.safeParse("a".repeat(501)).success).toBe(false)
  })
  it("checks the day", () => {
    expect(taskDaySchema.safeParse("2026-12-09").success).toBe(true)
    expect(taskDaySchema.safeParse("2026-02-30").success).toBe(false)
    expect(taskDaySchema.safeParse("tomorrow").success).toBe(false)
  })
  it("owner is a uuid or null", () => {
    expect(ownerIdSchema.safeParse(ID).success).toBe(true)
    expect(ownerIdSchema.safeParse(null).success).toBe(true)
    expect(ownerIdSchema.safeParse("none").success).toBe(false)
  })
  it("kind is follow_up or todo", () => {
    expect(taskKindSchema.safeParse("follow_up").success).toBe(true)
    expect(taskKindSchema.safeParse("todo").success).toBe(true)
    expect(taskKindSchema.safeParse("note").success).toBe(false)
  })
})

describe("editTaskSchema", () => {
  const base = {
    kind: "follow_up" as const,
    id: ID,
    text: " Send the letter ",
    due: "2026-12-09",
    ownerId: null,
    was: { text: "Send letter", due: "2026-12-08", ownerId: ID },
  }
  it("accepts a full edit and trims the text", () => {
    const parsed = editTaskSchema.parse(base)
    expect(parsed.text).toBe("Send the letter")
  })
  it("lets ownerId be left out", () => {
    const { ownerId, ...rest } = base
    void ownerId
    expect(editTaskSchema.safeParse({ ...rest, was: { text: "x", due: "2026-12-08" } }).success).toBe(true)
  })
  it("refuses a bad id, day or empty text", () => {
    expect(editTaskSchema.safeParse({ ...base, id: "nope" }).success).toBe(false)
    expect(editTaskSchema.safeParse({ ...base, due: "2026-02-30" }).success).toBe(false)
    expect(editTaskSchema.safeParse({ ...base, text: " " }).success).toBe(false)
  })
  it("requires was", () => {
    const { was, ...rest } = base
    void was
    expect(editTaskSchema.safeParse(rest).success).toBe(false)
  })
  it("caps the time zone length", () => {
    expect(editTaskSchema.safeParse({ ...base, timeZone: "x".repeat(101) }).success).toBe(false)
  })
})

describe("deleteTaskSchema", () => {
  it("needs a kind and a uuid", () => {
    expect(deleteTaskSchema.safeParse({ kind: "todo", id: ID }).success).toBe(true)
    expect(deleteTaskSchema.safeParse({ kind: "todo", id: "x" }).success).toBe(false)
  })
})

describe("taskFormErrors", () => {
  it("is empty when fine", () => {
    expect(taskFormErrors({ text: "Call", due: "2026-12-09" })).toEqual({})
  })
  it("asks for text", () => {
    expect(taskFormErrors({ text: "   ", due: "2026-12-09" })).toEqual({ text: "Say what needs doing." })
  })
  it("limits the length", () => {
    expect(taskFormErrors({ text: "a".repeat(501), due: "2026-12-09" })).toEqual({
      text: "Keep it under 500 characters.",
    })
  })
  it("asks for a day", () => {
    expect(taskFormErrors({ text: "Call", due: "" })).toEqual({ due: "Pick a day." })
    expect(taskFormErrors({ text: "Call", due: "2026-02-30" })).toEqual({ due: "Pick a day." })
  })
  it("reports both", () => {
    expect(taskFormErrors({ text: "", due: "" })).toEqual({
      text: "Say what needs doing.",
      due: "Pick a day.",
    })
  })
})

describe("isUnchanged", () => {
  const was = { text: "Call Ruth", due: "2026-12-09", ownerId: ID as string | null | undefined }
  it("is true when nothing differs, comparing text trimmed", () => {
    expect(isUnchanged({ ...was, text: "  Call Ruth " }, was)).toBe(true)
  })
  it("sees text, day and owner changes", () => {
    expect(isUnchanged({ ...was, text: "Call Ruth now" }, was)).toBe(false)
    expect(isUnchanged({ ...was, due: "2026-12-10" }, was)).toBe(false)
    expect(isUnchanged({ ...was, ownerId: null }, was)).toBe(false)
  })
  it("treats owners as equal when both are unavailable", () => {
    expect(isUnchanged({ ...was, ownerId: undefined }, { ...was, ownerId: undefined })).toBe(true)
  })
})

describe("nextFollowUpContent", () => {
  it("keeps empty content empty", () => {
    expect(nextFollowUpContent({ subject: "Call Ruth", content: "" }, "Call Ruth Ann")).toBe("")
    expect(nextFollowUpContent({ subject: "Call Ruth", content: null }, "New")).toBe("")
    expect(nextFollowUpContent({ subject: null, content: "   " }, "New")).toBe("")
  })
  it("replaces content that only repeated the shown text", () => {
    expect(nextFollowUpContent({ subject: "Call Ruth", content: "Call Ruth" }, "Call Ruth Ann")).toBe("Call Ruth Ann")
    expect(nextFollowUpContent({ subject: null, content: " Call Ruth " }, "Visit")).toBe("Visit")
  })
  it("leaves separate notes untouched", () => {
    expect(nextFollowUpContent({ subject: "Call Ruth", content: "Ask about the gala" }, "New")).toBe(
      "Ask about the gala"
    )
  })
})
