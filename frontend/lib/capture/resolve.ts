/**
 * From the model's answer to the cards on the review screen. Everything about
 * who a card is for, what it says and when it happened is settled here, in
 * code, from the database's people and the note as typed.
 */

import { monthName } from "@/lib/home/week"

import { resolveFollowUp, resolveHappened } from "./dates"
import { fold } from "./name-words"
import { restoreText } from "./redact"
import {
  MAX_CANDIDATES,
  MAX_CARDS,
  MAX_FOLLOW_UP_WHAT_CHARS,
  MAX_REMEMBER_CHARS,
  type CaptureCard,
  type CapturePerson,
  type CardPerson,
  type DueCheckIn,
  type MeterBefore,
  type ModelAnswer,
  type ModelTouchpoint,
  type Placeholder,
} from "./types"

const TOKEN = /\[(?:PERSON|EMAIL|PHONE)_\d+\]/g
const FALLBACK_WORDS_CHARS = 280

export type ResolveArgs = {
  answer: ModelAnswer
  /** The note as typed. */
  note: string
  placeholders: Placeholder[]
  people: Record<string, CapturePerson>
  dueCheckIns: Record<string, DueCheckIn[]>
  kinds: { key: string; label: string; baseType: string }[]
  today: string
}

function collapse(text: string): string {
  return fold(text).replace(/\s+/g, " ").trim()
}

/** Cut at a word boundary so the result is at most `max` characters. */
function cutAtWord(text: string, max: number): string {
  const t = text.trim()
  if (t.length <= max) return t
  const head = t.slice(0, max)
  if (/\s/.test(t[max])) return head.trim()
  const space = head.search(/\s\S*$/)
  return (space > 0 ? head.slice(0, space) : head).trim()
}

export function orderCandidates(ids: readonly string[], people: Record<string, CapturePerson>): string[] {
  const time = (id: string): number => {
    const t = people[id]?.lastTouchpointAt ? Date.parse(people[id].lastTouchpointAt as string) : NaN
    return Number.isNaN(t) ? -Infinity : t
  }
  return [...ids].sort((a, b) => {
    const ta = time(a)
    const tb = time(b)
    if (ta !== tb) return ta < tb ? 1 : -1
    const byName = (people[a]?.name ?? "").localeCompare(people[b]?.name ?? "")
    return byName !== 0 ? byName : a.localeCompare(b)
  })
}

/**
 * Which people to load in full for the cards: every id of a group of at most MAX_CANDIDATES, and for a
 * bigger group (a common first name) only the MAX_CANDIDATES that "Which Ruth?" will list, chosen in
 * `orderCandidates`' order from names and last-touch days alone, so the rest are never read.
 */
export function idsToLoad(
  groups: readonly (readonly string[])[],
  names: ReadonlyMap<string, string>,
  lastTouch: Readonly<Record<string, string | null | undefined>>,
): string[] {
  const out = new Set<string>()
  for (const group of groups) {
    if (group.length <= MAX_CANDIDATES) {
      for (const id of group) out.add(id)
      continue
    }
    const light: Record<string, CapturePerson> = {}
    for (const id of group) {
      light[id] = { id, name: names.get(id) ?? "", town: null, lastGift: null, lastTouchpointAt: lastTouch[id] ?? null }
    }
    for (const id of orderCandidates(group, light).slice(0, MAX_CANDIDATES)) out.add(id)
  }
  return [...out]
}

type Subject = { person: CardPerson; dedupe: string }

function subjectsFor(
  entries: string[],
  tokens: Map<string, Placeholder>,
  people: Record<string, CapturePerson>,
): Subject[] {
  const out: Subject[] = []
  const seen = new Set<string>()
  const push = (s: Subject) => {
    if (seen.has(s.dedupe)) return
    seen.add(s.dedupe)
    out.push(s)
  }
  for (const raw of entries) {
    const entry = raw.trim()
    if (!entry) continue
    const found = entry.match(TOKEN)
    if (!found) {
      push({ person: { status: "missing", typed: entry }, dedupe: `missing:${collapse(entry)}` })
      continue
    }
    for (const token of found) {
      const ph = tokens.get(token)
      if (!ph) {
        push({ person: { status: "missing", typed: "someone" }, dedupe: "missing:someone" })
      } else if (ph.kind !== "person") {
        continue
      } else if (ph.personIds.length === 1) {
        push({ person: { status: "matched", personId: ph.personIds[0], typed: ph.typed }, dedupe: `person:${ph.personIds[0]}` })
      } else if (ph.personIds.length > 1) {
        push({
          person: {
            status: "choose",
            typed: ph.typed,
            candidateIds: orderCandidates(ph.personIds, people).slice(0, MAX_CANDIDATES),
            matchCount: ph.personIds.length,
          },
          dedupe: `choose:${token}`,
        })
      } else {
        push({ person: { status: "missing", typed: ph.typed }, dedupe: `missing:${collapse(ph.typed)}` })
      }
    }
  }
  if (out.length === 0) out.push({ person: { status: "missing", typed: "someone" }, dedupe: "missing:someone" })
  return out
}

