/**
 * The limits on a group email, and the sentences that say so. Pure.
 */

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

const grouped = (n: number): string => n.toLocaleString("en-US")

/** ISO string of the first instant of `now`'s UTC calendar month. */
export function monthStartUtc(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

/** Whether `wanted` more emails fit in this month, and how many would. */
export function monthlyRoom(sentThisMonth: number, wanted: number): { ok: boolean; remaining: number } {
  const remaining = Math.max(0, MAX_ORG_EMAILS_PER_MONTH - sentThisMonth)
  return { ok: wanted <= remaining, remaining }
}

export function capSentence(args: { count: number }): string | null {
  if (args.count <= MAX_RECIPIENTS_PER_MAILING) return null
  return `A group email can go to ${grouped(MAX_RECIPIENTS_PER_MAILING)} people at most. This group has ${grouped(args.count)}.`
}

export function monthSentence(sentThisMonth: number, wanted: number): string | null {
  if (monthlyRoom(sentThisMonth, wanted).ok) return null
  return `Your organisation has sent ${grouped(sentThisMonth)} of ${grouped(MAX_ORG_EMAILS_PER_MONTH)} group emails this month, so this one cannot go until next month.`
}
