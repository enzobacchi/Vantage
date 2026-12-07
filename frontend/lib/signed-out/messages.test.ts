import { describe, expect, it } from "vitest"

import {
  isExistingAccountError,
  newPasswordProblem,
  quickBooksNotice,
  signInErrorText,
  signUpErrorText,
  signUpProblem,
} from "./messages"

describe("quickBooksNotice", () => {
  it("maps each known error", () => {
    expect(quickBooksNotice(null, "qb_not_configured")).toEqual({
      tone: "error",
      text: "Signing in with QuickBooks isn't available right now. Sign in with your email instead.",
    })
    expect(quickBooksNotice(null, "qb_state")).toEqual({
      tone: "error",
      text: "QuickBooks took too long. Try again. If it keeps happening, check that your browser allows cookies.",
    })
    expect(quickBooksNotice(null, "qb_realm_claimed")).toEqual({
      tone: "error",
      text: "This QuickBooks company already belongs to a Vantage organisation. Sign in with your email; an owner or admin can reconnect QuickBooks in Settings.",
    })
    expect(quickBooksNotice(null, "qb_error")).toEqual({
      tone: "error",
      text: "QuickBooks sign-in didn't work. Try again, or sign in with your email.",
    })
  })
  it("ignores other errors, even with qb=1", () => {
    expect(quickBooksNotice(null, "something_else")).toBeNull()
    expect(quickBooksNotice("1", "something_else")).toBeNull()
  })
  it("prefers a known error over qb=1", () => {
    expect(quickBooksNotice("1", "qb_error")?.tone).toBe("error")
  })
  it("shows the green line for qb=1 with no error", () => {
    const expected = {
      tone: "good",
      text: "QuickBooks is connected. Sign in or create an account to finish.",
    }
    expect(quickBooksNotice("1", null)).toEqual(expected)
    expect(quickBooksNotice("1", "")).toEqual(expected)
  })
  it("returns null otherwise", () => {
    expect(quickBooksNotice(null, null)).toBeNull()
    expect(quickBooksNotice("0", null)).toBeNull()
  })
})

describe("signInErrorText", () => {
  it("rewrites bad credentials", () => {
    const text = "That email and password don't match. Try again, or reset your password."
    expect(signInErrorText("Invalid login credentials")).toBe(text)
    expect(signInErrorText("invalid LOGIN credentials.")).toBe(text)
  })
  it("handles blank messages", () => {
    expect(signInErrorText("")).toBe("We couldn't sign you in. Try again.")
    expect(signInErrorText("   ")).toBe("We couldn't sign you in. Try again.")
  })
  it("passes anything else through", () => {
    expect(signInErrorText("Email not confirmed")).toBe("Email not confirmed")
  })
})

describe("signUpProblem", () => {
  const ok = { password: "longenough", confirmPassword: "longenough", orgName: "Grace Church", needsOrgName: true }
  it("returns null when fine", () => {
    expect(signUpProblem(ok)).toBeNull()
  })
  it("checks length first", () => {
    expect(signUpProblem({ ...ok, password: "short", confirmPassword: "other", orgName: "" })).toEqual({
      field: "password",
      text: "Use at least 8 characters.",
    })
  })
  it("then the match", () => {
    expect(signUpProblem({ ...ok, confirmPassword: "different1", orgName: "" })).toEqual({
      field: "confirm-password",
      text: "The two passwords don't match.",
    })
  })
  it("then the organisation name, trimmed", () => {
    expect(signUpProblem({ ...ok, orgName: "   " })).toEqual({
      field: "org-name",
      text: "Enter your organisation's name.",
    })
  })
  it("skips the organisation name when not needed", () => {
    expect(signUpProblem({ ...ok, orgName: "", needsOrgName: false })).toBeNull()
  })
})

describe("newPasswordProblem", () => {
  it("covers each branch", () => {
    expect(newPasswordProblem("short", "short")).toEqual({ field: "password", text: "Use at least 8 characters." })
    expect(newPasswordProblem("longenough", "nope")).toEqual({
      field: "confirm-password",
      text: "The two passwords don't match.",
    })
    expect(newPasswordProblem("longenough", "longenough")).toBeNull()
  })
})

describe("isExistingAccountError", () => {
  it("matches the taken-address messages", () => {
    expect(isExistingAccountError("User already registered")).toBe(true)
    expect(isExistingAccountError("Email has already been registered")).toBe(true)
    expect(isExistingAccountError("A user with this email already exists")).toBe(true)
  })
  it("does not match others", () => {
    expect(isExistingAccountError("Password too weak")).toBe(false)
  })
})

describe("signUpErrorText", () => {
  const sendText = "We couldn't send your confirmation email. Try again in a few minutes."
  it("rewrites mail trouble", () => {
    expect(signUpErrorText("Error sending confirmation email")).toBe(sendText)
    expect(signUpErrorText("Email rate limit exceeded")).toBe(sendText)
    expect(signUpErrorText("Request failed with 500")).toBe(sendText)
    expect(signUpErrorText("Rate Limit hit")).toBe(sendText)
  })
  it("passes others through", () => {
    expect(signUpErrorText("Password is too weak")).toBe("Password is too weak")
  })
})
