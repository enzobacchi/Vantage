import { describe, expect, it } from "vitest"

import { GATE_COOKIE_TTL_MS, readGateCookie, signGateCookie } from "./gate-cookie"

const SECRET = "test-secret-one"
const OTHER_SECRET = "test-secret-two"
const USER = "8bcfe741-0000-4000-8000-000000000001"
const OTHER_USER = "8bcfe741-0000-4000-8000-000000000002"
const NOW = Date.UTC(2026, 11, 8, 12, 0, 0)

describe("gate cookie", () => {
  it("lets the same person through until it expires", async () => {
    const value = await signGateCookie(USER, NOW, SECRET)
    expect(await readGateCookie(value, USER, NOW, SECRET)).toBe(true)
    expect(await readGateCookie(value, USER, NOW + GATE_COOKIE_TTL_MS - 1, SECRET)).toBe(true)
  })

  it("is refused once it has expired", async () => {
    const value = await signGateCookie(USER, NOW, SECRET)
    expect(await readGateCookie(value, USER, NOW + GATE_COOKIE_TTL_MS, SECRET)).toBe(false)
  })

  it("is refused for another person", async () => {
    const value = await signGateCookie(USER, NOW, SECRET)
    expect(await readGateCookie(value, OTHER_USER, NOW, SECRET)).toBe(false)
  })

  it("is refused when signed with another secret", async () => {
    const value = await signGateCookie(USER, NOW, OTHER_SECRET)
    expect(await readGateCookie(value, USER, NOW, SECRET)).toBe(false)
  })

  it("is refused when any part is changed", async () => {
    const value = await signGateCookie(USER, NOW, SECRET)
    const [version, user, expires, signature] = value.split(".")
    // Shorter, so it stays within the limit and only the signature can refuse it.
    const later = String(Number(expires) - 1000)
    expect(await readGateCookie([version, user, later, signature].join("."), USER, NOW, SECRET)).toBe(false)
    expect(await readGateCookie([version, OTHER_USER, expires, signature].join("."), OTHER_USER, NOW, SECRET)).toBe(false)
    const flipped = (signature[0] === "A" ? "B" : "A") + signature.slice(1)
    expect(await readGateCookie([version, user, expires, flipped].join("."), USER, NOW, SECRET)).toBe(false)
  })

  it("is refused when it claims to last longer than the limit", async () => {
    // Signed by us but far in the future: only possible with the secret, still refused.
    const value = await signGateCookie(USER, NOW + 24 * 60 * 60 * 1000, SECRET)
    expect(await readGateCookie(value, USER, NOW, SECRET)).toBe(false)
  })

  it("is refused when missing, malformed or without a secret", async () => {
    const value = await signGateCookie(USER, NOW, SECRET)
    expect(await readGateCookie(undefined, USER, NOW, SECRET)).toBe(false)
    expect(await readGateCookie("", USER, NOW, SECRET)).toBe(false)
    expect(await readGateCookie("v1.only.three", USER, NOW, SECRET)).toBe(false)
    expect(await readGateCookie("v0." + value.slice(3), USER, NOW, SECRET)).toBe(false)
    expect(await readGateCookie(value, USER, NOW, undefined)).toBe(false)
    expect(await readGateCookie(value, USER, NOW, "")).toBe(false)
  })
})
