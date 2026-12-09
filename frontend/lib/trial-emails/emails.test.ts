import { describe, expect, it } from "vitest"

import { daysLeft, paidThanksEmail, trialEndedEmail, twoDaysLeftEmail, weekLeftEmail } from "./emails"

const NOW = new Date("2027-01-10T14:00:00Z")
const PARTS = {
  firstName: "Ruth",
  billingUrl: "https://app.example.test/settings?tab=billing",
  bookingUrl: "https://calendar.app.google/x",
  photoUrl: "https://app.example.test/email/enzo.jpg",
}

describe("trial notes from Enzo", () => {
  it("says how long is left and links to choosing a plan and to a call", () => {
    const e = weekLeftEmail({ ...PARTS, trialEndsAt: "2027-01-17T14:00:00Z", now: NOW })
    expect(e.subject).toBe("Your Vantage trial ends in 7 days")
    expect(e.text).toContain("Hi Ruth,")
    expect(e.text).toContain("runs until January 17, 2027")
    expect(e.html).toContain('href="https://app.example.test/settings?tab=billing"')
    expect(e.html).toContain('href="https://calendar.app.google/x"')
    expect(e.text).toContain("pick a time for a quick call (https://calendar.app.google/x)")
  })

  it("says tomorrow on the last day", () => {
    const e = twoDaysLeftEmail({ ...PARTS, trialEndsAt: "2027-01-11T10:00:00Z", now: NOW })
    expect(e.subject).toBe("Your Vantage trial ends tomorrow")
  })

  it("asks for a reply instead of a call when there is no booking page", () => {
    const e = twoDaysLeftEmail({ ...PARTS, bookingUrl: null, trialEndsAt: "2027-01-12T14:00:00Z", now: NOW })
    expect(e.subject).toBe("Your Vantage trial ends in 2 days")
    expect(e.text).toContain("Just reply and tell me")
    expect(e.html).not.toContain("calendar")
  })

  it("tells them their data is safe once the trial has ended", () => {
    const e = trialEndedEmail({ ...PARTS, trialEndsAt: "2027-01-09T14:00:00Z" })
    expect(e.subject).toBe("Your Vantage trial has ended")
    expect(e.text).toContain("Nothing is deleted")
    expect(e.text).toContain("ended on January 9, 2027")
  })

  it("thanks a customer by plan", () => {
    const e = paidThanksEmail({ ...PARTS, planName: "Growth" })
    expect(e.text).toContain("You're on the Growth plan")
  })

  it("escapes a name that carries markup", () => {
    const e = trialEndedEmail({ ...PARTS, firstName: '<img src=x onerror="alert(1)">', trialEndsAt: "2027-01-09T14:00:00Z" })
    expect(e.html).not.toContain("<img src=x")
    expect(e.html).toContain("&lt;img")
  })

  it("greets plainly without a name", () => {
    expect(trialEndedEmail({ ...PARTS, firstName: null, trialEndsAt: "2027-01-09T14:00:00Z" }).text).toContain("Hi there,")
  })

  it("never counts fewer than one day left", () => {
    expect(daysLeft("2027-01-10T15:00:00Z", NOW)).toBe(1)
    expect(daysLeft("2027-01-12T14:00:00Z", NOW)).toBe(2)
  })
})
