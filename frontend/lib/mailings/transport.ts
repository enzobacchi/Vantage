import { Resend } from "resend"

/**
 * The one place group email leaves Vantage. Server-only.
 *
 * Group email goes through the mail service (Resend), never through a person's
 * Gmail: Gmail caps and locks accounts that send in bulk. Each call carries a
 * retry key the service remembers for 24 hours, so a batch that is retried
 * after a dropped connection is not sent twice.
 *
 * Nothing here decides who gets an email or whether the caller may send: that
 * is `app/actions/mailings.ts`. This file only delivers what it is handed and
 * says plainly how a failure should be treated:
 *
 *   "validation"  the service refused the content or an address; retrying the
 *                 same thing will not help (for a batch: send its emails one
 *                 by one to find which);
 *   "retry"       it is not known whether anything was sent (network, no
 *                 answer in time, service error, a retry racing the original);
 *                 try again later with the SAME key;
 *   "busy"        the service turned the request away for arriving too fast,
 *                 before looking at it: nothing was sent by this call;
 *   "config"      this server cannot send at all (no key, no mail domain, the
 *                 domain is not verified, the service's quota is used up).
 *
 * Every call gives up waiting after `CALL_TIMEOUT_MS` and reports "retry": the
 * request may still arrive, so only the same key may be used for it again.
 */

export interface OutgoingEmail {
  /** `"Name" <address>`, already made header-safe by `formatFrom`. */
  from: string
  to: string
  replyTo: string
  subject: string
  html: string
  text: string
  headers: Record<string, string>
}

export type SendFailureKind = "validation" | "retry" | "busy" | "config"

/** How long one call to the mail service may take before it is treated as unanswered. */
export const CALL_TIMEOUT_MS = 25_000

export type SendFailure = {
  ok: false
  kind: SendFailureKind
  message: string
  /**
   * The service has seen this retry key before with DIFFERENT content, so an
   * earlier call under the key may have been delivered. Never re-send these
   * under a new key.
   */
  keyReuse?: true
}

/** `ids[i]` is the service's id for `emails[i]`. */
export type BatchResult = { ok: true; ids: string[] } | SendFailure

export type OneResult = { ok: true; id: string } | SendFailure

export interface Transport {
  readonly name: "resend" | "capture"
  /** Up to 100 emails, all or nothing. */
  sendBatch(emails: readonly OutgoingEmail[], idempotencyKey: string): Promise<BatchResult>
  sendOne(email: OutgoingEmail, idempotencyKey: string): Promise<OneResult>
}

const HOST = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/

/**
 * The domain group email is sent from when an organisation has not set up its
 * own (`MAILINGS_FROM_DOMAIN`, e.g. "mail.vantagedonorai.com"). Null when it
 * is unset or not a plain host name: sending is then refused everywhere, which
 * also makes the variable the off switch.
 */
export function mailDomain(): string | null {
  const raw = (process.env.MAILINGS_FROM_DOMAIN ?? "").trim().toLowerCase()
  return HOST.test(raw) ? raw : null
}

/**
 * Browser tests replace the mail service with a recorder that sends nothing.
 * Honoured only when ALL of these hold, so it can never switch on in
 * production: the variable is set, this is not a production build, and the
 * database is the local stack.
 */
function captureRequested(): boolean {
  if (process.env.MAILINGS_TRANSPORT !== "capture") return false
  if (process.env.NODE_ENV === "production") return false
  try {
    const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]"
  } catch {
    return false
  }
}

/** Whether this server can send group email at all. */
export function isConfigured(): boolean {
  if (!mailDomain()) return false
  return captureRequested() || Boolean(process.env.RESEND_API_KEY)
}

/** Null when this server cannot send (see `isConfigured`). */
export function getTransport(): Transport | null {
  if (!mailDomain()) return null
  if (captureRequested()) return captureTransport
  const apiKey = process.env.RESEND_API_KEY
  return apiKey ? resendTransport(apiKey) : null
}

// ── The mail service ────────────────────────────────────────────────────────

type ServiceError = { name: string; message: string; statusCode: number | null }

/**
 * How to treat a refusal from the service. Anything not recognised is "retry":
 * the caller then leaves the batch claimed and tries again with the same key,
 * which is the safe side (the service de-duplicates on the key).
 */
export function classifyFailure(error: ServiceError): SendFailure {
  const { name, statusCode } = error
  const message = String(error.message ?? "").slice(0, 300) || name

  // The key is missing, wrong, restricted, or the plan's quota is spent.
  if (
    name === "missing_api_key" ||
    name === "invalid_api_key" ||
    name === "restricted_api_key" ||
    name === "invalid_access" ||
    name === "monthly_quota_exceeded" ||
    name === "daily_quota_exceeded" ||
    statusCode === 401
  ) {
    return { ok: false, kind: "config", message }
  }
  // An unverified sending domain comes back as 403: nothing will go until it is fixed.
  if (statusCode === 403) return { ok: false, kind: "config", message }

  // Same key, different content: the email changed between tries. Never sent again automatically.
  if (name === "invalid_idempotent_request") return { ok: false, kind: "validation", message, keyReuse: true }

  // The original request with this key is still in flight: it may yet be delivered.
  if (name === "concurrent_idempotent_requests") return { ok: false, kind: "retry", message }

  // Too fast: turned away before the request was looked at.
  if (name === "rate_limit_exceeded" || statusCode === 429) return { ok: false, kind: "busy", message }

  if (
    name === "validation_error" ||
    name === "invalid_from_address" ||
    name === "invalid_parameter" ||
    name === "missing_required_field" ||
    name === "invalid_attachment" ||
    name === "invalid_idempotency_key" ||
    statusCode === 400 ||
    statusCode === 422
  ) {
    return { ok: false, kind: "validation", message }
  }

  return { ok: false, kind: "retry", message }
}