function wordsFor(restored: string, note: string, subject: CardPerson): string {
  const original = collapse(note)
  const wanted = collapse(restored)
  if (wanted && original.includes(wanted)) return restored.replace(/\s+/g, " ").trim()
  const typed = subject.typed
  if (typed && typed !== "someone") {
    const needle = collapse(typed)
    const sentence = note
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .find((s) => s && collapse(s).includes(needle))
    if (sentence) return sentence
  }
  return note.replace(/\s+/g, " ").trim().slice(0, FALLBACK_WORDS_CHARS)
}

/** True when the answer holds more cards than MAX_CARDS (a touchpoint with two people is two cards). */
export function exceedsCardLimit(args: ResolveArgs): boolean {
  return buildCards(args).length > MAX_CARDS
}

export function resolveCards(args: ResolveArgs): CaptureCard[] {
  return finishCards(buildCards(args), args)
}

/** Everyone a touchpoint's people could be, or null when one of them is not a known placeholder. */
function peopleIdsOf(tp: ModelTouchpoint, tokens: Map<string, Placeholder>): Set<string> | null {
  const ids = new Set<string>()
  for (const entry of tp.people) {
    const found = entry.match(TOKEN)
    if (!found || entry.replace(TOKEN, "").trim() !== "") return null
    for (const token of found) {
      const ph = tokens.get(token)
      if (!ph || ph.kind !== "person" || ph.personIds.length === 0) return null
      for (const id of ph.personIds) ids.add(id)
    }
  }
  return ids.size > 0 ? ids : null
}

/**
 * A sentence that only adds detail to a contact already described ("Vanessa asked about the matching
 * gift" after the dinner) is part of that contact, not a touchpoint of its own. The model is told so;
 * this holds it to that: a "note" with no time of its own, about people who were all in an earlier
 * touchpoint of this note, joins that touchpoint (its words are added on, and its follow-up and
 * detail are kept when the earlier one has none).
 */
export function mergeDetailTouchpoints(touchpoints: readonly ModelTouchpoint[], tokens: Map<string, Placeholder>): ModelTouchpoint[] {
  const out: { tp: ModelTouchpoint; ids: Set<string> | null }[] = []
  for (const tp of touchpoints) {
    const ids = peopleIdsOf(tp, tokens)
    const detailOnly = !tp.planOnly && tp.kind.trim().toLowerCase() === "note" && !tp.happened.phrase
    if (detailOnly && ids) {
      const host = [...out].reverse().find((o) => !o.tp.planOnly && o.ids && [...ids].every((id) => o.ids?.has(id)))
      if (host) {
        host.tp = {
          ...host.tp,
          words: `${host.tp.words.trim()} ${tp.words.trim()}`,
          followUp: host.tp.followUp ?? tp.followUp,
          remember: host.tp.remember ?? tp.remember,
        }
        continue
      }
    }
    out.push({ tp, ids })
  }
  return out.map((o) => o.tp)
}

