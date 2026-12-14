/**
 * The two emails sent when someone starts a new organisation (design:
 * docs/superpowers/specs/2026-12-08-signup-follow-up-design.md):
 *
 * - Enzo's welcome to them: a personal note, plain on purpose (no banner, button or card), so it
 *   reads as typed by a person and lands in the main inbox. His photo sits in the signature.
 * - A heads-up to Enzo, so he can write or call while they are still trying Vantage.
 * - Later, from the daily trial run: a note to Enzo when a trial has no donors a few days in.
 *
 * Every value the signup typed is escaped. Pure: no sending here (see send.ts).
 */

import { EMAIL_SANS, esc } from "@/lib/signed-out/email-layout"
import type { TrialTier } from "@/lib/subscription"

import { phoneHref } from "./phone"

export type Email = { subject: string; html: string; text: string }

const INK = "#14132E"
const INK_SOFT = "#55546E"
const INDIGO = "#312E81"

/** What createFirstOrganization calls an organisation whose signup gave no name. */
const GENERIC_ORG_NAMES = new Set(["my organization"])

const TEST_DOMAINS = new Set(["example.com", "example.org", "example.net"])
const TEST_SUFFIXES = [".local", ".test", ".example", ".invalid"]

/** Test and demo logins get neither email. */
export function isTestAddress(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").pop() ?? ""
  return TEST_DOMAINS.has(domain) || TEST_SUFFIXES.some((suffix) => domain.endsWith(suffix))
}

/** The booking page from FOUNDER_BOOKING_URL: an https address, or null. */
export function cleanBookingUrl(raw: string | undefined): string | null {
  const value = raw?.trim()
  if (!value) return null
  try {
    return new URL(value).protocol === "https:" ? value : null
  } catch {
    return null
  }
}

function realOrgName(orgName: string | null): string | null {
  const name = orgName?.trim()
  return name && !GENERIC_ORG_NAMES.has(name.toLowerCase()) ? name : null
}

function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, " ").trim()
}

function trialEndDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

/** One paragraph of a plain note from Enzo. `html` must already be escaped. */
export const noteParagraph = (html: string, color = INK) =>
  `<p style="margin:0 0 16px;font-family:${EMAIL_SANS};font-size:16px;line-height:26px;color:${color};">${html}</p>`
const p = noteParagraph

/** Enzo's signature with his photo, shared by every note sent in his name. */
export function founderSignatureHtml(photoUrl: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 24px;"><tr>
<td style="padding:0 12px 0 0;vertical-align:middle;"><img src="${esc(photoUrl)}" width="48" height="48" alt="Enzo" style="display:block;width:48px;height:48px;border-radius:50%;border:0;"></td>
<td style="vertical-align:middle;font-family:${EMAIL_SANS};font-size:15px;line-height:22px;color:${INK};"><strong>Enzo</strong><br><span style="color:${INK_SOFT};">Founder, Vantage</span></td>
</tr></table>`
}

export function founderWelcomeEmail(input: {
  firstName: string | null
  orgName: string | null
  trialEndsAt: string
  trialDurationDays: number
  signInUrl: string
  photoUrl: string
  /** Enzo's booking page, already checked by cleanBookingUrl; null leaves the link out. */
  bookingUrl: string | null
}): Email {
  const firstName = input.firstName ? oneLine(input.firstName) : ""
  const org = realOrgName(input.orgName)
  const endDate = trialEndDate(input.trialEndsAt)

  const greeting = firstName ? `Hi ${firstName},` : "Hi there,"
  const intro = `I'm Enzo, and I built Vantage. I saw that ${org ? oneLine(org) : "you"} just joined, and I wanted to say hello myself.`
  const offer =
    "Every organisation keeps its donors somewhere different: a spreadsheet, QuickBooks, an old database. Whatever you use today, I'd love to help you get set up so Vantage works for you from the first day."
  // Never ask for the donor list by email: names, addresses and giving would sit in an inbox.
  const reply = "Just reply and tell me what you use."
  const call = "If it's easier, we can bring your list in together on a quick call"
  const readsReplies = "I read every reply myself."
  const booking = input.bookingUrl
  const ask = booking
    ? `${reply} ${call} (pick a time that suits you: ${booking}). ${readsReplies}`
    : `${reply} ${call}. ${readsReplies}`
  const htmlAsk = booking
    ? `${esc(reply)} ${esc(call)}: <a href="${esc(booking)}" style="color:${INDIGO};">pick a time that suits you</a>. ${esc(readsReplies)}`
    : esc(ask)
  const ps = `P.S. Your ${input.trialDurationDays}-day trial runs until ${endDate}, with no card needed. You can sign in any time at`

  const htmlIntro = `I'm Enzo, and I built Vantage. I saw that ${org ? esc(oneLine(org)) : "you"} just joined, and I wanted to say hello myself.`
  const signature = founderSignatureHtml(input.photoUrl)

  const html = `<div style="max-width:560px;font-family:${EMAIL_SANS};color:${INK};">
${p(esc(greeting))}
${p(htmlIntro)}
${p(esc(offer))}
${p(htmlAsk)}
${signature}
${p(`${esc(ps)} <a href="${esc(input.signInUrl)}" style="color:${INDIGO};">${esc(input.signInUrl)}</a>.`, INK_SOFT)}
</div>`

  const text = [greeting, intro, offer, ask, "Enzo\nFounder, Vantage", `${ps} ${input.signInUrl}.`].join("\n\n")

  return {
    subject: firstName ? `Welcome to Vantage, ${firstName}` : "Welcome to Vantage",
    html,
    text,
  }
}

