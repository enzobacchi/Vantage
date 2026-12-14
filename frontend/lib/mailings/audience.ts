/**
 * From the people a group returned to the people who will get the email, and
 * the sentences that explain the difference. Pure: the database reads and the
 * do-not-email list are passed in.
 */

import { classifyStored } from "@/lib/reports-v2/criteria"
import type { Criteria, StoredReport } from "@/lib/reports-v2/types"

import { MAX_RECIPIENTS_PER_MAILING } from "./caps"
import { normaliseEmail } from "./links"
import type {
  AudienceGroup,
  AudiencePerson,
  AudiencePreview,
  Candidate,
  LeftOut,
  Recipient,
  ResolvedAudience,
} from "./types"

const collator = new Intl.Collator("en", { sensitivity: "base" })

function byName(a: { name: string; donorId: string }, b: { name: string; donorId: string }): number {
  return collator.compare(a.name, b.name) || (a.donorId < b.donorId ? -1 : a.donorId > b.donorId ? 1 : 0)
}

export function resolveAudience(input: {
  candidates: Candidate[]
  extraEmails: string[]
  excludedDonorIds: string[]
  optedOut: ReadonlySet<string>
  cap?: number
}): ResolvedAudience {
  const leftOut: LeftOut = { noEmail: 0, invalidEmail: 0, optedOut: 0, excluded: 0, sharedAddress: 0, extraInvalid: 0 }
  const excluded = new Set(input.excludedDonorIds)
  const byKey = new Map<string, Recipient>()

  for (const cand of [...input.candidates].sort(byName)) {
    if (cand.email === null || cand.email.trim() === "") {
      leftOut.noEmail++
      continue
    }
    const n = normaliseEmail(cand.email)
    if (!n) {
      leftOut.invalidEmail++
      continue
    }
    if (excluded.has(cand.donorId)) {
      leftOut.excluded++
      continue
    }
    if (input.optedOut.has(n.key)) {
      leftOut.optedOut++
      continue
    }
    const existing = byKey.get(n.key)
    if (existing) {
      existing.donorIds.push(cand.donorId)
      leftOut.sharedAddress++
    } else {
      byKey.set(n.key, { email: n.email, key: n.key, name: cand.name, firstName: cand.firstName, donorIds: [cand.donorId] })
    }
  }

  const seenExtra = new Set<string>()
  for (const raw of input.extraEmails) {
    const n = normaliseEmail(raw)
    if (!n) {
      leftOut.extraInvalid++
      continue
    }
    if (seenExtra.has(n.key)) continue
    seenExtra.add(n.key)
    if (input.optedOut.has(n.key)) {
      leftOut.optedOut++
      continue
    }
    if (byKey.has(n.key)) continue
    byKey.set(n.key, { email: n.email, key: n.key, name: n.email, firstName: null, donorIds: [] })
  }

  const recipients = Array.from(byKey.values())
  return { recipients, leftOut, overCap: recipients.length > (input.cap ?? MAX_RECIPIENTS_PER_MAILING) }
}

export function toAudiencePreview(
  resolved: ResolvedAudience,
  candidates: Candidate[],
  excludedDonorIds: string[],
): AudiencePreview {
  const unticked = new Set(excludedDonorIds)
  const seen = new Set<string>()
  const excluded: Array<AudiencePerson & { donorId: string }> = []
  for (const cand of candidates) {
    if (!unticked.has(cand.donorId) || seen.has(cand.donorId) || cand.email === null) continue
    const n = normaliseEmail(cand.email)
    if (!n) continue
    seen.add(cand.donorId)
    excluded.push({ key: n.key, email: n.email, name: cand.name, donorIds: [cand.donorId], donorId: cand.donorId })
  }
  excluded.sort(byName)
  return {
    count: resolved.recipients.length,
    leftOut: resolved.leftOut,
    overCap: resolved.overCap,
    people: resolved.recipients.map((r) => ({ key: r.key, email: r.email, name: r.name, donorIds: r.donorIds })),
    excluded: excluded.map(({ key, email, name, donorIds }) => ({ key, email, name, donorIds })),
  }
}

// ── Sentences ───────────────────────────────────────────────────────────────

const grouped = (n: number): string => n.toLocaleString("en-US")

export function countSentence(count: number): string {
  return count === 1 ? "1 person." : `${grouped(count)} people.`
}

function joinParts(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? ""
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
}

export function leftOutSentence(leftOut: LeftOut): string | null {
  const part = (n: number, one: string, many: string): string | null => (n === 0 ? null : n === 1 ? `1 ${one}` : `${grouped(n)} ${many}`)
  const parts = [
    part(leftOut.noEmail, "has no email address", "have no email address"),
    part(leftOut.invalidEmail, "has an address that is not valid", "have an address that is not valid"),
    part(leftOut.optedOut, "has unsubscribed", "have unsubscribed"),
    part(leftOut.sharedAddress, "shares an address with someone else", "share an address with someone else"),
    part(leftOut.excluded, "was unticked", "were unticked"),
  ].filter((p): p is string => p !== null)
  const sentences: string[] = []
  if (parts.length > 0) sentences.push(`${joinParts(parts)}, so they are left out.`)
  const bad = leftOut.extraInvalid
  if (bad > 0) sentences.push(bad === 1 ? "1 typed address is not valid." : `${grouped(bad)} typed addresses are not valid.`)
  return sentences.length > 0 ? sentences.join(" ") : null
}

