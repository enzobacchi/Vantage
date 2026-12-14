/**
 * Every sentence on the v2 Settings pages (release 3a), and the ones built from dates and
 * numbers. Pure and unit-tested. Spec: `design-system/vantage/pages/settings.md`.
 */

import type { SettingsRole } from "./nav"

export const SUPPORT_EMAIL = "support@vantagedonorai.com"

/** One source for Profile, Team and the invite panel. */
export const ROLE_MEANING: Record<SettingsRole, string> = {
  owner: "Everything, including the organisation's details and deleting it.",
  admin: "Everything except the organisation's details and deleting it.",
  member:
    "Works with people and gifts. Can't invite, change billing, send group emails, or rename funds, tags and fields.",
}

export const ROLE_NAME: Record<SettingsRole, string> = { owner: "Owner", admin: "Admin", member: "Member" }

/** The line under each page title. */
export const PAGE_LINE = {
  profile: "How you appear to your team.",
  organization: "Your organisation's details. They appear on year-end statements and in emails to your team.",
  apiKeys: "Keys let other software read your data. Only connect software you trust.",
  activityManager: "Changes made in Vantage, newest first.",
  activityMember: "Your own changes. Owners and admins see everyone's.",
} as const

export function notificationsLine(email: string): string {
  return email
    ? `Emails Vantage sends to you at ${email}. Your choices don't change anyone else's.`
    : "Emails Vantage sends to you. Your choices don't change anyone else's."
}

export function teamLine(orgName: string | null): string {
  return orgName ? `Who can use Vantage for ${orgName}.` : "Who can use Vantage for your organisation."
}

export const WHO_CAN = {
  owners: "Only owners can change these.",
  invite: "Only owners and admins can invite people.",
} as const

export const SAVED = "Saved."
export const SWITCH_FAILED = "Couldn't save that. Try again."

/** The five email switches, in order. Each line says exactly when it sends. */
export const NOTIFICATION_SWITCHES = [
  {
    key: "email_new_donation",
    name: "A new gift",
    line: "When someone on your team adds a gift in Vantage. Gifts from QuickBooks don't send this.",
  },
  {
    key: "email_donor_milestone",
    name: "A giving milestone",
    line: "When someone's giving passes $1,000, $5,000, $10,000, $25,000, $50,000 or $100,000.",
  },
  {
    key: "email_weekly_digest",
    name: "The Monday summary",
    line: "A short email each Monday morning about the week before.",
  },
  {
    key: "email_team_activity",
    name: "Someone joins the team",
    line: "When someone is invited to your organisation.",
  },
  {
    key: "email_system_alerts",
    name: "Something needs fixing",
    line: "When QuickBooks stops syncing or a payment fails.",
  },
] as const

export type NotificationKey = (typeof NOTIFICATION_SWITCHES)[number]["key"]

export function movingLine(home: string): string {
  return `This is moving to ${home}.`
}

// ── Dates ────────────────────────────────────────────────────────────────────

function parts(iso: string, timeZone?: string): { y: number; m: string; d: number; key: string } | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  const f = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "long", day: "numeric" })
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]))
  return { y: Number(p.year), m: p.month, d: Number(p.day), key: `${p.year}-${p.month}-${p.day}` }
}

function dayBefore(now: Date): Date {
  return new Date(now.getTime() - 24 * 60 * 60 * 1000)
}

/** "December 4", or "December 4, 2025" outside the current year. */
export function dayLabel(iso: string, now: Date, timeZone?: string): string {
  const p = parts(iso, timeZone)
  const n = parts(now.toISOString(), timeZone)
  if (!p || !n) return ""
  return p.y === n.y ? `${p.m} ${p.d}` : `${p.m} ${p.d}, ${p.y}`
}

/** "Joined March 2026". */
export function joinedLine(iso: string, timeZone?: string): string {
  const p = parts(iso, timeZone)
  return p ? `Joined ${p.m} ${p.y}` : ""
}

/** "Sent December 9, link works until December 11". */
export function inviteLine(createdAt: string, expiresAt: string, now: Date, timeZone?: string): string {
  return `Sent ${dayLabel(createdAt, now, timeZone)}, link works until ${dayLabel(expiresAt, now, timeZone)}`
}

/** "Made December 2 by Jane", or "Made December 2" when the maker is not known. */
export function keyMadeLine(createdAt: string, byName: string | null, now: Date, timeZone?: string): string {
  const day = dayLabel(createdAt, now, timeZone)
  return byName ? `Made ${day} by ${byName}` : `Made ${day}`
}

/** "Last used today", "Last used yesterday", "Last used December 4" or "Never used". */
export function lastUsedLine(lastUsedAt: string | null, now: Date, timeZone?: string): string {
  if (!lastUsedAt) return "Never used"
  const when = parts(lastUsedAt, timeZone)
  if (!when) return "Never used"
  if (when.key === parts(now.toISOString(), timeZone)?.key) return "Last used today"
  if (when.key === parts(dayBefore(now).toISOString(), timeZone)?.key) return "Last used yesterday"
  return `Last used ${dayLabel(lastUsedAt, now, timeZone)}`
}

/** "Today at 2:14 pm", "Yesterday at 9:05 am", then "December 4". */
export function activityWhen(iso: string, now: Date, timeZone?: string): string {
  const when = parts(iso, timeZone)
  if (!when) return ""
  const time = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" })
    .format(new Date(iso))
    .replace("AM", "am")
    .replace("PM", "pm")
  if (when.key === parts(now.toISOString(), timeZone)?.key) return `Today at ${time}`
  if (when.key === parts(dayBefore(now).toISOString(), timeZone)?.key) return `Yesterday at ${time}`
  return dayLabel(iso, now, timeZone)
}

/** "Showing 1–25 of 312"; "Showing 0 of 0" never shows (the empty state does). */
export function showingLine(page: number, pageSize: number, total: number): string {
  const first = page * pageSize + 1
  const last = Math.min(total, (page + 1) * pageSize)
  return `Showing ${first}–${last} of ${total}`
}

// ── Checks ───────────────────────────────────────────────────────────────────

export const ORG_NAME_MAX = 120
export const TAX_WORDING_MAX = 600
export const API_KEYS_MAX = 10

/** An EIN as 12-3456789; empty is allowed. */
export function einProblem(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  return /^\d{2}-\d{7}$/.test(v) ? null : "Write the tax ID as 12-3456789."
}

export function orgNameProblem(value: string): string | null {
  const v = value.trim()
  if (!v) return "Your organisation needs a name."
  if (v.length > ORG_NAME_MAX) return `Keep the name under ${ORG_NAME_MAX} characters.`
  return null
}