const SIZE_LABELS: Record<TrialTier, string> = {
  essentials: "Small (up to 1,000 donors)",
  growth: "Medium (1,000 – 5,000 donors)",
  pro: "Large (5,000 – 10,000 donors)",
}

export function signupHeadsUpEmail(input: {
  fullName: string | null
  email: string
  phone: string | null
  orgName: string | null
  trialTier: TrialTier | null
  signedUpAt: Date
}): Email {
  const name = input.fullName ? oneLine(input.fullName) : ""
  const org = realOrgName(input.orgName)
  const email = oneLine(input.email)
  const when = input.signedUpAt.toLocaleString("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "America/New_York",
  })
  const size = input.trialTier ? SIZE_LABELS[input.trialTier] : "not given"

  const subject = org
    ? `New signup: ${oneLine(org)}${name ? ` (${name})` : ""}`
    : `New signup: ${name || email}`

  const rows: Array<[string, string, string]> = [
    ["Name", name || "not given", esc(name || "not given")],
    ["Organisation", org ?? "not given", esc(org ?? "not given")],
    emailRow(email),
    phoneRow(input.phone),
    ["Size picked", size, esc(size)],
    ["Signed up", `${when} ET`, esc(`${when} ET`)],
  ]

  const lead = "Someone just started a Vantage trial. A welcome email is on its way to them; reply to this one to write to them directly."
  return { subject, ...factsEmail(lead, rows) }
}

/** A short note to Enzo: one lead line, then "Label: value" lines. Rows are [label, plain, html]. */
function factsEmail(lead: string, rows: Array<[string, string, string]>): { html: string; text: string } {
  const html = `<div style="max-width:560px;font-family:${EMAIL_SANS};color:${INK};">
${p(esc(lead))}
${rows.map(([label, , value]) => `<div style="margin:0 0 6px;font-family:${EMAIL_SANS};font-size:16px;line-height:24px;color:${INK};"><strong>${esc(label)}:</strong> ${value}</div>`).join("\n")}
</div>`
  const text = [lead, rows.map(([label, plain]) => `${label}: ${plain}`).join("\n")].join("\n\n")
  return { html, text }
}

function emailRow(email: string): [string, string, string] {
  return ["Email", email, `<a href="mailto:${esc(email)}" style="color:${INDIGO};">${esc(email)}</a>`]
}

function phoneRow(phone: string | null): [string, string, string] {
  return [
    "Phone",
    phone ?? "not given",
    phone ? `<a href="tel:${esc(phoneHref(phone))}" style="color:${INDIGO};">${esc(phone)}</a>` : "not given",
  ]
}

/**
 * To Enzo, once per organisation: a free trial a few days old with no donors yet
 * (lib/trial-emails/run.ts decides who). Plain, internal; replying writes to the owner.
 */
export function stalledTrialEmail(input: {
  orgName: string | null
  ownerName: string | null
  /** Null when the organisation has no owner login with an email. */
  email: string | null
  phone: string | null
  signedUpAt: string
  now: Date
}): Email {
  const org = realOrgName(input.orgName)
  const name = input.ownerName ? oneLine(input.ownerName) : ""
  const email = input.email ? oneLine(input.email) : null
  const days = Math.max(0, Math.floor((input.now.getTime() - new Date(input.signedUpAt).getTime()) / 86_400_000))
  const daysText = `${days} ${days === 1 ? "day" : "days"}`
  const signedUp = new Date(input.signedUpAt).toLocaleDateString("en-US", {
    dateStyle: "medium",
    timeZone: "America/New_York",
  })
  const who = org ? oneLine(org) : name || email || "A trial"

  const lead = `${who} signed up ${daysText} ago and has no donors yet, worth a personal email or call.${email ? " Reply to this one to write to them directly." : ""}`
  const rows: Array<[string, string, string]> = [
    ["Organisation", org ?? "not given", esc(org ?? "not given")],
    ["Owner", name || "not given", esc(name || "not given")],
    email ? emailRow(email) : ["Email", "no owner login found", "no owner login found"],
    phoneRow(input.phone),
    ["Signed up", `${signedUp} (${daysText} ago)`, esc(`${signedUp} (${daysText} ago)`)],
  ]

  return { subject: `No donors yet: ${who} (${daysText} in)`, ...factsEmail(lead, rows) }
}
