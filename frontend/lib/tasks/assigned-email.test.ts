import { describe, expect, it } from "vitest"

import { buildTaskAssignedEmail, taskAssignedDue, taskAssignedSubject, tasksLink } from "./assigned-email"

describe("taskAssignedSubject", () => {
  it("names the person", () => {
    expect(taskAssignedSubject("Eric")).toBe("Eric gave you a task")
  })
  it("falls back for a blank or missing name", () => {
    expect(taskAssignedSubject(null)).toBe("A teammate gave you a task")
    expect(taskAssignedSubject("   ")).toBe("A teammate gave you a task")
  })
  it("uses only the first line, trimmed", () => {
    expect(taskAssignedSubject("  Eric\nInjected: header ")).toBe("Eric gave you a task")
    expect(taskAssignedSubject("\nEric")).toBe("A teammate gave you a task")
  })
  it("caps the name at 80 characters", () => {
    expect(taskAssignedSubject("a".repeat(120))).toBe(`${"a".repeat(80)} gave you a task`)
  })
})

describe("taskAssignedDue", () => {
  it("writes weekday, month and day", () => {
    expect(taskAssignedDue("2026-12-09")).toBe("Due Wednesday, December 9")
  })
  it("returns empty for an invalid day", () => {
    expect(taskAssignedDue("2026-02-30")).toBe("")
    expect(taskAssignedDue("soon")).toBe("")
    expect(taskAssignedDue("")).toBe("")
  })
})

describe("tasksLink", () => {
  it("builds the Tasks address and drops trailing slashes", () => {
    expect(tasksLink("https://app.example.com")).toBe("https://app.example.com/dashboard?view=tasks")
    expect(tasksLink("https://app.example.com///")).toBe("https://app.example.com/dashboard?view=tasks")
  })
})

describe("buildTaskAssignedEmail", () => {
  const input = {
    actorName: "Eric",
    text: "  Send the thank-you  ",
    donorName: "Vanessa Ortiz",
    dueDay: "2026-12-09",
    appUrl: "https://app.example.com/",
  }
  it("fills every part", () => {
    expect(buildTaskAssignedEmail(input)).toEqual({
      subject: "Eric gave you a task",
      heading: "Eric gave you a task.",
      task: "Send the thank-you",
      about: "About Vanessa Ortiz",
      due: "Due Wednesday, December 9",
      link: "https://app.example.com/dashboard?view=tasks",
    })
  })
  it("has no about line without a donor name", () => {
    expect(buildTaskAssignedEmail({ ...input, donorName: null }).about).toBeNull()
    expect(buildTaskAssignedEmail({ ...input, donorName: "  " }).about).toBeNull()
  })
})
