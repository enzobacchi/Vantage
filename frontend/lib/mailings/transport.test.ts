import { afterEach, describe, expect, it, vi } from "vitest"

import { classifyFailure, getTransport, isConfigured, isTimedOut, mailDomain, withTimeout } from "./transport"

const err = (name: string, statusCode: number | null = null) => ({ name, statusCode, message: `${name} happened` })

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("classifyFailure", () => {
  it("treats a bad key, a restricted key and a spent quota as this server not being able to send", () => {
    for (const name of [
      "missing_api_key",
      "invalid_api_key",
      "restricted_api_key",
      "invalid_access",
      "monthly_quota_exceeded",
      "daily_quota_exceeded",
    ]) {
      expect(classifyFailure(err(name)).kind).toBe("config")
    }
    expect(classifyFailure(err("anything", 401)).kind).toBe("config")
  })

  it("treats an unverified sending domain (403) as config, not as a bad address", () => {
    expect(classifyFailure(err("validation_error", 403)).kind).toBe("config")
  })

  it("asks for a retry with the same key when nothing is known to have gone", () => {
    expect(classifyFailure(err("concurrent_idempotent_requests", 409)).kind).toBe("retry")
    expect(classifyFailure(err("application_error", 500)).kind).toBe("retry")
    expect(classifyFailure(err("internal_server_error", 500)).kind).toBe("retry")
  })

  it("tells 'too fast' apart: the request was turned away, so nothing was sent by it", () => {
    expect(classifyFailure(err("rate_limit_exceeded", 429)).kind).toBe("busy")
    expect(classifyFailure(err("anything", 429)).kind).toBe("busy")
    // A retry racing the original is NOT that: the original may still be delivered.
    expect(classifyFailure(err("concurrent_idempotent_requests", 409)).kind).toBe("retry")
  })

  it("retries anything it does not recognise, which is the safe side", () => {
    expect(classifyFailure(err("something_new", 418)).kind).toBe("retry")
    expect(classifyFailure(err("something_new", null)).kind).toBe("retry")
  })

  it("does not retry content the service refused", () => {
    expect(classifyFailure(err("validation_error", 422)).kind).toBe("validation")
    expect(classifyFailure(err("invalid_from_address", 422)).kind).toBe("validation")
    expect(classifyFailure(err("missing_required_field", 422)).kind).toBe("validation")
    expect(classifyFailure(err("unknown", 400)).kind).toBe("validation")
  })

  it("never re-sends when the same key was used with different content", () => {
    expect(classifyFailure(err("invalid_idempotent_request", 409))).toMatchObject({ kind: "validation", keyReuse: true })
    expect(classifyFailure(err("validation_error", 422)).keyReuse).toBeUndefined()
  })

  it("caps the message and never leaves it empty", () => {
    const long = classifyFailure({ name: "validation_error", statusCode: 422, message: "x".repeat(1000) })
    expect(long.message).toHaveLength(300)
    expect(classifyFailure({ name: "validation_error", statusCode: 422, message: "" }).message).toBe("validation_error")
  })
})

