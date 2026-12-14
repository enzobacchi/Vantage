/**
 * When a trial's later emails go, and the thank-you after the first payment (approved by Enzo,
 * 2026-12-08). The database and the mail service are passed in (service.ts holds the real ones),
 * so every rule here is unit-tested.
 *
 * How nothing goes twice, and nothing is lost: each email has its own stamp on the subscription
 * row. A run claims the stamp first (one update that only succeeds while it is empty), then sends.
 * If the send fails, the stamp is cleared again so the next daily run tries once more.
 *
 * The same run also tells Enzo, once per organisation, about free trials that have not got going:
 * a few days in and still no donors (signup follow-up, 2026-12-13).
 */

import { PLANS, billingPageUrl } from "@/lib/subscription"
import { cleanBookingUrl, isTestAddress, stalledTrialEmail, type Email } from "@/lib/signup-follow-up/emails"
import type { SendMail } from "@/lib/signup-follow-up/send"
import type { SubscriptionPlan } from "@/types/database"

import { paidThanksEmail, trialEndedEmail, twoDaysLeftEmail, weekLeftEmail, type NoteParts } from "./emails"

const DAY_MS = 86_400_000
const NOTIFICATIONS_FROM = "Vantage <notifications@vantagedonorai.com>"
const DEFAULT_APP_URL = "https://app.vantagedonorai.com"
const PHOTO_PATH = "/email/enzo.jpg"

export type TrialStage = "week_left" | "two_days_left" | "ended"
export const TRIAL_STAGES: TrialStage[] = ["week_left", "two_days_left", "ended"]

export type StampColumn =
  | "trial_reminder_sent_at"
  | "trial_ending_soon_sent_at"
  | "trial_ended_sent_at"
  | "paid_thanks_sent_at"
  | "stalled_alert_sent_at"

export const STAGE_STAMP: Record<TrialStage, StampColumn> = {
  week_left: "trial_reminder_sent_at",
  two_days_left: "trial_ending_soon_sent_at",
  ended: "trial_ended_sent_at",
}

/**
 * The trials a stage is due for: `trial_ends_at` after `after` and no later than `until`.
 * The cron runs once a day, so each window is wider than a day: a missed run is caught the next
 * day. Week left stops 5.5 days out, well before two days left starts, so the two never come back
 * to back, and
 * "ended" only reaches back three days, so trials that ended long ago are never written to.
 */
export function stageWindow(stage: TrialStage, now: Date): { after: string; until: string } {
  const at = (days: number) => new Date(now.getTime() + days * DAY_MS).toISOString()
  switch (stage) {
    case "week_left":
      return { after: at(5.5), until: at(7.5) }
    case "two_days_left":
      return { after: at(0), until: at(2.5) }
    case "ended":
      return { after: at(-3), until: at(0) }
  }
}

/** How many days a free trial may go with no donors before Enzo hears about it. */
export const STALLED_AFTER_DAYS = 3

/**
 * The free trials worth a stalled check: the organisation was made at least STALLED_AFTER_DAYS
 * ago and the trial is still running. Trials that ended before this shipped are never written to.
 */
export function stalledWindow(now: Date): { createdBefore: string; trialEndsAfter: string } {
  return {
    createdBefore: new Date(now.getTime() - STALLED_AFTER_DAYS * DAY_MS).toISOString(),
    trialEndsAfter: now.toISOString(),
  }
}

export type Owner = { email: string; fullName: string | null; billingInterval: unknown; phone?: string | null }

export type NoteEnv = {
  FOUNDER_EMAIL_FROM?: string
  FOUNDER_BOOKING_URL?: string
  NEXT_PUBLIC_APP_URL?: string
  /** Enzo's inbox for the stalled-trial alert; unset turns the alert off. */
  FEEDBACK_EMAIL_TO?: string
}

type Common = {
  findOwner: (orgId: string) => Promise<Owner | null>
  send: SendMail
  env: NoteEnv
}

