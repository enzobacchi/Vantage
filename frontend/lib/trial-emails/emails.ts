/**
 * The notes a trial gets from Enzo after the welcome (approved 2026-12-08): about a week left,
 * two days left, the trial has ended, and a thank-you after the first payment. Plain on purpose,
 * like the welcome note (lib/signup-follow-up/emails.ts): no banner, button or card.
 *
 * Pure: no sending here (see run.ts). Every value that came from a person is escaped.
 */

import { EMAIL_SANS, esc } from "@/lib/signed-out/email-layout"
import { founderSignatureHtml, noteParagraph, type Email } from "@/lib/signup-follow-up/emails"

const INDIGO = "#312E81"

/** A piece of a sentence: plain words, or words that link somewhere. */
type Piece = string | { label: string; href: string }
type Paragraph = Piece[]

export type NoteParts = {
  firstName: string | null
  /** The billing page, where they choose a plan. */
  billingUrl: string
  /** Enzo's booking page (already checked by cleanBookingUrl), or null to leave the offer out. */
  bookingUrl: string | null
  photoUrl: string
}

function oneLine(s: string): string {
  return s.replace(/[\r\n]+/g, " ").trim()
}

export function longDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

/** Days from `now` until `endsAt`, to the nearest day, never below 1 for a trial that has not ended. */
export function daysLeft(endsAt: string, now: Date): number {
  return Math.max(1, Math.round((new Date(endsAt).getTime() - now.getTime()) / 86_400_000))
}

function pieceHtml(piece: Piece): string {
  return typeof piece === "string"
    ? esc(piece)
    : `<a href="${esc(piece.href)}" style="color:${INDIGO};">${esc(piece.label)}</a>`
}

function pieceText(piece: Piece): string {
  return typeof piece === "string" ? piece : `${piece.label} (${piece.href})`
}

/** One note from Enzo: greeting, paragraphs, his signature. */
function note(subject: string, parts: NoteParts, paragraphs: Paragraph[]): Email {
  const firstName = parts.firstName ? oneLine(parts.firstName) : ""
  const greeting = firstName ? `Hi ${firstName},` : "Hi there,"
  const html = `<div style="max-width:560px;font-family:${EMAIL_SANS};">
${noteParagraph(esc(greeting))}
${paragraphs.map((para) => noteParagraph(para.map(pieceHtml).join(""))).join("\n")}
${founderSignatureHtml(parts.photoUrl)}
</div>`
  const text = [greeting, ...paragraphs.map((para) => para.map(pieceText).join("")), "Enzo\nFounder, Vantage"].join(
    "\n\n"
  )
  return { subject, html, text }
}

/** "reply, or pick a time" — the offer of help each reminder ends with. */
function helpOffer(parts: NoteParts, lead: string): Paragraph {
  return parts.bookingUrl
    ? [`${lead} Just reply, or `, { label: "pick a time for a quick call", href: parts.bookingUrl }, "."]
    : [`${lead} Just reply and tell me; I read every reply myself.`]
}

/** About a week before the end (the day-7 reminder). */
export function weekLeftEmail(parts: NoteParts & { trialEndsAt: string; now: Date }): Email {
  const days = daysLeft(parts.trialEndsAt, parts.now)
  return note(`Your Vantage trial ends in ${days} days`, parts, [
    [`A quick note: your Vantage trial runs until ${longDate(parts.trialEndsAt)}.`],
    helpOffer(parts, "If anything has got in the way of getting set up, I'm happy to help."),
    ["When you're ready to keep going, ", { label: "choose a plan here", href: parts.billingUrl }, "."],
  ])
}

/** Two days before the end. */
export function twoDaysLeftEmail(parts: NoteParts & { trialEndsAt: string; now: Date }): Email {
  const days = daysLeft(parts.trialEndsAt, parts.now)
  const when = days === 1 ? "tomorrow" : `in ${days} days`
  return note(`Your Vantage trial ends ${when}`, parts, [
    [
      `Your trial ends on ${longDate(parts.trialEndsAt)}. To keep using Vantage after that, `,
      { label: "choose a plan", href: parts.billingUrl },
      ". Everything you've added stays exactly where it is.",
    ],
    helpOffer(parts, "Not sure which plan fits?"),
  ])
}

/** The day after the trial ended. */
export function trialEndedEmail(parts: NoteParts & { trialEndsAt: string }): Email {
  return note("Your Vantage trial has ended", parts, [
    [
      `Your trial ended on ${longDate(parts.trialEndsAt)}. Nothing is deleted: your donors and notes are safe, and you can still download them from the billing page.`,
    ],
    ["To pick up where you left off, ", { label: "choose a plan", href: parts.billingUrl }, "."],
    [
      "And if Vantage wasn't right for you, I'd really like to know why. Just reply; I read every reply myself.",
    ],
  ])
}

/** Once, after the first payment. */
export function paidThanksEmail(parts: NoteParts & { planName: string }): Email {
  const plan = oneLine(parts.planName)
  return note("Thank you for choosing Vantage", parts, [
    [`Thank you for choosing Vantage. You're on the ${plan} plan, and it means a lot to me that you are.`],
    helpOffer(parts, "If there's anything that would make Vantage more useful to you, I'd love to hear it."),
    [
      "You can change your plan or download your receipts any time from the ",
      { label: "billing page", href: parts.billingUrl },
      ".",
    ],
  ])
}
