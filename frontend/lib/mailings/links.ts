/**
 * Addresses and links, checked conservatively. Anything that fails these checks
 * never reaches an email header or an href. Pure.
 */

import { MAX_URL } from "./caps"

// Whitespace and control characters (C0, DEL, C1).
const SPACE_OR_CONTROL = /[\s\u0000-\u001f\u007f-\u009f]/
const BAD_EMAIL_CHARS = /[\s,;<>"'()[\]\\\u0000-\u001f\u007f-\u009f]/

export function isEmail(raw: string): boolean {
  if (typeof raw !== "string" || raw.length > 254 || BAD_EMAIL_CHARS.test(raw)) return false
  const at = raw.indexOf("@")
  if (at <= 0 || at !== raw.lastIndexOf("@")) return false
  const local = raw.slice(0, at)
  const domain = raw.slice(at + 1)
  if (local.length > 64 || local.startsWith(".") || local.endsWith(".") || local.includes("..")) return false
  if (!domain.includes(".")) return false
  return domain.split(".").every((label) => label.length > 0 && label.length <= 63 && /^[A-Za-z0-9-]+$/.test(label) && !label.startsWith("-") && !label.endsWith("-"))
}

export function normaliseEmail(raw: string): { email: string; key: string } | null {
  if (typeof raw !== "string") return null
  const email = raw.trim()
  return isEmail(email) ? { email, key: email.toLowerCase() } : null
}

/** Typed or pasted addresses: `a@b.org, c@d.org`, one per line, or `Name <a@b.org>`. */
export function parseEmailList(raw: string): { valid: string[]; invalid: string[] } {
  const valid: string[] = []
  const invalid: string[] = []
  const seen = new Set<string>()
  const seenBad = new Set<string>()
  // "Name <a@b.org>" becomes "a@b.org"; the name has no "@" so neighbours are not swallowed.
  const flattened = String(raw ?? "").replace(/(?<![^\s,;])(?:"[^"]*"\s*|(?:[^\s,;<>@"]+\s+)*)<([^<>]*)>/g, " $1 ")
  for (const token of flattened.split(/[,;\s]+/)) {
    if (!token) continue
    const n = normaliseEmail(token)
    if (n) {
      if (!seen.has(n.key)) {
        seen.add(n.key)
        valid.push(n.email)
      }
    } else if (!seenBad.has(token)) {
      seenBad.add(token)
      invalid.push(token)
    }
  }
  return { valid, invalid }
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw)
  } catch {
    return null
  }
}

/** An http or https address, normalised; null for anything else. */
export function safeHttpUrl(raw: string): string | null {
  if (typeof raw !== "string") return null
  const s = raw.trim()
  if (!s || s.length > MAX_URL || SPACE_OR_CONTROL.test(s) || !/^https?:\/\//i.test(s)) return null
  const url = parseUrl(s)
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return null
  if (!url.hostname || url.username || url.password) return null
  return url.href
}

/** http, https or a plain `mailto:address` (no query); null for anything else. */
export function safeHref(raw: string): string | null {
  if (typeof raw !== "string") return null
  const s = raw.trim()
  if (!s || s.length > MAX_URL || SPACE_OR_CONTROL.test(s)) return null
  if (/^mailto:/i.test(s)) {
    if (s.includes("?") || s.includes("#")) return null
    const url = parseUrl(s)
    if (!url || url.protocol !== "mailto:" || url.search || url.hash) return null
    let address: string
    try {
      address = decodeURIComponent(url.pathname)
    } catch {
      return null
    }
    return isEmail(address) ? url.href : null
  }
  return safeHttpUrl(s)
}

const URL_IN_TEXT = /https?:\/\/[^\s<>"]+/gi
const TRAILING = /[.,;:!?)]/

/** Splits plain text into runs; only http(s) addresses become links. */
export function linkify(text: string): Array<{ text: string; href: string | null }> {
  const runs: Array<{ text: string; href: string | null }> = []
  const pushText = (t: string) => {
    if (!t) return
    const prev = runs[runs.length - 1]
    if (prev && prev.href === null) prev.text += t
    else runs.push({ text: t, href: null })
  }
  let last = 0
  for (const m of text.matchAll(URL_IN_TEXT)) {
    const start = m.index ?? 0
    let url = m[0]
    while (url.length > 0 && TRAILING.test(url[url.length - 1])) url = url.slice(0, -1)
    pushText(text.slice(last, start))
    const href = url ? safeHttpUrl(url) : null
    if (href) {
      runs.push({ text: url, href })
      pushText(m[0].slice(url.length))
    } else {
      pushText(m[0])
    }
    last = start + m[0].length
  }
  pushText(text.slice(last))
  return runs
}

/** A base64url-encoded 32-byte value. */
export function isToken(raw: string): boolean {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{43}$/.test(raw)
}

export function unsubscribeLinks(appUrl: string, token: string): { page: string; oneClick: string } {
  const base = appUrl.replace(/\/+$/, "")
  return { page: `${base}/unsubscribe/${token}`, oneClick: `${base}/api/mailings/unsubscribe?t=${token}` }
}

export function unsubscribeHeaders(oneClickUrl: string): Record<string, string> {
  return { "List-Unsubscribe": `<${oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
}
