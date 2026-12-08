/**
 * Notification email HTML templates. The frame, type and colours live in
 * `lib/signed-out/email-layout.ts`; this file holds the words.
 */

import {
  EMAIL_SANS,
  EMAIL_SERIF,
  emailButton,
  emailParagraph,
  emailScoutBlock,
  emailShell,
  emailSmall,
  esc,
  passwordResetEmailBody,
} from "@/lib/signed-out/email-layout"
import { PLANS } from "@/lib/subscription"
import type { TaskAssignedEmail } from "@/lib/tasks/assigned-email"

const INK = "#14132E"
const INK_SOFT = "#55546E"
const BORDER = "#E2E2EE"

/** `title` is plain text: the shell escapes it. */
function wrapEmailTemplate(title: string, bodyHtml: string, reason?: string): string {
  return emailShell({ title, bodyHtml, reason })
}

function formatUSD(amount: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount)
}

// ---------------------------------------------------------------------------
// Auth emails
// ---------------------------------------------------------------------------

export function passwordResetEmailHtml(resetLink: string): string {
  return emailShell(passwordResetEmailBody(resetLink))
}

// ---------------------------------------------------------------------------
// Trial lifecycle emails
// ---------------------------------------------------------------------------

function formatTrialEndDate(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}

export function welcomeTrialEmailHtml(params: {
  firstName: string | null | undefined
  trialEndsAt: string
  trialDurationDays: number
  appUrl: string
}): string {
  const greeting = params.firstName?.trim()
    ? `Welcome, ${esc(params.firstName.trim())}.`
    : "Welcome to Vantage."
  const endDate = formatTrialEndDate(params.trialEndsAt)
  return wrapEmailTemplate(
    "Your free trial is active",
    emailParagraph(greeting) +
      emailParagraph(
        `Your <strong>${params.trialDurationDays}-day free trial</strong> has started. No credit card required. Explore every feature of Vantage with full access.`,
      ) +
      emailParagraph(
        `You won't be charged unless you choose to subscribe on or before <strong>${esc(endDate)}</strong>.`,
      ) +
      emailButton(params.appUrl, "Open Vantage") +
      emailParagraph(
        "A few things to try first: import your donors from QuickBooks or CSV, open the AI chat with Cmd+J, and check your donor map.",
      ),
  )
}

/** "Plans start at $59 a month, or $590 a year." — read from the plan table so it never goes stale. */
function startingPriceLine(): string {
  const starter = PLANS.essentials
  const usd = (n: number) => `$${n.toLocaleString("en-US")}`
  return `Plans start at ${usd(starter.monthlyPrice)} a month, or ${usd(starter.annualPrice)} a year.`
}

export function trialEndingEmailHtml(params: {
  firstName: string | null | undefined
  trialEndsAt: string
  upgradeUrl: string
}): string {
  const greeting = params.firstName?.trim() ? `Hi ${esc(params.firstName.trim())},` : "Hi,"
  const endDate = formatTrialEndDate(params.trialEndsAt)
  return wrapEmailTemplate(
    "Your trial ends in 7 days",
    emailParagraph(greeting) +
      emailParagraph(
        `Your Vantage free trial ends on <strong>${esc(endDate)}</strong>. To keep access to your donors, reports, and AI features, add a payment method now.`,
      ) +
      emailParagraph(`${startingPriceLine()} Cancel anytime from billing settings.`) +
      emailButton(params.upgradeUrl, "Add payment method") +
      emailSmall(
        "If you don't subscribe before the trial ends, your account will be paused until you add a payment method. Your data stays safe.",
      ),
  )
}

// ---------------------------------------------------------------------------
// Notification emails
// ---------------------------------------------------------------------------

export function newDonationEmailHtml(
  donorName: string,
  amount: number,
  date: string,
  profileUrl: string
): string {
  return wrapEmailTemplate(
    "New gift received",
    emailParagraph(
      `<strong>${esc(donorName)}</strong> made a donation of <strong>${formatUSD(amount)}</strong> on ${esc(date)}.`,
    ) + emailButton(profileUrl, "View donor profile"),
  )
}

