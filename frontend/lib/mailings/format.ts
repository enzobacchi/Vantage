/**
 * Words for the Mailings screens. Pure.
 */

import type { MailingSummary, RecipientCounts, RecipientStatus } from "./types"

const grouped = (n: number): string => n.toLocaleString("en-US")

export function people(n: number): string {
  return n === 1 ? "1 person" : `${grouped(n)} people`
}

function formatParts(date: Date, timeZone: string): { year: string; month: string; day: string } {
  const fmt = (tz: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "long", day: "numeric" }).formatToParts(date)
  let parts: Intl.DateTimeFormatPart[]
  try {
    parts = fmt(timeZone)
  } catch {
    parts = fmt("UTC")
  }
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ""
  return { year: get("year"), month: get("month"), day: get("day") }
}

/** "December 4" in the current year, "December 4, 2025" otherwise (year compared in `timeZone`). */
export function mailingDate(iso: string, todayIso: string, timeZone: string): string {
  const date = new Date(iso)
  const today = new Date(todayIso)
  if (Number.isNaN(date.getTime())) return ""
  const d = formatParts(date, timeZone)
  const sameYear = !Number.isNaN(today.getTime()) && formatParts(today, timeZone).year === d.year
  return sameYear ? `${d.month} ${d.day}` : `${d.month} ${d.day}, ${d.year}`
}

export function progressLine(counts: RecipientCounts, state: "sending" | "paused"): string {
  if (state === "paused") return `Paused. ${grouped(counts.sent)} of ${grouped(counts.total)} sent.`
  const done = counts.sent + counts.failed + counts.unconfirmed
  return `Sending. ${grouped(done)} of ${grouped(counts.total)}.`
}

export function listStatus(summary: MailingSummary): string {
  const { counts } = summary
  switch (summary.status) {
    case "sending":
      return `Paused, ${grouped(counts.sent)} of ${grouped(counts.total)} sent`
    case "stopped":
      return `Stopped after ${grouped(counts.sent)} of ${grouped(counts.total)}`
    case "sent":
      return people(counts.sent)
    case "draft":
      return ""
  }
}

export function sentLine(args: {
  counts: RecipientCounts
  finishedAt: string | null
  sentByName: string | null
  todayIso: string
  timeZone: string
}): string {
  const when = args.finishedAt ? mailingDate(args.finishedAt, args.todayIso, args.timeZone) : ""
  const on = when ? ` on ${when}` : ""
  const by = args.sentByName ? ` by ${args.sentByName}` : ""
  return `Sent to ${people(args.counts.sent)}${on}${by}.`
}

export function resultLine(counts: RecipientCounts): string {
  const bad = counts.failed + counts.unconfirmed
  const first = `Sent to ${people(counts.sent)}.`
  return bad > 0 ? `${first} ${grouped(bad)} could not be sent.` : first
}

export function recipientStatusWord(status: RecipientStatus): string {
  switch (status) {
    case "sent":
    case "delivered":
      return "Sent"
    case "failed":
      return "Failed"
    case "unconfirmed":
      return "Not confirmed"
    case "cancelled":
      return "Left out when stopped"
    case "queued":
      return "Waiting"
    case "sending":
      return "Sending"
    case "bounced":
      return "Bounced"
    case "complained":
      return "Marked as spam"
  }
}
