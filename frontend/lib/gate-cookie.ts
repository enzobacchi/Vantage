/**
 * The request gate's memory of "this person may use the app" (frontend/proxy.ts).
 *
 * The proxy runs near the visitor, not next to the database, so asking the database whether
 * the person's plan is in good standing costs about a quarter of a second on every request.
 * Once the answer is "yes", the proxy keeps it for five minutes in a cookie signed with a
 * server secret, and asks again only when the cookie is missing, expired, for someone else, or
 * not signed by us. Only "yes" is remembered: a blocked person is asked every time, so paying
 * unlocks the app on the next request. The price, agreed by Enzo on 2026-12-07: a plan that
 * lapses takes up to five minutes to lock the app.
 *
 * Format: `v1.<user id>.<expires, ms since epoch>.<HMAC-SHA256, base64url>`. WebCrypto only,
 * so it runs in any runtime the proxy may use.
 */

export const GATE_COOKIE_NAME = "vantage_gate"
export const GATE_COOKIE_TTL_MS = 5 * 60 * 1000

const VERSION = "v1"
const encoder = new TextEncoder()
const keys = new Map<string, Promise<CryptoKey>>()

/** The server secret the cookie is signed with, or undefined when none is configured. */
export function gateCookieSecret(): string | undefined {
  return process.env.ENCRYPTION_KEY || undefined
}

function hmacKey(secret: string): Promise<CryptoKey> {
  let key = keys.get(secret)
  if (!key) {
    // Derived, not the encryption key itself, so the two uses never share a key.
    key = crypto.subtle
      .digest("SHA-256", encoder.encode(`vantage-gate-cookie:${secret}`))
      .then((raw) => crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]))
    keys.set(secret, key)
  }
  return key
}

function toBase64Url(bytes: ArrayBuffer): string {
  let text = ""
  for (const b of new Uint8Array(bytes)) text += String.fromCharCode(b)
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null
  try {
    const text = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
    const bytes = new Uint8Array(new ArrayBuffer(text.length))
    for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i)
    return bytes
  } catch {
    return null
  }
}

/** A cookie value that lets `userId` through until `now` plus five minutes. */
export async function signGateCookie(userId: string, now: number, secret: string): Promise<string> {
  const body = `${VERSION}.${userId}.${now + GATE_COOKIE_TTL_MS}`
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body))
  return `${body}.${toBase64Url(signature)}`
}

/**
 * True only for a cookie we signed, for this person, that has not expired and does not claim
 * to last longer than the limit. Anything else, including no secret, is false.
 */
export async function readGateCookie(
  value: string | undefined,
  userId: string,
  now: number,
  secret: string | undefined
): Promise<boolean> {
  if (!value || !secret) return false
  const parts = value.split(".")
  if (parts.length !== 4) return false
  const [version, cookieUser, expiresText, signatureText] = parts
  if (version !== VERSION || cookieUser !== userId || !/^\d{1,16}$/.test(expiresText)) return false
  const expires = Number(expiresText)
  if (!(expires > now) || expires > now + GATE_COOKIE_TTL_MS) return false
  const signature = fromBase64Url(signatureText)
  if (!signature) return false
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      signature,
      encoder.encode(`${version}.${cookieUser}.${expiresText}`)
    )
  } catch {
    return false
  }
}
