import { describe, expect, it, vi } from "vitest"

import { welcomeNewSignup, type SendMail } from "./send"

const signup = {
  email: "sarah@riverside.org",
  fullName: "Sarah Miller",
  phone: "(269) 555-0100",
  orgName: "Riverside Farm Institute",
  trialTier: "growth" as const,
  trialEndsAt: "2026-12-22T15:00:00Z",
  signedUpAt: new Date("2026-12-08T17:30:00Z"),
}

const ON = {
  FOUNDER_EMAIL_FROM: "Enzo Bacchiocchi <enzo@vantagedonorai.com>",
  FEEDBACK_EMAIL_TO: "enzo-inbox@vantagedonorai.com",
  NEXT_PUBLIC_APP_URL: "https://app.example.test",
}

function fakeSend(failFor?: string) {
  const sent: Parameters<SendMail>[0][] = []
  const send: SendMail = vi.fn(async (m) => {
    if (failFor && m.to === failFor) throw new Error("Resend said no")
    sent.push(m)
  })
  return { send, sent }
}

describe("welcomeNewSignup", () => {
  it("sends Enzo's welcome to them and the heads-up to Enzo", async () => {
    const { send, sent } = fakeSend()
    await welcomeNewSignup(signup, { send, env: ON })

    expect(sent).toHaveLength(2)
    const [welcome, headsUp] = sent
    expect(welcome.from).toBe(ON.FOUNDER_EMAIL_FROM)
    expect(welcome.to).toBe("sarah@riverside.org")
    expect(welcome.subject).toBe("Welcome to Vantage, Sarah")
    expect(welcome.text).toBeTruthy()
    expect(welcome.html).toContain('src="https://app.example.test/email/enzo.jpg"')
    expect(welcome.html).toContain("https://app.example.test/dashboard")

    expect(headsUp.from).toBe("Vantage <notifications@vantagedonorai.com>")
    expect(headsUp.to).toBe(ON.FEEDBACK_EMAIL_TO)
    expect(headsUp.replyTo).toBe("sarah@riverside.org")
    expect(headsUp.subject).toBe("New signup: Riverside Farm Institute (Sarah Miller)")
  })

  it("sends today's welcome when FOUNDER_EMAIL_FROM is not set", async () => {
    const { send, sent } = fakeSend()
    await welcomeNewSignup(signup, { send, env: { ...ON, FOUNDER_EMAIL_FROM: "  " } })

    const welcome = sent.find((m) => m.to === signup.email)
    expect(welcome?.from).toBe("Vantage <notifications@vantagedonorai.com>")
    expect(welcome?.subject).toBe("Welcome to Vantage — your free trial is active")
    expect(sent.some((m) => m.to === ON.FEEDBACK_EMAIL_TO)).toBe(true)
  })

  it("passes the booking link through, and leaves out one that is not https", async () => {
    const withLink = fakeSend()
    await welcomeNewSignup(signup, {
      send: withLink.send,
      env: { ...ON, FOUNDER_BOOKING_URL: "https://calendar.app.google/abc" },
    })
    expect(withLink.sent[0].html).toContain('href="https://calendar.app.google/abc"')

    const bad = fakeSend()
    await welcomeNewSignup(signup, { send: bad.send, env: { ...ON, FOUNDER_BOOKING_URL: "javascript:alert(1)" } })
    expect(bad.sent[0].html).not.toContain("pick a time")
  })

  it("uses the live site for the photo when no app address is set", async () => {
    const { send, sent } = fakeSend()
    await welcomeNewSignup(signup, { send, env: { ...ON, NEXT_PUBLIC_APP_URL: undefined } })
    expect(sent[0].html).toContain('src="https://vantagedonorai.com/email/enzo.jpg"')
  })

  it("a test address gets only today's welcome, and Enzo hears nothing", async () => {
    const { send, sent } = fakeSend()
    await welcomeNewSignup({ ...signup, email: "owner@sample.local" }, { send, env: ON })
    expect(sent).toHaveLength(1)
    expect(sent[0].from).toBe("Vantage <notifications@vantagedonorai.com>")
    expect(sent[0].subject).toBe("Welcome to Vantage — your free trial is active")
  })

  it("gives up on a send that hangs, without holding up the signup", async () => {
    vi.useFakeTimers()
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const send: SendMail = vi.fn(() => new Promise<void>(() => {}))
    const done = welcomeNewSignup(signup, { send, env: ON })
    await vi.advanceTimersByTimeAsync(5_000)
    await expect(done).resolves.toBeUndefined()
    expect(errors).toHaveBeenCalledTimes(2)
    errors.mockRestore()
    vi.useRealTimers()
  })

  it("still tells Enzo when the login has no email", async () => {
    const { send, sent } = fakeSend()
    await welcomeNewSignup({ ...signup, email: null }, { send, env: ON })
    expect(sent).toHaveLength(1)
    expect(sent[0].to).toBe(ON.FEEDBACK_EMAIL_TO)
    expect(sent[0].replyTo).toBeUndefined()
  })

  it("skips the heads-up when FEEDBACK_EMAIL_TO is not set", async () => {
    const { send, sent } = fakeSend()
    await welcomeNewSignup(signup, { send, env: { ...ON, FEEDBACK_EMAIL_TO: undefined } })
    expect(sent.map((m) => m.to)).toEqual(["sarah@riverside.org"])
  })

  it("one failed send does not stop the other, and nothing is thrown", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {})
    const first = fakeSend("sarah@riverside.org")
    await expect(welcomeNewSignup(signup, { send: first.send, env: ON })).resolves.toBeUndefined()
    expect(first.sent.map((m) => m.to)).toEqual([ON.FEEDBACK_EMAIL_TO])

    const second = fakeSend(ON.FEEDBACK_EMAIL_TO)
    await expect(welcomeNewSignup(signup, { send: second.send, env: ON })).resolves.toBeUndefined()
    expect(second.sent.map((m) => m.to)).toEqual(["sarah@riverside.org"])
    expect(errors).toHaveBeenCalledTimes(2)
    errors.mockRestore()
  })
})