function toPayload(email: OutgoingEmail) {
  return {
    from: email.from,
    to: [email.to],
    replyTo: email.replyTo,
    subject: email.subject,
    html: email.html,
    text: email.text,
    headers: email.headers,
  }
}

const TIMED_OUT = Symbol("timed out")

/**
 * The call's answer, or `TIMED_OUT` once `ms` have passed. The request itself
 * is not cancelled (it may already be on its way), only no longer waited for.
 */
export async function withTimeout<T>(call: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms)
  })
  try {
    return await Promise.race([call, late])
  } finally {
    clearTimeout(timer)
  }
}

export function isTimedOut(value: unknown): value is typeof TIMED_OUT {
  return value === TIMED_OUT
}

const NO_ANSWER: SendFailure = { ok: false, kind: "retry", message: "The mail service did not answer in time." }

function resendTransport(apiKey: string): Transport {
  const resend = new Resend(apiKey)
  return {
    name: "resend",
    async sendBatch(emails, idempotencyKey) {
      if (emails.length === 0) return { ok: true, ids: [] }
      if (emails.length > 100) return { ok: false, kind: "validation", message: "A batch holds 100 emails at most." }
      try {
        // Resend returns `{ error }` rather than throwing; both paths are handled.
        const answer = await withTimeout(resend.batch.send(emails.map(toPayload), { idempotencyKey }), CALL_TIMEOUT_MS)
        if (isTimedOut(answer)) return NO_ANSWER
        const { data, error } = answer
        if (error) return classifyFailure(error)
        const ids = (data?.data ?? []).map((row) => row.id)
        // One id per email, in order, or we cannot say who got what.
        if (ids.length !== emails.length || ids.some((id) => typeof id !== "string" || id === "")) {
          return { ok: false, kind: "retry", message: "The mail service's answer did not match the batch." }
        }
        return { ok: true, ids }
      } catch (e) {
        return { ok: false, kind: "retry", message: e instanceof Error ? e.message.slice(0, 300) : "Network error" }
      }
    },
    async sendOne(email, idempotencyKey) {
      try {
        const answer = await withTimeout(resend.emails.send(toPayload(email), { idempotencyKey }), CALL_TIMEOUT_MS)
        if (isTimedOut(answer)) return NO_ANSWER
        const { data, error } = answer
        if (error) return classifyFailure(error)
        if (!data?.id) return { ok: false, kind: "retry", message: "The mail service returned no id." }
        return { ok: true, id: data.id }
      } catch (e) {
        return { ok: false, kind: "retry", message: e instanceof Error ? e.message.slice(0, 300) : "Network error" }
      }
    },
  }
}

// ── The recorder (browser tests on the local stack only) ────────────────────

/**
 * Sends nothing. Ids are derived from the retry key, so a retried batch gets
 * the same ids, as the real service would give. Two addresses misbehave on
 * purpose so tests can reach the failure paths:
 *   local part starting "refuse."  → the service refuses that address;
 *   local part starting "flaky."   → the service is unreachable;
 *   local part starting "busy."    → the service says "too fast".
 */
const captureTransport: Transport = {
  name: "capture",
  async sendBatch(emails, idempotencyKey) {
    if (emails.some((e) => e.to.toLowerCase().startsWith("flaky."))) {
      return { ok: false, kind: "retry", message: "Recorder: unreachable." }
    }
    if (emails.some((e) => e.to.toLowerCase().startsWith("busy."))) {
      return { ok: false, kind: "busy", message: "Recorder: too fast." }
    }
    if (emails.some((e) => e.to.toLowerCase().startsWith("refuse."))) {
      return { ok: false, kind: "validation", message: "Recorder: an address was refused." }
    }
    return { ok: true, ids: emails.map((_, i) => `captured:${idempotencyKey}:${i}`) }
  },
  async sendOne(email, idempotencyKey) {
    const to = email.to.toLowerCase()
    if (to.startsWith("flaky.")) return { ok: false, kind: "retry", message: "Recorder: unreachable." }
    if (to.startsWith("busy.")) return { ok: false, kind: "busy", message: "Recorder: too fast." }
    if (to.startsWith("refuse.")) return { ok: false, kind: "validation", message: "Recorder: this address was refused." }
    return { ok: true, id: `captured:${idempotencyKey}` }
  },
}