function buildCards(args: ResolveArgs): CaptureCard[] {
  const { answer, note, placeholders, people, kinds, today } = args
  const tokens = new Map(placeholders.map((p) => [p.token, p]))
  const cards: CaptureCard[] = []

  for (const tp of mergeDetailTouchpoints(answer.touchpoints, tokens)) {
    const wanted = tp.kind.trim().toLowerCase()
    const kind = kinds.find((k) => k.key.toLowerCase() === wanted || k.label.toLowerCase() === wanted)
    const planOnly = tp.planOnly === true
    const kindKey = planOnly ? "note" : kind ? kind.key : "note"
    // Date words are read by code from the note as typed: a hidden name ("in [PERSON_2]" for "in May") is put back first.
    const phrase = (p: string | null) => (p ? restoreText(p, placeholders) : null)
    const happenedOn = planOnly ? today : resolveHappened(phrase(tp.happened.phrase), tp.happened.date, today)
    const restoredWords = restoreText(tp.words, placeholders)
    const rememberText = planOnly ? "" : cutAtWord(restoreText(tp.remember ?? "", placeholders), MAX_REMEMBER_CHARS)
    const remember = rememberText ? rememberText : null

    let followUp: CaptureCard["followUp"] = null
    let followUpDroppedPast = false
    if (tp.followUp) {
      const res = resolveFollowUp(phrase(tp.followUp.phrase), tp.followUp.date, today)
      followUpDroppedPast = res.droppedPast
      const what = cutAtWord(restoreText(tp.followUp.what, placeholders), MAX_FOLLOW_UP_WHAT_CHARS)
      if (res.date && what) followUp = { what, date: res.date }
    }

    for (const subject of subjectsFor(tp.people, tokens, people)) {
      cards.push({
        key: "",
        person: subject.person,
        planOnly,
        kindKey,
        happenedOn,
        words: wordsFor(restoredWords, note, subject.person),
        remember,
        followUp: followUp ? { ...followUp } : null,
        followUpDroppedPast,
        checkIn: null,
        checkInTicked: false,
      })
    }
  }

  return cards
}

function finishCards(cards: CaptureCard[], args: ResolveArgs): CaptureCard[] {
  const { dueCheckIns } = args
  const kept = cards.slice(0, MAX_CARDS)
  const withCheckIn = new Set<string>()
  kept.forEach((card, i) => {
    card.key = `c${i + 1}`
    // A plan is not a contact, so it never marks a check-in done.
    if (card.person.status !== "matched" || card.planOnly) return
    const id = card.person.personId
    const due = dueCheckIns[id] ?? []
    if (due.length === 1 && !withCheckIn.has(id)) {
      withCheckIn.add(id)
      card.checkIn = due[0]
      card.checkInTicked = true
    }
  })
  return kept
}

/** The card for a person the user chose, with the person's own check-in worked out again. */
export function choosePerson(card: CaptureCard, personId: string, dueCheckIns: Record<string, DueCheckIn[]>): CaptureCard {
  const due = card.planOnly ? [] : (dueCheckIns[personId] ?? [])
  const checkIn = due.length === 1 ? due[0] : null
  return {
    ...card,
    person: { status: "matched", personId, typed: card.person.typed },
    checkIn,
    checkInTicked: checkIn !== null,
  }
}

function dollars(amount: number): string {
  return `$${String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`
}

/** The line under a name in "Which Ruth?". */
export function candidateReason(person: CapturePerson, due: DueCheckIn[], today: string): string {
  const parts: string[] = []
  if (person.town) parts.push(person.town)
  if (person.lastGift) {
    const date = person.lastGift.date.slice(0, 10)
    const sameYear = date.slice(0, 4) === today.slice(0, 4)
    parts.push(`last gave ${dollars(person.lastGift.amount)} in ${monthName(date)}${sameYear ? "" : ` ${date.slice(0, 4)}`}`)
  }
  if (due.length === 1) parts.push(due[0].dueDate < today ? "check-in overdue" : "check-in due today")
  return parts.length ? parts.join(" · ") : "No gifts or touchpoints yet"
}

export type CardMeter = { before: number; after: number; capacity: number; filled: boolean }

/** Meter numbers per card: a person's cards run on from where the one before ended. */
export function cardMeters(
  cards: CaptureCard[],
  meters: MeterBefore | null,
  pointsFor: (kindKey: string) => number,
): Record<string, CardMeter | null> {
  const running = new Map<string, number>()
  const out: Record<string, CardMeter | null> = {}
  for (const card of cards) {
    if (!meters || card.person.status !== "matched" || card.planOnly) {
      out[card.key] = null
      continue
    }
    const id = card.person.personId
    const meter = meters[id]
    if (!meter) {
      out[card.key] = null
      continue
    }
    const before = running.get(id) ?? meter.fill
    const after = before + pointsFor(card.kindKey)
    running.set(id, after)
    out[card.key] = { before, after, capacity: meter.capacity, filled: before < meter.capacity && after >= meter.capacity }
  }
  return out
}
