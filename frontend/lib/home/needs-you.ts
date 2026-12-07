import { isDue } from "@/lib/tasks/due"

import {
  NEED_REASON_ORDER,
  type MeterReading,
  type NeedReason,
  type NeedRow,
  type NeedsYou,
  type ReadyCandidate,
  type SlippingCandidate,
  type SlippingInput,
  type TaskCandidate,
  type ThanksCandidate,
} from "./types"
import { addMonths, daysBetween, monthDay, monthName, monthYear, weekdayName } from "./week"

export const THANK_MIN_AMOUNT = 500
export const MAX_ROWS = 6
export const REASON_CAPS: Record<NeedReason, number> = {
  ready_to_ask: 3,
  follow_up_due: 2,
  thank_them: 2,
  slipping_away: 1,
}
export const MORE_CAP = 25

export function qualifiesForThanks(c: {
  amount: number
  isFirstGift: boolean
  isLargestGift: boolean
}): boolean {
  return c.isFirstGift || c.isLargestGift || c.amount >= THANK_MIN_AMOUNT
}

// ---------------------------------------------------------------- slipping

function monthIndex(date: string): number {
  const [y, m] = date.split("-").map(Number)
  return y * 12 + (m - 1)
}

export function detectSlipping(input: SlippingInput, today: string): SlippingCandidate | null {
  const gifts = input.gifts.filter((g) => g.date <= today)
  if (gifts.length === 0) return null

  const m0 = monthIndex(today)
  const months = new Set(gifts.map((g) => monthIndex(g.date)))
  const lastGiftDate = gifts.reduce((latest, g) => (g.date > latest ? g.date : latest), gifts[0].date)
  const recentTotal = gifts.reduce((sum, g) => sum + g.amount, 0)
  const base = {
    donorId: input.donorId,
    name: input.name,
    lastGiftDate,
    recentTotal,
  }

  let sixInARow = true
  for (let k = 3; k <= 8; k++) {
    if (!months.has(m0 - k)) sixInARow = false
  }
  const quietSince = !months.has(m0 - 2) && !months.has(m0 - 1) && !months.has(m0)
  if (sixInARow && quietSince) {
    let streak = 0
    while (months.has(m0 - 3 - streak)) streak++
    const first = `${today.slice(0, 7)}-01`
    return {
      ...base,
      kind: "monthly_stopped",
      streakMonths: streak,
      missedMonths: [monthName(addMonths(first, -2)), monthName(addMonths(first, -1))],
    }
  }

  const in36to24 = gifts.some((g) => g.date > addMonths(today, -36) && g.date <= addMonths(today, -24))
  const in24to12 = gifts.some((g) => g.date > addMonths(today, -24) && g.date <= addMonths(today, -12))
  const inLast12 = gifts.some((g) => g.date > addMonths(today, -12))
  if (in36to24 && in24to12 && !inLast12) {
    return { ...base, kind: "annual_lapsed", streakMonths: 0, missedMonths: null }
  }
  return null
}

// --------------------------------------------------------------- sentences

/** "$5,000" for whole dollars; cents only when present. */
function money(n: number): string {
  const whole = Math.round(n * 100) % 100 === 0
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
}

export function readyLine(c: ReadyCandidate): string {
  const n = Math.round(Math.min(c.fill, c.capacity))
  const cap = Math.round(c.capacity)
  const head = `The meter is full, ${n} of ${cap}.`
  if (c.lastGiftAmount != null && c.lastGiftDate) {
    return `${head} Last gift was ${money(c.lastGiftAmount)} in ${monthYear(c.lastGiftDate)}.`
  }
  return `${head} No gift on record yet.`
}

export function followUpLine(dueDate: string, today: string): string {
  const n = daysBetween(dueDate, today)
  if (n <= 0) return "Due today."
  if (n === 1) return "Due yesterday."
  return `Due ${n} days ago.`
}

export function thanksLine(c: ThanksCandidate, today: string): string {
  const n = daysBetween(c.giftDate, today)
  let when: string
  if (n === 0) when = "today"
  else if (n === 1) when = "yesterday"
  else if (n >= 2 && n <= 6) when = `on ${weekdayName(c.giftDate)}`
  else when = `on ${monthDay(c.giftDate)}`
  const suffix = c.isFirstGift ? ", their first gift" : c.isLargestGift ? ", their largest yet" : ""
  return `Their ${money(c.amount)} gift arrived ${when}${suffix}.`
}

const NUMBER_WORDS: Record<number, string> = {
  6: "six",
  7: "seven",
  8: "eight",
  9: "nine",
  10: "ten",
  11: "eleven",
}

function streakDuration(months: number): string {
  if (months >= 36) return "three years"
  if (months >= 24) return "two years"
  if (months >= 12) return "a year"
  return `${NUMBER_WORDS[Math.max(6, months)] ?? String(months)} months`
}

export function slippingLine(c: SlippingCandidate): string {
  if (c.kind === "monthly_stopped" && c.missedMonths) {
    return `Gave every month for ${streakDuration(c.streakMonths)}. ${c.missedMonths[0]} and ${c.missedMonths[1]} did not arrive.`
  }
  return `Gave two years running. Nothing has arrived since ${monthYear(c.lastGiftDate)}.`
}

