/**
 * The limits on a group email, and the sentences that say so. Pure.
 */

import type { SubscriptionPlan } from "@/types/database"

export const MAX_RECIPIENTS_PER_MAILING = 5000
export const MAX_ORG_EMAILS_PER_MONTH = 15000
export const MAX_EXTRA_EMAILS = 20
export const BATCH_SIZE = 100
export const MAX_BLOCKS = 40
export const MAX_SUBJECT = 150
export const MAX_TEXT = 10000
export const MAX_HEADING = 200
export const MAX_LABEL = 60
export const MAX_ALT = 300
export const MAX_URL = 2000
export const MAX_FALLBACK = 40
export const MAX_SENDER_NAME = 120
export const MAX_POSTAL_ADDRESS = 500

/** How many people one email may go to, and how many emails a calendar month (UTC) may carry. */
export interface MailingLimits {
  perEmail: number
  perMonth: number
  /** On the free trial: the sentences say so and point to choosing a plan. */
  trial: boolean
}

export const PAID_LIMITS: MailingLimits = Object.freeze({
  perEmail: MAX_RECIPIENTS_PER_MAILING,
  perMonth: MAX_ORG_EMAILS_PER_MONTH,
  trial: false,
})

/** Enzo, 2026-12-08: a small allowance until the organisation chooses a plan. */
export const TRIAL_LIMITS: MailingLimits = Object.freeze({ perEmail: 50, perMonth: 100, trial: true })

/**
 * The limits for an organisation's plan. Only the card-free free trial (plan
 * "trial") is held to the small allowance: a Stripe checkout stores the plan
 * picked there, so a Stripe trial with a card on file gets the full limits.
 */
export function mailingLimitsFor(planId: SubscriptionPlan): MailingLimits {
  return planId === "trial" ? TRIAL_LIMITS : PAID_LIMITS
}

const grouped = (n: number): string => n.toLocaleString("en-US")

const LIFT = "Choose a plan to lift the limit."

/** ISO string of the first instant of `now`'s UTC calendar month. */
export function monthStartUtc(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

/** Whether `wanted` more emails fit in this month, and how many would. */
export function monthlyRoom(
  sentThisMonth: number,
  wanted: number,
  limits: MailingLimits,
): { ok: boolean; remaining: number } {
  const remaining = Math.max(0, limits.perMonth - sentThisMonth)
  return { ok: wanted <= remaining, remaining }
}

export function capSentence(args: { count: number; limits: MailingLimits }): string | null {
  const { count, limits } = args
  if (count <= limits.perEmail) return null
  if (limits.trial) {
    return `On the free trial a group email can go to ${grouped(limits.perEmail)} people at most. This group has ${grouped(count)}. ${LIFT}`
  }
  return `A group email can go to ${grouped(limits.perEmail)} people at most. This group has ${grouped(count)}.`
}

export function monthSentence(sentThisMonth: number, wanted: number, limits: MailingLimits): string | null {
  const room = monthlyRoom(sentThisMonth, wanted, limits)
  if (room.ok) return null
  if (limits.trial) {
    if (room.remaining === 0) {
      return `Your free trial has used all ${grouped(limits.perMonth)} group emails for this month. ${LIFT}`
    }
    return `Your free trial has ${grouped(room.remaining)} of ${grouped(limits.perMonth)} group emails left this month, and this one would go to ${grouped(wanted)} people. ${LIFT}`
  }
  return `Your organisation has sent ${grouped(sentThisMonth)} of ${grouped(limits.perMonth)} group emails this month, so this one cannot go until next month.`
}

/** The quiet line a free-trial organisation sees under the count; null on a paid plan. */
export function trialAllowanceSentence(sentThisMonth: number, limits: MailingLimits): string | null {
  if (!limits.trial) return null
  const left = Math.max(0, limits.perMonth - sentThisMonth)
  return `Free trial: up to ${grouped(limits.perEmail)} people an email, ${grouped(left)} of ${grouped(limits.perMonth)} group emails left this month.`
}

export type QueueOutcome =
  | { kind: "queued"; total: number }
  | { kind: "empty" | "not_draft" | "changed" | "over_month" | "over_cap" | "unknown" }

/**
 * What the database's queueing function answered (`queue_mailing_within`, or
 * the older `queue_mailing`): the number queued, or a negative code. Checked
 * again there, under a lock per organisation, so two sends started at once
 * cannot both slip under the monthly limit.
 */
export function queueOutcome(code: number): QueueOutcome {
  if (Number.isInteger(code) && code > 0) return { kind: "queued", total: code }
  switch (code) {
    case 0:
      return { kind: "empty" }
    case -1:
      return { kind: "not_draft" }
    case -2:
      return { kind: "changed" }
    case -3:
      return { kind: "over_month" }
    case -4:
      return { kind: "over_cap" }
    default:
      return { kind: "unknown" }
  }
}