describe("withTimeout", () => {
  it("gives the answer when it comes in time", async () => {
    const answer = await withTimeout(Promise.resolve("ok"), 1000)
    expect(isTimedOut(answer)).toBe(false)
    expect(answer).toBe("ok")
  })

  it("stops waiting for a call that does not answer", async () => {
    vi.useFakeTimers()
    try {
      const never = new Promise<string>(() => {})
      const waiting = withTimeout(never, 25_000)
      await vi.advanceTimersByTimeAsync(25_000)
      expect(isTimedOut(await waiting)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("passes a failure through", async () => {
    await expect(withTimeout(Promise.reject(new Error("boom")), 1000)).rejects.toThrow("boom")
  })
})

describe("mailDomain", () => {
  it("is null when unset, so sending is refused", () => {
    vi.stubEnv("MAILINGS_FROM_DOMAIN", "")
    expect(mailDomain()).toBeNull()
    expect(isConfigured()).toBe(false)
    expect(getTransport()).toBeNull()
  })

  it("accepts a plain host name and lower-cases it", () => {
    vi.stubEnv("MAILINGS_FROM_DOMAIN", " Mail.Example.org ")
    expect(mailDomain()).toBe("mail.example.org")
  })

  it("refuses anything that is not a plain host name", () => {
    for (const bad of ["https://mail.example.org", "mail.example.org/x", "localhost", "a@b.org", "mail..example.org", "-x.org"]) {
      vi.stubEnv("MAILINGS_FROM_DOMAIN", bad)
      expect(mailDomain()).toBeNull()
    }
  })
})

describe("getTransport", () => {
  it("needs a key as well as a domain", () => {
    vi.stubEnv("MAILINGS_FROM_DOMAIN", "mail.example.org")
    vi.stubEnv("RESEND_API_KEY", "")
    vi.stubEnv("MAILINGS_TRANSPORT", "")
    expect(isConfigured()).toBe(false)
    expect(getTransport()).toBeNull()
  })

  it("uses the mail service when both are set", () => {
    vi.stubEnv("MAILINGS_FROM_DOMAIN", "mail.example.org")
    vi.stubEnv("RESEND_API_KEY", "re_test_placeholder")
    vi.stubEnv("MAILINGS_TRANSPORT", "")
    expect(getTransport()?.name).toBe("resend")
  })

  it("uses the recorder only on the local stack and never in a production build", () => {
    vi.stubEnv("MAILINGS_FROM_DOMAIN", "mail.example.org")
    vi.stubEnv("RESEND_API_KEY", "re_test_placeholder")
    vi.stubEnv("MAILINGS_TRANSPORT", "capture")

    vi.stubEnv("NODE_ENV", "test")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321")
    expect(getTransport()?.name).toBe("capture")

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://abc.supabase.co")
    expect(getTransport()?.name).toBe("resend")

    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321")
    vi.stubEnv("NODE_ENV", "production")
    expect(getTransport()?.name).toBe("resend")
  })
})

describe("the recorder", () => {
  const email = (to: string) => ({
    from: '"A" <a@mail.example.org>',
    to,
    replyTo: "a@example.org",
    subject: "s",
    html: "<p>h</p>",
    text: "t",
    headers: {},
  })

  function recorder() {
    vi.stubEnv("MAILINGS_FROM_DOMAIN", "mail.example.org")
    vi.stubEnv("MAILINGS_TRANSPORT", "capture")
    vi.stubEnv("NODE_ENV", "test")
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:55321")
    const t = getTransport()
    if (!t) throw new Error("no transport")
    return t
  }

  it("gives one id per email, the same ids when the same key is retried", async () => {
    const t = recorder()
    const first = await t.sendBatch([email("a@x.org"), email("b@x.org")], "k1")
    const again = await t.sendBatch([email("a@x.org"), email("b@x.org")], "k1")
    expect(first).toEqual({ ok: true, ids: ["captured:k1:0", "captured:k1:1"] })
    expect(again).toEqual(first)
  })

  it("can refuse an address or be unreachable, for the failure paths", async () => {
    const t = recorder()
    expect(await t.sendBatch([email("a@x.org"), email("refuse.me@x.org")], "k")).toMatchObject({ ok: false, kind: "validation" })
    expect(await t.sendBatch([email("flaky.me@x.org")], "k")).toMatchObject({ ok: false, kind: "retry" })
    expect(await t.sendOne(email("refuse.me@x.org"), "k")).toMatchObject({ ok: false, kind: "validation" })
    expect(await t.sendBatch([email("busy.me@x.org")], "k")).toMatchObject({ ok: false, kind: "busy" })
    expect(await t.sendOne(email("busy.me@x.org"), "k")).toMatchObject({ ok: false, kind: "busy" })
    expect(await t.sendOne(email("a@x.org"), "k2")).toEqual({ ok: true, id: "captured:k2" })
  })
})
