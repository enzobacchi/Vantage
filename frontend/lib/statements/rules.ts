/**
 * Year-end statements on Mailings: the rules. Pure.
 *
 * In January every giver gets one correct statement of last year's giving for
 * their tax records, once. A statement is built from the gifts in the database
 * (never typed, never taken from the browser), goes through the group-email
 * pipeline so nobody is emailed twice, and is also sent to people who
 * unsubscribed from group email (it is a record for their taxes).
 *
 *   - The year is a calendar year by gift date: last year first, five on offer.
 *   - A gift whose payment method is a donor-advised fund is listed under its
 *     own heading and left out of the total (the fund's sponsor gives the tax
 *     receipt). Someone who gave only that way still gets a statement.
 *   - One email per address: people who share an address get one email with a
 *     section each.
 *   - Someone already sent their statement (or who may have been) is only sent
 *     another when the sender asks for a second copy; the database checks this
 *     again when the send starts.
 *   - An address that bounced or complained is held back.
 *
 * Owners and admins send. Members can look and send themselves a test.
 */

import { normaliseEmail } from "@/lib/mailings/links"
import type { Recipient } from "@/lib/mailings/types"

export const STATEMENT_NOTE_MAX = 600
/** Years on offer, counting back from last calendar year. */
export const STATEMENT_YEARS = 5
/** People in one request (the per-email limit is checked separately, by plan). */
export const STATEMENT_PEOPLE_MAX = 5000

// ── Which year ──────────────────────────────────────────────────────────────

/** The years on offer on `today` ("YYYY-MM-DD" in the viewer's time zone): last calendar year first. */
export function statementYears(today: string): number[] {
  const m = /^(\d{4})-\d{2}-\d{2}$/.exec(today)
  if (!m) return []
  const last = Number(m[1]) - 1
  return Array.from({ length: STATEMENT_YEARS }, (_, i) => last - i)
}

export function isStatementYear(year: unknown, today: string): year is number {
  return typeof year === "number" && Number.isInteger(year) && statementYears(today).includes(year)
}

// ── The note ────────────────────────────────────────────────────────────────

/** The optional note: plain text, trimmed, line breaks kept, 600 characters at most. */
export function cleanNote(raw: unknown): { ok: true; note: string | null } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true, note: null }
  if (typeof raw !== "string") return { ok: false }
  const note = raw.replace(/\r\n?/g, "\n").trim()
  if (note.length > STATEMENT_NOTE_MAX) return { ok: false }
  return { ok: true, note: note === "" ? null : note }
}

// ── The statement as the database froze it ──────────────────────────────────

export interface StatementGift {
  /** "YYYY-MM-DD". */
  date: string
  amount: number
  fund: string | null
}

export interface StatementAddress {
  street: string | null
  city: string | null
  state: string | null
  zip: string | null
}

/** One person's part of a statement. */
export interface StatementSection {
  donorId: string
  name: string
  address: StatementAddress
  /** Gifts made directly, oldest first. */
  gifts: StatementGift[]
  /** The sum of `gifts`, added up by the database. */
  total: number
  /** Gifts through a donor-advised fund: listed apart, not in `total`. */
  dafGifts: StatementGift[]
  dafTotal: number
}

export interface FrozenStatement {
  sections: StatementSection[]
}

/** What a statement send was marked with when it was queued. */
export interface StatementMark {
  year: number
  note: string | null
  taxId: string | null
  taxWording: string | null
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/** A number, or a number the database sent as text. Anything else is not an amount. */
function amountOf(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v)
  return null
}

const textOrNull = (v: unknown): string | null | undefined => (v === null || v === undefined ? null : typeof v === "string" ? v : undefined)

function giftsOf(v: unknown): StatementGift[] | null {
  if (!Array.isArray(v)) return null
  const out: StatementGift[] = []
  for (const g of v) {
    if (!isRecord(g)) return null
    const amount = amountOf(g.amount)
    const fund = textOrNull(g.fund)
    if (typeof g.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(g.date) || amount === null || fund === undefined) return null
    out.push({ date: g.date, amount, fund: fund?.trim() || null })
  }
  return out
}

function sectionOf(v: unknown): StatementSection | null {
  if (!isRecord(v) || typeof v.donorId !== "string" || typeof v.name !== "string") return null
  const a = isRecord(v.address) ? v.address : {}
  const street = textOrNull(a.street)
  const city = textOrNull(a.city)
  const state = textOrNull(a.state)
  const zip = textOrNull(a.zip)
  if (street === undefined || city === undefined || state === undefined || zip === undefined) return null
  const gifts = giftsOf(v.gifts)
  const dafGifts = giftsOf(v.dafGifts)
  const total = amountOf(v.total)
  const dafTotal = amountOf(v.dafTotal)
  if (!gifts || !dafGifts || total === null || dafTotal === null) return null
  if (gifts.length === 0 && dafGifts.length === 0) return null
  return { donorId: v.donorId, name: v.name, address: { street, city, state, zip }, gifts, total, dafGifts, dafTotal }
}

/** The sections the database returned (`statement_sections`), or null if any part cannot be stated exactly. */
export function parseSections(raw: unknown): StatementSection[] | null {
  if (!Array.isArray(raw)) return null
  const out: StatementSection[] = []
  for (const s of raw) {
    const section = sectionOf(s)
    if (!section) return null
    out.push(section)
  }
  return out
}

/**
 * A recipient's frozen statement. Strict on purpose: a statement that cannot
 * be read exactly is never sent as a blank or a partial one.
 */
export function parseStatement(raw: unknown): FrozenStatement | null {
  if (!isRecord(raw)) return null
  const sections = parseSections(raw.sections)
  return sections && sections.length > 0 ? { sections } : null
}

