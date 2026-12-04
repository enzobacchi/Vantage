import { describe, expect, it } from "vitest"

import { isSetupError } from "./errors"

describe("isSetupError", () => {
  it.each(["42703", "42883", "PGRST202", "PGRST204"])("is true for %s", (code) => {
    expect(isSetupError({ code, message: "x" })).toBe(true)
  })
  it("is false for other codes", () => {
    expect(isSetupError({ code: "23505" })).toBe(false)
    expect(isSetupError({ code: "42P01" })).toBe(false)
    expect(isSetupError({ code: 42703 })).toBe(false)
    expect(isSetupError({})).toBe(false)
  })
  it("is false for null and non-objects", () => {
    expect(isSetupError(null)).toBe(false)
    expect(isSetupError(undefined)).toBe(false)
    expect(isSetupError("42703")).toBe(false)
    expect(isSetupError(42703)).toBe(false)
  })
  it("reads an Error with a code", () => {
    expect(isSetupError(Object.assign(new Error("boom"), { code: "PGRST202" }))).toBe(true)
  })
})
