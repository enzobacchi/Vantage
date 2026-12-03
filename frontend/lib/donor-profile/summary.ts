/**
 * Scout's words on the v2 donor profile: the header line, the meter and its legend, the
 * summary sentences and the notes list. Pure: "today" is always passed in, and no
 * sentence states a number that is not in the inputs.
 */

import { localDate } from "@/lib/home/week"
import { touchpointLabel } from "@/lib/home/derive"
import type { TouchpointKind } from "@/lib/meter/rules"
import type { DonorMeter } from "@/lib/meter/service"

import { capitalise, longDate, lowerFirst, money, monthAndYear, monthNear, plural, withArticle, yearOf } from "./format"
import type { GiftInput, InteractionInput, MeterSegment, MeterView, NoteInput, NoteView, StandingView } from "./types"

/** The legend shows at most this many segments from touchpoints. */
const MAX_TOUCHPOINT_SEGMENTS = 12

// ── Header ──────────────────────────────────────────────────────────────────

export function headerLine(input: {
  city: string | null
  state: string | null
  firstGiftYear: number | null
  assigneeName: string | null
  assigneeIsViewer: boolean
}): string | null {
  const place = [input.city, input.state]
    .map((p) => (p ?? "").trim())
    .filter((p) => p !== "")
    .join(", ")
  const assignee = input.assigneeName?.trim() ?? ""
  const parts: string[] = []
  if (place) parts.push(place)
  if (input.firstGiftYear !== null) parts.push(`Giving since ${input.firstGiftYear}`)
  if (input.assigneeIsViewer) parts.push("You look after this relationship")
  else if (assignee) parts.push(`${assignee} looks after this relationship`)
  return parts.length > 0 ? parts.join(" · ") : null
}

// ── Meter ───────────────────────────────────────────────────────────────────

/** Kinds that count toward a meter, cheapest first; array order breaks ties. */
function fillingKinds(kinds: readonly TouchpointKind[], toGo: number): TouchpointKind[] {
  return kinds
    .filter((k) => k.points > 0 && k.baseType !== "task" && k.points >= toGo)
    .map((k, index) => ({ k, index }))
    .sort((a, b) => a.k.points - b.k.points || a.index - b.index)
    .map((entry) => entry.k)
}

/** "coffee or meal" when one such touchpoint would fill what is left; null when none would. */
export function oneAway(kinds: readonly TouchpointKind[], toGo: number): string | null {
  if (toGo <= 0) return null
  const [cheapest] = fillingKinds(kinds, toGo)
  return cheapest ? lowerFirst(cheapest.label) : null
}

