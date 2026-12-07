import { describe, expect, it } from "vitest"

import { isMissingGrants } from "./service"

describe("isMissingGrants", () => {
  it("is false with no error", () => {
    expect(isMissingGrants(null)).toBe(false)
    expect(isMissingGrants(undefined)).toBe(false)
  })

  it("knows the missing table and function codes", () => {
    for (const code of ["PGRST205", "42P01", "PGRST202", "42883"]) {
      expect(isMissingGrants({ code, message: "anything" })).toBe(true)
    }
  })

  it("reads the message when there is no code", () => {
    expect(isMissingGrants({ message: "Could not find the table 'public.grants' in the schema cache" })).toBe(true)
    expect(isMissingGrants({ message: 'relation "public.grant_due_items" does not exist' })).toBe(true)
    expect(isMissingGrants({ message: 'relation "public.grant_payments" does not exist' })).toBe(true)
    expect(isMissingGrants({ message: "Could not find the function public.save_grant(p_grant, p_org_id) in the schema cache" })).toBe(true)
    expect(isMissingGrants({ message: "function public.grant_totals(uuid) does not exist" })).toBe(true)
  })

  it("is false for other errors", () => {
    expect(isMissingGrants({ code: "23505", message: "duplicate key value violates unique constraint" })).toBe(false)
    expect(isMissingGrants({ code: "P0001", message: "grant_not_found" })).toBe(false)
    expect(isMissingGrants({ message: 'relation "public.org_todos" does not exist' })).toBe(false)
    expect(isMissingGrants({ message: "grants: permission denied" })).toBe(false)
  })
})
