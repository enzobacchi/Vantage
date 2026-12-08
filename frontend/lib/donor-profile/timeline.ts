/**
 * Experience v2 donor profile: the history timeline and the open follow-ups.
 * Pure; "today" and the time zone are passed in.
 */

import { daysBetween, localDate } from "@/lib/home/week"
import { paymentMethodLabel,touchpointLabel } from "@/lib/home/derive"
import type { TouchpointKind } from "@/lib/meter/rules"
import { ownerWording } from "@/lib/tasks/owners"

import { longDate, money, shortDate, yearOf } from "./format"
import type {
  AskInput,
  FollowUp,
  GiftInput,
  InteractionInput,
  Timeline,
  TimelineFilter,
  TimelineRow,
} from "./types"

interface SortableRow {
  row: TimelineRow
  /** Epoch ms of the instant; 0 for a gift or an invalid instant. */
  instant: number
}

function isTask(i: InteractionInput): boolean {
  return i.type === "task"
}

/** The local day of an ISO instant, or null when it is not a valid date. */
function dayOf(instant: string, timeZone: string): string | null {
  return Number.isNaN(Date.parse(instant)) ? null : localDate(instant, timeZone)
}

function trimmed(text: string | null | undefined): string {
  return text?.trim() ?? ""
}

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`
}

function dateLabel(date: string | null, today: string): string {
  return date ? shortDate(date, today) : "No date"
}

// ── Touchpoints ─────────────────────────────────────────────────────────────

function touchpointRow(
  i: InteractionInput,
  opts: { kinds: readonly TouchpointKind[]; people: Readonly<Record<string, string>>; timeZone: string; today: string; meterOn: boolean }
): SortableRow {
  let date = dayOf(i.date, opts.timeZone)
  // A follow-up keeps its due day and nothing records when it was marked done, so one finished
  // ahead of time is shown on today rather than on a day that has not come yet.
  if (isTask(i) && date !== null && date > opts.today) date = opts.today
  const subject = trimmed(i.subject)
  const content = trimmed(i.content)
  let title: string
  let note: string | null
  let shownSubject: string | null = null

  if (isTask(i)) {
    title = "Follow-up done"
    note = subject || content || null
  } else {
    title = touchpointLabel(opts.kinds, i.touchpointType, i.type)
    note = content || null
    if (
      subject &&
      subject.toLowerCase() !== title.toLowerCase() &&
      subject.toLowerCase() !== (note ?? "").toLowerCase()
    ) {
      shownSubject = subject
    }
  }

  return {
    instant: date ? Date.parse(i.date) : 0,
    row: {
      key: `touchpoint:${i.id}`,
      kind: "touchpoint",
      date,
      dateLabel: dateLabel(date, opts.today),
      title,
      who: i.createdBy ? (opts.people[i.createdBy] ?? null) : null,
      subject: shownSubject,
      note,
      effect: opts.meterOn && i.points > 0 ? `+${i.points}` : null,
    },
  }
}

// ── Gifts ───────────────────────────────────────────────────────────────────

const SOURCE_PHRASES: Record<string, string> = {
  quickbooks: "arrived through QuickBooks",
  manual: "entered by hand",
  csv_import: "imported",
  sample: "sample data",
}

function giftWho(g: GiftInput): string | null {
  // "Other" says nothing about how the gift was paid, so it is left out.
  const method = g.paymentMethod?.trim().toLowerCase() === "other" ? null : paymentMethodLabel(g.paymentMethod)
  const phrase = g.source ? (SOURCE_PHRASES[g.source] ?? null) : null
  if (method === "QuickBooks" && g.source === "quickbooks") return phrase
  const parts = [method, phrase].filter((p): p is string => p !== null)
  return parts.length > 0 ? parts.join(" · ") : null
}

function giftNote(g: GiftInput, timeZone: string, today: string): string | null {
  const sentences: string[] = []
  const designation = trimmed(g.designation)
  if (designation) sentences.push(sentence(designation))
  const memo = trimmed(g.memo)
  if (memo && !memo.startsWith("qb_sales_receipt_id:")) sentences.push(sentence(memo))
  if (g.thankedAt) {
    const day = dayOf(g.thankedAt, timeZone)
    if (day) sentences.push(`Thanked ${longDate(day, today)}.`)
  }
  return sentences.length > 0 ? sentences.join(" ") : null
}

function giftRow(g: GiftInput, timeZone: string, today: string): SortableRow {
  return {
    instant: 0,
    row: {
      key: `gift:${g.id}`,
      kind: "gift",
      date: g.date,
      dateLabel: dateLabel(g.date, today),
      title: `Gift of ${money(g.amount)}`,
      who: giftWho(g),
      subject: null,
      note: giftNote(g, timeZone, today),
      effect: money(g.amount),
    },
  }
}

// ── Asks ────────────────────────────────────────────────────────────────────

const ASK_EFFECTS: Record<string, string> = {
  gave_full: "Yes",
  gave_partial: "In part",
  declined_lower_meter: "No",
  declined_raise_capacity: "No",
}

function outcomeSentence(a: AskInput): string | null {
  switch (a.outcome) {
    case "gave_full":
      return "The answer was yes."
    case "gave_partial":
      return a.amountGiven !== null && a.amountAsked !== null
        ? `They gave ${money(a.amountGiven)} of the ${money(a.amountAsked)} asked.`
        : "They gave part of it."
    case "declined_lower_meter":
    case "declined_raise_capacity":
      return "The answer was no."
    default:
      return null
  }
}

function meterSentence(a: AskInput): string {
  if (a.capacityAfter !== a.capacityBefore) {
    const direction = a.capacityAfter > a.capacityBefore ? "up" : "down"
    return `Full now means ${a.capacityAfter}, ${direction} from ${a.capacityBefore}.`
  }
  if (a.fillAfter !== a.fillBefore) return `The meter went from ${a.fillBefore} to ${a.fillAfter}.`
  return `The meter stayed at ${a.fillBefore}.`
}

function askRow(
  a: AskInput,
  opts: { people: Readonly<Record<string, string>>; timeZone: string; today: string }
): SortableRow {
  const date = dayOf(a.askedAt, opts.timeZone)
  const own = trimmed(a.note)
  const sentences = [own ? sentence(own) : null, outcomeSentence(a), meterSentence(a)].filter(
    (s): s is string => s !== null
  )
  return {
    instant: date ? Date.parse(a.askedAt) : 0,
    row: {
      key: `ask:${a.id}`,
      kind: "ask",
      date,
      dateLabel: dateLabel(date, opts.today),
      title: a.amountAsked !== null && a.amountAsked > 0 ? `Asked for ${money(a.amountAsked)}` : "Recorded an ask",
      who: a.recordedBy ? (opts.people[a.recordedBy] ?? null) : null,
      subject: null,
      note: sentences.join(" "),
      effect: ASK_EFFECTS[a.outcome] ?? null,
    },
  }
}

// ── Timeline ────────────────────────────────────────────────────────────────

function compareRows(a: SortableRow, b: SortableRow): number {
  const da = a.row.date
  const db = b.row.date
  if (da !== db) {
    if (da === null) return 1
    if (db === null) return -1
    return da < db ? 1 : -1
  }
  const giftA = a.row.kind === "gift"
  const giftB = b.row.kind === "gift"
  if (giftA !== giftB) return giftA ? -1 : 1
  if (a.instant !== b.instant) return b.instant - a.instant
  return a.row.key < b.row.key ? -1 : a.row.key > b.row.key ? 1 : 0
}

export function buildTimeline(input: {
  interactions: readonly InteractionInput[]
  gifts: readonly GiftInput[]
  asks: readonly AskInput[]
  kinds: readonly TouchpointKind[]
  people: Readonly<Record<string, string>>
  timeZone: string
  today: string
  meterOn: boolean
}): Timeline {
  const { timeZone, today, meterOn } = input
  const items: SortableRow[] = [
    ...input.interactions
      .filter((i) => !(isTask(i) && i.status === "pending"))
      .map((i) => touchpointRow(i, { kinds: input.kinds, people: input.people, timeZone, today, meterOn })),
    ...input.gifts.map((g) => giftRow(g, timeZone, today)),
    ...(meterOn ? input.asks.map((a) => askRow(a, { people: input.people, timeZone, today })) : []),
  ]
  items.sort(compareRows)
  const rows = items.map((i) => i.row)

  const datedRows = rows.filter((r): r is TimelineRow & { date: string } => r.date !== null)
  const oldest = datedRows.length > 0 ? datedRows[datedRows.length - 1].date : null
  const count = (kind: TimelineRow["kind"]) => rows.filter((r) => r.kind === kind).length

  return {
    rows,
    sinceYear: oldest ? yearOf(oldest) : null,
    counts: { all: rows.length, touchpoints: count("touchpoint"), gifts: count("gift"), asks: count("ask") },
  }
}

const FILTER_KINDS: Record<Exclude<TimelineFilter, "all">, TimelineRow["kind"]> = {
  touchpoints: "touchpoint",
  gifts: "gift",
  asks: "ask",
}

export function filterTimeline(rows: readonly TimelineRow[], filter: TimelineFilter): TimelineRow[] {
  if (filter === "all") return [...rows]
  return rows.filter((r) => r.kind === FILTER_KINDS[filter])
}

// ── Follow-ups ──────────────────────────────────────────────────────────────

function dueLabel(dueDate: string, today: string): string {
  const days = daysBetween(today, dueDate)
  if (days === 0) return "Due today"
  if (days === 1) return "Due tomorrow"
  if (days > 1) return `Due ${longDate(dueDate, today)}`
  if (days === -1) return "Due yesterday"
  return `Was due ${longDate(dueDate, today)}`
}

export function buildFollowUps(
  interactions: readonly InteractionInput[],
  opts: {
    today: string
    timeZone: string
    /** The owner wording is built only when `showOwner` is true, and then needs `userId` and `people`. */
    userId?: string
    people?: Readonly<Record<string, string>>
    showOwner?: boolean
  }
): FollowUp[] {
  const out: FollowUp[] = []
  for (const i of interactions) {
    if (!isTask(i) || i.status !== "pending") continue
    const dueDate = dayOf(i.date, opts.timeZone)
    if (!dueDate) continue
    out.push({
      id: i.id,
      text: trimmed(i.subject) || trimmed(i.content) || "Follow up",
      dueDate,
      dueLabel: dueLabel(dueDate, opts.today),
      overdue: dueDate < opts.today,
      ownerId: i.assignedTo ?? null,
      ownerLabel:
        opts.showOwner && opts.userId
          ? ownerWording(
              { ownerId: i.assignedTo ?? null, addedBy: i.createdBy },
              { userId: opts.userId, people: opts.people ?? {} }
            )
          : null,
    })
  }
  return out.sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