/** Used when nobody would get the email; "" when somebody would. */
export function emptySentence(resolved: ResolvedAudience, groupSize: number): string {
  if (resolved.recipients.length > 0) return ""
  if (groupSize === 0) return "Nobody matches that yet."
  if (groupSize === 1) return "The 1 person in this group has unsubscribed or has no email address."
  return `All ${grouped(groupSize)} people in this group have unsubscribed or have no email address.`
}

// ── Dates ───────────────────────────────────────────────────────────────────

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

/** A real calendar date written "YYYY-MM-DD". */
export function isIsoDate(raw: string): boolean {
  if (typeof raw !== "string") return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d
}

function parts(iso: string): { y: number; m: number; d: number } | null {
  if (!isIsoDate(iso)) return null
  return { y: Number(iso.slice(0, 4)), m: Number(iso.slice(5, 7)), d: Number(iso.slice(8, 10)) }
}

function isoOf(y: number, m: number, d: number): string {
  const date = new Date(Date.UTC(y, m, d))
  const pad = (n: number, w: number) => String(n).padStart(w, "0")
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}`
}

function dayWords(p: { y: number; m: number; d: number }, withYear: boolean): string {
  return `${MONTHS[p.m - 1]} ${p.d}${withYear ? `, ${p.y}` : ""}`
}

/** `today` is the local date "YYYY-MM-DD". */
export function quickRange(pick: "last_month" | "this_year" | "last_year", today: string): { from: string; to: string } {
  const t = parts(today)
  if (!t) return { from: today, to: today }
  if (pick === "this_year") return { from: isoOf(t.y, 0, 1), to: today }
  if (pick === "last_year") return { from: isoOf(t.y - 1, 0, 1), to: isoOf(t.y - 1, 11, 31) }
  return { from: isoOf(t.y, t.m - 2, 1), to: isoOf(t.y, t.m - 1, 0) }
}

/** True when the last gift is in the calendar year before `today`'s. */
export function gaveLastYearNotThis(lastGiftDate: string | null, today: string): boolean {
  if (!lastGiftDate) return false
  const gift = /^\d{4}$/.test(lastGiftDate.slice(0, 4)) ? Number(lastGiftDate.slice(0, 4)) : NaN
  const now = /^\d{4}$/.test(today.slice(0, 4)) ? Number(today.slice(0, 4)) : NaN
  return Number.isInteger(gift) && Number.isInteger(now) && gift === now - 1
}

// ── Label ───────────────────────────────────────────────────────────────────

function groupLabel(
  group: AudienceGroup,
  names: { tag?: string; owner?: string; ownerIsViewer?: boolean; report?: string },
): string {
  switch (group.kind) {
    case "everyone":
      return "Everyone with an email address"
    case "gave_between": {
      const from = parts(group.from)
      const to = parts(group.to)
      if (!from || !to) return `People who gave between ${group.from} and ${group.to}`
      if (group.from === group.to) return `People who gave on ${dayWords(to, true)}`
      return `People who gave between ${dayWords(from, from.y !== to.y)} and ${dayWords(to, true)}`
    }
    case "tag":
      return names.tag ? `People tagged ${names.tag}` : "People with a tag"
    case "owner":
      if (names.ownerIsViewer) return "People you look after"
      return names.owner ? `People ${names.owner} looks after` : "People a teammate looks after"
    case "gave_last_year_not_this":
      return "People who gave last year and not yet this year"
    case "major_gifts":
      return "The Major gifts list"
    case "report":
      return names.report ? `Saved report: ${names.report}` : "A saved report"
  }
}

export function audienceLabel(
  group: AudienceGroup | null,
  names: { tag?: string; owner?: string; ownerIsViewer?: boolean; report?: string },
  extraCount: number,
): string {
  const extra = extraCount <= 0 ? "" : extraCount === 1 ? "1 added address" : `${grouped(extraCount)} added addresses`
  if (!group) return extra
  const base = groupLabel(group, names)
  return extra ? `${base} and ${extra}` : base
}

/**
 * The conditions a saved report gives Mailings as a group, or null when it is
 * not offered as one. The one reader is Reports' own `classifyStored`, so the
 * two screens cannot disagree about what a report means; a fixed copy (a v1
 * list, or filters Reports cannot read) is never a group.
 *
 * Nor is a list with no conditions (everyone, saved on Donors for its
 * columns): Mailings has its own "everyone" group, and a list's name must never
 * stand for the whole organisation (Enzo, 2026-12-14).
 */
export function reportGroupCriteria(report: StoredReport): Criteria | null {
  const kind = classifyStored(report)
  if (kind.kind !== "live") return null
  return kind.criteria.conditions.length > 0 ? kind.criteria : null
}