const COUNT_WORDS: Record<number, string> = { 2: "Two", 3: "Three", 4: "Four", 5: "Five", 6: "Six" }

export function headline(args: {
  firstName: string | null
  count: number
  hour: number
  /** false only when the organisation is known to have nobody in it yet. */
  hasPeople?: boolean | null
}): string {
  const greeting = args.hour < 12 ? "Good morning" : args.hour < 17 ? "Good afternoon" : "Good evening"
  const name = args.firstName?.trim()
  const first = name ? `${greeting}, ${name}.` : `${greeting}.`
  let second: string
  if (args.count <= 0 && args.hasPeople === false) second = "Let's get your people in."
  else if (args.count <= 0) second = "Nobody needs you right now."
  else if (args.count === 1) second = "One person needs you today."
  else second = `${COUNT_WORDS[args.count] ?? String(args.count)} people need you today.`
  return `${first} ${second}`
}

// ------------------------------------------------------------------ build

export interface NeedsYouInput {
  today: string
  ready: ReadyCandidate[]
  tasks: TaskCandidate[]
  thanks: ThanksCandidate[]
  slipping: SlippingCandidate[]
  meters?: Record<string, MeterReading>
}

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, "en")

export function buildNeedsYou(input: NeedsYouInput): NeedsYou {
  const { today, meters } = input
  const meterFor = (donorId: string): MeterReading | null => meters?.[donorId] ?? null

  const ready = input.ready
    .filter((c) => c.capacity > 0 && c.fill >= c.capacity)
    .sort((a, b) => b.capacity - a.capacity || b.fill - a.fill || byName(a, b))
  const tasks = input.tasks
    .filter((c) => isDue(c.dueDate, today))
    .sort((a, b) => (a.dueDate < b.dueDate ? 1 : a.dueDate > b.dueDate ? -1 : 0) || byName(a, b))
  const thanks = input.thanks
    .filter(qualifiesForThanks)
    .sort((a, b) => b.amount - a.amount || byName(a, b))
  const rank = (c: SlippingCandidate): number => (c.kind === "monthly_stopped" ? 0 : 1)
  const slipping = [...input.slipping].sort(
    (a, b) => rank(a) - rank(b) || b.recentTotal - a.recentTotal || byName(a, b)
  )

  const taken = new Set<string>()
  const claim = <T extends { donorId: string }>(list: T[]): T[] =>
    list.filter((c) => {
      if (taken.has(c.donorId)) return false
      taken.add(c.donorId)
      return true
    })

  const candidates: Record<NeedReason, NeedRow[]> = {
    ready_to_ask: claim(ready).map((c) => ({
      key: `ready_to_ask:${c.donorId}`,
      reason: "ready_to_ask",
      donorId: c.donorId,
      name: c.name,
      scoutLine: readyLine(c),
      detail: null,
      meter: { fill: c.fill, capacity: c.capacity },
    })),
    follow_up_due: claim(tasks).map((c) => ({
      key: `follow_up_due:${c.taskId}`,
      reason: "follow_up_due",
      donorId: c.donorId,
      name: c.name,
      scoutLine: followUpLine(c.dueDate, today),
      detail: c.text?.trim() ? c.text.trim() : null,
      meter: meterFor(c.donorId),
      taskId: c.taskId,
    })),
    thank_them: claim(thanks).map((c) => ({
      key: `thank_them:${c.donorId}`,
      reason: "thank_them",
      donorId: c.donorId,
      name: c.name,
      scoutLine: thanksLine(c, today),
      detail: null,
      meter: meterFor(c.donorId),
      donationIds: c.donationIds,
    })),
    slipping_away: claim(slipping).map((c) => ({
      key: `slipping_away:${c.donorId}`,
      reason: "slipping_away",
      donorId: c.donorId,
      name: c.name,
      scoutLine: slippingLine(c),
      detail: null,
      meter: meterFor(c.donorId),
    })),
  }

  const picked: Record<NeedReason, number> = {
    ready_to_ask: 0,
    follow_up_due: 0,
    thank_them: 0,
    slipping_away: 0,
  }
  let chosen = 0
  let progressed = true
  while (chosen < MAX_ROWS && progressed) {
    progressed = false
    for (const reason of NEED_REASON_ORDER) {
      if (chosen >= MAX_ROWS) break
      if (picked[reason] >= REASON_CAPS[reason] || picked[reason] >= candidates[reason].length) continue
      picked[reason] += 1
      chosen += 1
      progressed = true
    }
  }

  const rows: NeedRow[] = []
  const more: Record<NeedReason, NeedRow[]> = {
    ready_to_ask: [],
    follow_up_due: [],
    thank_them: [],
    slipping_away: [],
  }
  const moreCounts: Record<NeedReason, number> = {
    ready_to_ask: 0,
    follow_up_due: 0,
    thank_them: 0,
    slipping_away: 0,
  }
  let remaining = 0
  for (const reason of NEED_REASON_ORDER) {
    rows.push(...candidates[reason].slice(0, picked[reason]))
    const rest = candidates[reason].slice(picked[reason])
    remaining += rest.length
    moreCounts[reason] = rest.length
    more[reason] = rest.slice(0, MORE_CAP)
  }
  return { rows, more, moreCounts, total: rows.length + remaining }
}