export function milestoneEmailHtml(
  donorName: string,
  milestone: number,
  totalGiving: number,
  profileUrl: string
): string {
  return wrapEmailTemplate(
    "Donor milestone reached",
    emailParagraph(
      `<strong>${esc(donorName)}</strong> just crossed the <strong>${formatUSD(milestone)}</strong> lifetime giving milestone!`,
    ) +
      emailParagraph(`Their total lifetime giving is now <strong>${formatUSD(totalGiving)}</strong>.`) +
      emailButton(profileUrl, "View donor profile"),
  )
}

export function teamActivityEmailHtml(
  actorName: string,
  action: string,
  detail: string
): string {
  return wrapEmailTemplate(
    "Team activity",
    emailParagraph(`<strong>${esc(actorName)}</strong> ${esc(action)}.`) +
      (detail ? emailSmall(esc(detail)) : ""),
  )
}

export function systemAlertEmailHtml(
  alertSubject: string,
  detail: string
): string {
  return wrapEmailTemplate(
    alertSubject,
    emailParagraph(esc(detail)) + emailSmall("Check your Vantage settings for more details."),
  )
}

export type DigestAISummaryEmail = {
  givingOverview: string
  notableActivity: string[]
  donorHealth: string
  recommendedActions: string[]
}

const serifParagraph = (text: string) =>
  `<p style="margin:0 0 16px;font-family:${EMAIL_SERIF};font-size:16px;line-height:26px;color:${INK};">${esc(text)}</p>`

function aiSummarySection(ai: DigestAISummaryEmail): string {
  const bullets = (items: string[]) =>
    items.length > 0
      ? `<ul style="margin:0 0 16px;padding-left:20px;">${items
          .map(
            (item) =>
              `<li style="margin-bottom:6px;font-family:${EMAIL_SERIF};font-size:16px;line-height:26px;color:${INK};">${esc(item)}</li>`,
          )
          .join("")}</ul>`
      : ""

  const sectionLabel = (text: string) =>
    `<p style="margin:16px 0 6px;font-family:${EMAIL_SANS};font-size:14px;line-height:20px;font-weight:700;color:${INK};">${text}</p>`

  const inner =
    serifParagraph(ai.givingOverview) +
    (ai.notableActivity.length > 0 ? sectionLabel("Notable activity") + bullets(ai.notableActivity) : "") +
    sectionLabel("Donor health") +
    serifParagraph(ai.donorHealth) +
    (ai.recommendedActions.length > 0
      ? sectionLabel("Recommended actions") + bullets(ai.recommendedActions)
      : "")

  return emailScoutBlock("Scout's week in review", inner)
}

export function weeklyDigestEmailHtml(
  orgName: string,
  stats: {
    donationCount: number
    donationTotal: number
    newDonorCount: number
    milestoneDonors: string[]
  },
  aiSummary?: DigestAISummaryEmail | null
): string {
  const rows: string[] = []

  // AI summary section (above stats table)
  if (aiSummary) {
    rows.push(aiSummarySection(aiSummary))
  }

  const cell = `padding:12px 16px;border:1px solid ${BORDER};font-family:${EMAIL_SANS};font-size:14px;`
  const statRow = (label: string, value: string) =>
    `<tr><td style="${cell}color:${INK_SOFT};">${label}</td><td style="${cell}font-weight:700;color:${INK};text-align:right;">${value}</td></tr>`
  rows.push(
    `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 24px;">${
      statRow("Gifts received", String(stats.donationCount)) +
      statRow("Total amount", formatUSD(stats.donationTotal)) +
      statRow("New donors", String(stats.newDonorCount))
    }</table>`,
  )

  if (stats.milestoneDonors.length > 0) {
    rows.push(emailParagraph(`<strong>Milestone donors:</strong> ${stats.milestoneDonors.map(esc).join(", ")}`))
  }

  if (stats.donationCount === 0 && stats.newDonorCount === 0 && !aiSummary) {
    rows.push(emailParagraph("It was a quiet week. No new gifts or donors."))
  }

  return wrapEmailTemplate(`Weekly digest: ${orgName}`, rows.join("\n"))
}

/** "Eric gave you a task": the task, who it is about, when it is due, and a button to Tasks. */
export function taskAssignedEmailHtml(email: TaskAssignedEmail): string {
  return wrapEmailTemplate(
    email.heading,
    [
      emailParagraph(`<strong>${esc(email.task)}</strong>`),
      email.about ? emailParagraph(esc(email.about)) : "",
      email.due ? emailSmall(esc(email.due)) : "",
      emailButton(email.link, "Open Tasks"),
    ].join("\n"),
  )
}