/** A person's address as lines: the street as typed, then "Town, ST 12345". */
export function addressLines(address: StatementAddress): string[] {
  const street = (address.street ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
  const stateZip = [address.state, address.zip].map((p) => p?.trim() ?? "").filter(Boolean).join(" ")
  const last = [address.city?.trim() ?? "", stateZip].filter(Boolean).join(", ")
  return last ? [...street, last] : street
}

// ── Who gets one ────────────────────────────────────────────────────────────

/**
 * ready: has an address and no statement for the year yet.
 * no_email: nothing to send to (printing comes later).
 * held: the address bounced or was reported; never sent to.
 * sent: the mail service accepted their statement.
 * unconfirmed: one was handed out and never confirmed; it may have arrived.
 */
export type PersonState = "ready" | "no_email" | "held" | "sent" | "unconfirmed"

export function personState(input: {
  hasEmail: boolean
  /** Why the address is on the do-not-email list, or null. */
  optOut: string | null
  sentAt: string | null
  unconfirmed: boolean
}): PersonState {
  if (!input.hasEmail) return "no_email"
  if (input.optOut === "bounced" || input.optOut === "complained") return "held"
  if (input.sentAt) return "sent"
  if (input.unconfirmed) return "unconfirmed"
  return "ready"
}

export const canTick = (state: PersonState): boolean => state === "ready" || state === "sent" || state === "unconfirmed"
/** Ticking this person asks "Send a second copy?" first. */
export const needsSecondCopy = (state: PersonState): boolean => state === "sent" || state === "unconfirmed"

/** One row of "Who gets one". No address is sent to the browser. */
export interface StatementPerson {
  donorId: string
  name: string
  /** Direct gifts in the year. */
  total: number
  giftCount: number
  /** Gifts through a donor-advised fund, kept apart. */
  dafTotal: number
  dafCount: number
  state: PersonState
  /** On the do-not-email list by their own choice; still gets a statement. */
  unsubscribed: boolean
  /** When their statement was sent, if it was. */
  sentAt: string | null
  /** The same number for people who share an address (they get one email); null without an address. */
  addressGroup: number | null
}

export function yearCounts(people: readonly StatementPerson[]): { gave: number; withEmail: number; noEmail: number; ready: number } {
  let noEmail = 0
  let ready = 0
  for (const p of people) {
    if (p.state === "no_email") noEmail++
    else if (p.state === "ready") ready++
  }
  return { gave: people.length, withEmail: people.length - noEmail, noEmail, ready }
}

/** What the ticked rows come to. A tick on someone who cannot be sent to counts for nothing. */
export function selectionOf(
  people: readonly StatementPerson[],
  ticked: ReadonlySet<string>,
): { people: number; emails: number; secondCopies: string[] } {
  const groups = new Set<number>()
  const secondCopies: string[] = []
  let count = 0
  let alone = 0
  for (const p of people) {
    if (!ticked.has(p.donorId) || !canTick(p.state)) continue
    count++
    if (p.addressGroup === null) alone++
    else groups.add(p.addressGroup)
    if (needsSecondCopy(p.state)) secondCopies.push(p.donorId)
  }
  return { people: count, emails: groups.size + alone, secondCopies }
}

// ── One email per address ───────────────────────────────────────────────────

export interface SendablePerson {
  donorId: string
  name: string
  firstName: string | null
  email: string | null
}

const collator = new Intl.Collator("en", { sensitivity: "base" })

/**
 * One recipient per address, by name. People who share an address are listed
 * together ("Ann Able and Bob Able"). Someone without a usable address, or
 * listed twice, is left out.
 */
export function buildRecipients(people: readonly SendablePerson[]): Recipient[] {
  const sorted = [...people].sort((a, b) => collator.compare(a.name, b.name) || (a.donorId < b.donorId ? -1 : a.donorId > b.donorId ? 1 : 0))
  const seen = new Set<string>()
  const byKey = new Map<string, { recipient: Recipient; names: string[] }>()
  for (const p of sorted) {
    if (seen.has(p.donorId) || p.email === null) continue
    const n = normaliseEmail(p.email)
    if (!n) continue
    seen.add(p.donorId)
    const existing = byKey.get(n.key)
    if (existing) {
      existing.recipient.donorIds.push(p.donorId)
      existing.names.push(p.name)
      existing.recipient.name = existing.names.join(" and ")
      existing.recipient.firstName = null
    } else {
      byKey.set(n.key, {
        recipient: { email: n.email, key: n.key, name: p.name, firstName: p.firstName, donorIds: [p.donorId] },
        names: [p.name],
      })
    }
  }
  return Array.from(byKey.values(), (v) => v.recipient)
}

// ── Starting the send ───────────────────────────────────────────────────────

export type StatementQueueOutcome =
  | { kind: "queued"; total: number }
  | { kind: "empty" | "over_month" | "over_cap" | "running" | "already_sent" | "changed" | "unknown" }

/** What `queue_statements` answered: the number of emails queued, or a refusal. */
export function statementQueueOutcome(code: number): StatementQueueOutcome {
  if (Number.isInteger(code) && code > 0) return { kind: "queued", total: code }
  switch (code) {
    case 0:
      return { kind: "empty" }
    case -3:
      return { kind: "over_month" }
    case -4:
      return { kind: "over_cap" }
    case -5:
      return { kind: "running" }
    case -6:
      return { kind: "already_sent" }
    case -7:
      return { kind: "changed" }
    default:
      return { kind: "unknown" }
  }
}

export const canSendStatements = (role: string | null | undefined): boolean => role === "owner" || role === "admin"
