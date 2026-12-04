/**
 * Who a group email says it is from. Pure.
 */

import { isEmail } from "./links"
import type { FromStyle, SenderIdentity, SenderSettings } from "./types"

/**
 * Local parts an organisation must never get on the shared Vantage mail
 * domain: role addresses mail providers treat specially, and names that would
 * read as Vantage itself.
 */
const RESERVED = new Set([
  "abuse",
  "admin",
  "administrator",
  "billing",
  "bounce",
  "bounces",
  "hello",
  "help",
  "hostmaster",
  "info",
  "mail",
  "mailer-daemon",
  "no-reply",
  "noreply",
  "postmaster",
  "root",
  "security",
  "support",
  "team",
  "unsubscribe",
  "vantage",
  "webmaster",
])

/** A safe mail address local part from an organisation's name: 3 to 40 of a-z, 0-9 and single hyphens. */
export function slugify(orgName: string): string {
  let s = String(orgName ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "")
  if (!s) return "org"
  if (s.length < 3 || RESERVED.has(s)) s = `${s}-org`
  return s
}

/** The lower-cased domain of an address, or null when it is not an address. */
export function domainOf(email: string): string | null {
  const s = String(email ?? "").trim()
  if (!isEmail(s)) return null
  return s.slice(s.indexOf("@") + 1).toLowerCase()
}

/** A plain host name with at least one dot: no scheme, path or port. */
export function isDomain(raw: string): boolean {
  if (typeof raw !== "string") return false
  const s = raw.trim()
  if (s.length === 0 || s.length > 253 || !s.includes(".")) return false
  const labels = s.split(".")
  const ok = labels.every((l) => l.length > 0 && l.length <= 63 && /^[A-Za-z0-9-]+$/.test(l) && !l.startsWith("-") && !l.endsWith("-"))
  return ok && !/^\d+$/.test(labels[labels.length - 1])
}

export function buildIdentity(input: {
  style: FromStyle
  userName: string
  userEmail: string
  settings: SenderSettings
  platformDomain: string
}): SenderIdentity {
  const { style, settings } = input
  const userName = input.userName.trim()
  const userEmail = input.userEmail.trim()
  const fromName = style === "person" && userName ? `${userName}, ${settings.senderName}` : settings.senderName
  const own = settings.ownDomain ? settings.ownDomain.toLowerCase() : null
  const fromEmail = own && own === domainOf(userEmail) ? userEmail : `${settings.slug}@${input.platformDomain}`
  return { fromName, fromEmail, replyTo: userEmail }
}

/** A display name that cannot break out of a header or its quotes. */
export function headerSafeName(raw: string): string {
  const s = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>"\\]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)
    .trim()
  return s || "Vantage"
}

/** `"Name" <address>` for the From header; "" when the address is not valid (the caller refuses to send). */
export function formatFrom(identity: SenderIdentity): string {
  if (!isEmail(identity.fromEmail)) return ""
  return `"${headerSafeName(identity.fromName)}" <${identity.fromEmail}>`
}