export function buildMeterView(input: {
  meter: DonorMeter
  kinds: readonly TouchpointKind[]
  timeZone: string
  today: string
}): MeterView {
  const { meter, kinds, timeZone, today } = input
  const capacity = meter.status.capacity
  const rawFill = meter.status.fill
  const fill = Math.min(rawFill, capacity)
  const ready = meter.status.ready
  const toGo = Math.max(0, capacity - rawFill)

  const n = meter.touchpoints.length
  const touchpointPoints = meter.touchpoints.reduce((sum, t) => sum + t.points, 0)
  const carried = Math.max(0, rawFill - touchpointPoints)
  const denominator = Math.max(rawFill, capacity, 1)
  const width = (points: number) => Math.round((points / denominator) * 1000) / 10

  const segments: MeterSegment[] = []
  if (carried > 0) {
    segments.push({
      key: "carried",
      carried: true,
      points: carried,
      widthPct: width(carried),
      label: meter.lastAsk
        ? `${carried} left after the ${monthNear(localDate(meter.lastAsk.askedAt, timeZone), today)} ask`
        : `${carried} carried over`,
    })
  }

  const oldestFirst = [...meter.touchpoints].reverse()
  const kept = n > MAX_TOUCHPOINT_SEGMENTS ? oldestFirst.slice(n - (MAX_TOUCHPOINT_SEGMENTS - 1)) : oldestFirst
  if (n > MAX_TOUCHPOINT_SEGMENTS) {
    const merged = oldestFirst.slice(0, n - (MAX_TOUCHPOINT_SEGMENTS - 1))
    const sum = merged.reduce((s, t) => s + t.points, 0)
    segments.push({
      key: "earlier",
      carried: false,
      points: sum,
      widthPct: width(sum),
      label: `${capitalise(plural(merged.length, "earlier touchpoint"))} +${sum}`,
    })
  }
  for (const t of kept) {
    segments.push({
      key: t.id,
      carried: false,
      points: t.points,
      widthPct: width(t.points),
      label: `${touchpointLabel(kinds, t.kind, t.type)} +${t.points}`,
    })
  }

  let ariaLabel = `Meter: ${fill} of ${capacity} points.${ready ? " Full." : ""}`
  if (carried > 0 && n > 0) {
    ariaLabel += ` ${carried} carried over, ${touchpointPoints} added by ${plural(n, "touchpoint")} since.`
  } else if (carried > 0) {
    ariaLabel += ` ${carried} carried over.`
  } else if (n > 0) {
    ariaLabel += ` ${touchpointPoints} added by ${plural(n, "touchpoint")}.`
  }

  let hint: string | null = null
  if (!ready) {
    hint = `${toGo} to go.`
    const [a, b] = fillingKinds(kinds, toGo)
    if (a && b) hint += ` ${capitalise(withArticle(a.label))} or ${withArticle(b.label)} fills it.`
    else if (a) hint += ` ${capitalise(withArticle(a.label))} fills it.`
  }

  return {
    fill,
    capacity,
    ready,
    toGo,
    countLabel: ready ? `${fill} of ${capacity} · Ready` : `${fill} of ${capacity}`,
    segments,
    ariaLabel,
    hint,
    capacitySource: meter.capacitySource,
    suggestedCapacity: meter.suggestedCapacity,
    ask: { status: meter.status, cycleStartedAt: meter.cycleStartedAt },
  }
}

// ── Summary ─────────────────────────────────────────────────────────────────

export interface SummaryInput {
  /** The donor's short name, e.g. "Vanessa". */
  name: string
  today: string
  timeZone: string
  /** null when the touchpoint meter is switched off for the organisation. */
  meter: DonorMeter | null
  kinds: readonly TouchpointKind[]
  gifts: readonly GiftInput[]
  interactions: readonly InteractionInput[]
}

type DatedGift = GiftInput & { date: string }

/** Latest dated gift; on the same day, the larger. */
function latestGift(gifts: readonly GiftInput[]): DatedGift | null {
  let best: DatedGift | null = null
  for (const g of gifts) {
    if (g.date === null) continue
    if (best === null || g.date > best.date || (g.date === best.date && g.amount > best.amount)) {
      best = g as DatedGift
    }
  }
  return best
}

function askSentence(input: SummaryInput, lastAsk: NonNullable<DonorMeter["lastAsk"]>): string | null {
  const when = monthNear(localDate(lastAsk.askedAt, input.timeZone), input.today)
  const forAmt = lastAsk.amountAsked ? ` for ${money(lastAsk.amountAsked)}` : ""
  switch (lastAsk.outcome) {
    case "gave_full":
      return `The ${when} ask${forAmt} was a yes.`
    case "gave_partial":
      return lastAsk.amountGiven != null
        ? `The ${when} ask${forAmt} brought in ${money(lastAsk.amountGiven)}.`
        : `The ${when} ask${forAmt} was a yes in part.`
    case "declined_lower_meter":
    case "declined_raise_capacity":
      return `The ${when} ask${forAmt} was a no.`
    default:
      return null
  }
}