export type DueTrial = { id: string; orgId: string; trialEndsAt: string }

export type StalledCandidate = { id: string; orgId: string; orgName: string | null; orgCreatedAt: string }

export type TrialEmailDeps = Common & {
  now: Date
  /** Free trials (plan "trial", status "trialing") in the window whose stamp is still empty. */
  findDue: (stage: TrialStage, window: { after: string; until: string }) => Promise<DueTrial[]>
  /** Sets the stamp only if it is empty; true when this call set it. */
  claim: (subscriptionId: string, column: StampColumn) => Promise<boolean>
  release: (subscriptionId: string, column: StampColumn) => Promise<void>
  /** Free trials in the window whose stalled_alert_sent_at is still empty, donors not yet counted. */
  findStalled: (window: { createdBefore: string; trialEndsAfter: string }) => Promise<StalledCandidate[]>
  countDonors: (orgId: string) => Promise<number>
}

export type RunSummary = {
  sent: number
  skipped: number
  failed: number
  errors: string[]
  /** Stalled-trial alerts sent to Enzo. */
  stalled: number
}

function sender(env: NoteEnv): string {
  return env.FOUNDER_EMAIL_FROM?.trim() || NOTIFICATIONS_FROM
}

function noteParts(owner: Owner, env: NoteEnv): NoteParts {
  const appUrl = (env.NEXT_PUBLIC_APP_URL?.trim() || DEFAULT_APP_URL).replace(/\/+$/, "")
  return {
    firstName: owner.fullName?.trim().split(/\s+/)[0] || null,
    billingUrl: billingPageUrl(appUrl, owner.billingInterval),
    bookingUrl: cleanBookingUrl(env.FOUNDER_BOOKING_URL),
    photoUrl: `${appUrl}${PHOTO_PATH}`,
  }
}

