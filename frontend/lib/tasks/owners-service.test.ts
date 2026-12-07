import { describe, expect, it } from "vitest"

import { isMissingOwnerColumn } from "./owners-service"

describe("isMissingOwnerColumn", () => {
  it("is true for Postgres' undefined column naming assigned_to", () => {
    expect(isMissingOwnerColumn({ code: "42703", message: 'column interactions.assigned_to does not exist' })).toBe(true)
  })

  it("is true for PostgREST's schema-cache miss naming assigned_to", () => {
    expect(
      isMissingOwnerColumn({
        code: "PGRST204",
        message: "Could not find the 'assigned_to' column of 'org_todos' in the schema cache",
      })
    ).toBe(true)
  })

  it("is true by message alone when the code is missing", () => {
    expect(isMissingOwnerColumn({ message: "column org_todos.assigned_to does not exist" })).toBe(true)
    expect(isMissingOwnerColumn({ message: "Could not find the 'assigned_to' column" })).toBe(true)
  })

  it("is false when another column is missing", () => {
    expect(isMissingOwnerColumn({ code: "42703", message: "column interactions.points does not exist" })).toBe(false)
    expect(isMissingOwnerColumn({ code: "PGRST204", message: "Could not find the 'due_on' column" })).toBe(false)
  })

  it("is false for other errors that mention assigned_to", () => {
    expect(
      isMissingOwnerColumn({
        code: "23503",
        message: 'insert or update on table "interactions" violates foreign key constraint "interactions_assigned_to_fkey"',
      })
    ).toBe(false)
  })

  it("is false for no error", () => {
    expect(isMissingOwnerColumn(null)).toBe(false)
    expect(isMissingOwnerColumn(undefined)).toBe(false)
    expect(isMissingOwnerColumn({})).toBe(false)
  })
})