function meterSummary(input: SummaryInput, meter: DonorMeter): string[] {
  const { name, kinds } = input
  const capacity = meter.status.capacity
  const rawFill = meter.status.fill
  const fill = Math.min(rawFill, capacity)
  const ready = meter.status.ready
  const toGo = Math.max(0, capacity - rawFill)
  const n = meter.touchpoints.length
  const away = ready ? null : oneAway(kinds, toGo)
  const lastAsk = meter.lastAsk

  const sentences: string[] = []
  let leadForm: "ready" | "away" | "at" | "empty"
  if (ready) {
    leadForm = "ready"
    sentences.push(`${name} is ready to ask. The meter is full at ${fill} of ${capacity}.`)
  } else if (away && fill > 0) {
    // An empty meter is said plainly, even when one visit would fill a small one.
    leadForm = "away"
    sentences.push(`${name} is one ${away} from ready.`)
  } else if (fill > 0) {
    leadForm = "at"
    sentences.push(`${name}'s meter is at ${fill} of ${capacity}.`)
  } else {
    leadForm = "empty"
    sentences.push(`${name}'s meter is empty.`)
  }

  if (lastAsk) {
    const ask = askSentence(input, lastAsk)
    if (ask) sentences.push(ask)
  }

  if (ready) {
    if (input.gifts.length === 0) sentences.push("No gifts have arrived yet.")
    else {
      const last = latestGift(input.gifts)
      if (last) sentences.push(`The last gift was ${money(last.amount)} in ${monthAndYear(last.date)}.`)
    }
  } else if (n >= 1 && leadForm === "away") {
    sentences.push(
      `${capitalise(plural(n, "touchpoint"))} ${lastAsk ? "since" : "so far"} ${n === 1 ? "has" : "have"} brought the meter to ${fill} of ${capacity}.`
    )
  } else if (n >= 1 && leadForm === "at") {
    sentences.push(
      lastAsk ? `${capitalise(plural(n, "touchpoint"))} logged since.` : `${capitalise(plural(n, "touchpoint"))} so far.`
    )
  } else if (n === 0) {
    sentences.push(lastAsk ? "Nothing has been logged since." : "No touchpoints have been logged yet.")
  }
  return sentences
}

function givingSummary(input: SummaryInput): string[] {
  const { name, gifts, interactions, kinds, timeZone, today } = input
  const sentences: string[] = []

  if (gifts.length === 0) {
    sentences.push(`${name} has not given yet.`)
  } else if (gifts.length === 1) {
    const [g] = gifts
    sentences.push(
      g.date
        ? `${name} has given once: ${money(g.amount)} in ${monthAndYear(g.date)}.`
        : `${name} has given once: ${money(g.amount)}.`
    )
  } else {
    const totalCents = gifts.reduce((sum, g) => sum + Math.round(g.amount * 100), 0)
    const years = gifts.flatMap((g) => (g.date ? [yearOf(g.date)] : []))
    const firstYear = years.length > 0 ? Math.min(...years) : null
    sentences.push(
      `${name} has given ${money(totalCents / 100)} across ${plural(gifts.length, "gift")}${firstYear ? ` since ${firstYear}` : ""}.`
    )
    const last = latestGift(gifts)
    if (last) sentences.push(`The last was ${money(last.amount)} in ${monthAndYear(last.date)}.`)
  }

  let latest: InteractionInput | null = null
  for (const i of interactions) {
    if (i.type === "task") continue
    if (latest === null || i.date > latest.date) latest = i
  }
  sentences.push(
    latest
      ? `The last touchpoint was ${withArticle(touchpointLabel(kinds, latest.touchpointType, latest.type))} on ${longDate(localDate(latest.date, timeZone), today)}.`
      : "No touchpoints have been logged yet."
  )
  return sentences
}

export function buildSummary(input: SummaryInput): string {
  const sentences = input.meter ? meterSummary(input, input.meter) : givingSummary(input)
  return sentences.join(" ")
}

export function buildStanding(input: SummaryInput): StandingView {
  return {
    summary: buildSummary(input),
    meter: input.meter
      ? buildMeterView({ meter: input.meter, kinds: input.kinds, timeZone: input.timeZone, today: input.today })
      : null,
  }
}

// ── Notes ───────────────────────────────────────────────────────────────────

export function buildNotes(input: {
  recordNotes: string | null
  notes: readonly NoteInput[]
  timeZone: string
  today: string
}): NoteView[] {
  const views: NoteView[] = []
  const record = input.recordNotes?.trim() ?? ""
  if (record) views.push({ id: "record", text: record, sourceLabel: "From the donor record" })

  const ordered = [...input.notes].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  for (const n of ordered) {
    const text = n.note.trim()
    if (!text) continue
    views.push({
      id: n.id,
      text,
      sourceLabel: `Added ${longDate(localDate(n.createdAt, input.timeZone), input.today)}`,
    })
  }
  return views
}