function stageEmail(stage: TrialStage, parts: NoteParts, trialEndsAt: string, now: Date): Email {
  switch (stage) {
    case "week_left":
      return weekLeftEmail({ ...parts, trialEndsAt, now })
    case "two_days_left":
      return twoDaysLeftEmail({ ...parts, trialEndsAt, now })
    case "ended":
      return trialEndedEmail({ ...parts, trialEndsAt })
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** The daily run: every stage, every due trial. Never throws for one trial's failure. */
export async function runTrialEmails(deps: TrialEmailDeps): Promise<RunSummary> {
  const summary: RunSummary = { sent: 0, skipped: 0, failed: 0, errors: [], stalled: 0 }

  for (const stage of TRIAL_STAGES) {
    const column = STAGE_STAMP[stage]
    let due: DueTrial[]
    try {
      due = await deps.findDue(stage, stageWindow(stage, deps.now))
    } catch (e) {
      summary.errors.push(`${stage}: ${message(e)}`)
      continue
    }

    for (const trial of due) {
      if (!(await deps.claim(trial.id, column))) continue

      const outcome = await sendClaimed(deps, trial.orgId, (owner) =>
        stageEmail(stage, noteParts(owner, deps.env), trial.trialEndsAt, deps.now)
      )
      if (outcome.kind === "sent") summary.sent++
      else if (outcome.kind === "skipped") summary.skipped++
      else {
        summary.failed++
        summary.errors.push(`${stage} ${trial.id}: ${outcome.reason}`)
        await releaseQuietly(() => deps.release(trial.id, column))
      }
    }
  }

  await alertStalledTrials(deps, summary)
  return summary
}

const STALLED_STAMP: StampColumn = "stalled_alert_sent_at"

/**
 * Tells Enzo about each free trial that is STALLED_AFTER_DAYS in with no donors, once: the stamp
 * is claimed before sending and cleared if the send fails. A trial that adds a donor first is
 * never stamped. Test logins are stamped and skipped, like the trial emails.
 */
async function alertStalledTrials(deps: TrialEmailDeps, summary: RunSummary): Promise<void> {
  const enzo = deps.env.FEEDBACK_EMAIL_TO?.trim()
  if (!enzo) return

  let candidates: StalledCandidate[]
  try {
    candidates = await deps.findStalled(stalledWindow(deps.now))
  } catch (e) {
    summary.errors.push(`stalled: ${message(e)}`)
    return
  }

  for (const trial of candidates) {
    try {
      if ((await deps.countDonors(trial.orgId)) > 0) continue
      if (!(await deps.claim(trial.id, STALLED_STAMP))) continue
    } catch (e) {
      // Nothing was sent and nothing stays stamped: tomorrow's run looks again.
      summary.errors.push(`stalled ${trial.id}: ${message(e)}`)
      continue
    }

    let outcome: Outcome
    try {
      const owner = await deps.findOwner(trial.orgId)
      if (owner && isTestAddress(owner.email)) {
        outcome = { kind: "skipped" }
      } else {
        const email = stalledTrialEmail({
          orgName: trial.orgName,
          ownerName: owner?.fullName ?? null,
          email: owner?.email ?? null,
          phone: owner?.phone ?? null,
          signedUpAt: trial.orgCreatedAt,
          now: deps.now,
        })
        await deps.send({ from: NOTIFICATIONS_FROM, to: enzo, ...email, replyTo: owner?.email })
        outcome = { kind: "sent" }
      }
    } catch (e) {
      outcome = { kind: "failed", reason: message(e) }
    }

    if (outcome.kind === "sent") summary.stalled++
    else if (outcome.kind === "skipped") summary.skipped++
    else {
      summary.failed++
      summary.errors.push(`stalled ${trial.id}: ${outcome.reason}`)
      await releaseQuietly(() => deps.release(trial.id, STALLED_STAMP))
    }
  }
}

type Outcome = { kind: "sent" } | { kind: "skipped" } | { kind: "failed"; reason: string }

/** Sends one claimed email to the organisation's owner. A test login is skipped and stays stamped. */
async function sendClaimed(deps: Common, orgId: string, build: (owner: Owner) => Email): Promise<Outcome> {
  try {
    const owner = await deps.findOwner(orgId)
    if (!owner) return { kind: "failed", reason: "no owner with an email" }
    if (isTestAddress(owner.email)) return { kind: "skipped" }
    await deps.send({ from: sender(deps.env), to: owner.email, ...build(owner) })
    return { kind: "sent" }
  } catch (e) {
    return { kind: "failed", reason: message(e) }
  }
}

async function releaseQuietly(release: () => Promise<void>): Promise<void> {
  try {
    await release()
  } catch (e) {
    console.error("[trial-emails] could not clear a stamp after a failed send:", message(e))
  }
}

export type ThanksDeps = Common & {
  /** Sets paid_thanks_sent_at on the organisation's paid row only if it is empty; its plan, or null. */
  claimThanks: (orgId: string) => Promise<SubscriptionPlan | null>
  releaseThanks: (orgId: string) => Promise<void>
}

/**
 * The thank-you after paying. Called after a checkout is recorded, by the webhook and by the
 * billing page's confirm; the claim makes it once per organisation, whichever comes first.
 * Never throws: paying must not fail because an email did.
 */
export async function thankNewCustomer(orgId: string, deps: ThanksDeps): Promise<"sent" | "not_due" | "skipped" | "failed"> {
  let planId: SubscriptionPlan | null
  try {
    planId = await deps.claimThanks(orgId)
  } catch (e) {
    console.error("[trial-emails] thank-you claim failed:", message(e))
    return "failed"
  }
  if (!planId) return "not_due"

  const planName = PLANS[planId]?.name ?? "Vantage"
  const outcome = await sendClaimed(deps, orgId, (owner) =>
    paidThanksEmail({ ...noteParts(owner, deps.env), planName })
  )
  if (outcome.kind === "failed") {
    console.error("[trial-emails] thank-you failed:", outcome.reason)
    await releaseQuietly(() => deps.releaseThanks(orgId))
    return "failed"
  }
  return outcome.kind
}
