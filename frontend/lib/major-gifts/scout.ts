/**
 * Major gifts: Scout's sentences and the row texts. No AI model writes any of it;
 * every line is filled in from database numbers and never states a number that
 * is not in the inputs. Pure; `today` is always passed in. Wording:
 * `design-system/vantage/pages/major-gifts.md` → "Scout's words".
 */

import { meterText } from "@/lib/donors-list/format"
import { capitalise, countWord, lowerFirst, money, monthAndYear, plural, shortDate, withArticle } from "@/lib/donor-profile/format"
import { oneAway } from "@/lib/donor-profile/summary"
import { daysBetween, relativeDay } from "@/lib/home/week"
import type { TouchpointKind } from "@/lib/meter/rules"

import type { GroupKey, OwnerOption, PersonMeter, PersonRow, PortfolioRow, ReadyDetail } from "./types"

const firstName = (full: string): string => full.trim().split(/\s+/)[0] ?? ""

function pointsToGo(m: PersonMeter): number {
  return Math.max(0, Math.round(m.capacity - m.fill))
}

function pointsAway(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "point" : "points"}`
}

// ── Summary ─────────────────────────────────────────────────────────────────

function readyPart(ready: readonly PersonRow[]): string | null {
  if (ready.length === 0) return null
  if (ready.length === 1) return `${ready[0].shortName} is ready.`
  if (ready.length === 2) return `${ready[0].shortName} and ${ready[1].shortName} are ready.`
  return `${capitalise(countWord(ready.length))} people are ready.`
}

function closestPart(close: readonly PersonRow[], kinds: readonly TouchpointKind[]): string | null {
  const [first] = close
  if (!first?.meter) return null
  const toGo = pointsToGo(first.meter)
  const kind = oneAway(kinds, toGo)
  return kind ? `${first.shortName} is one ${kind} away.` : `${first.shortName} is ${pointsAway(toGo)} away.`
}

function outOfTouchPart(out: readonly PersonRow[]): string | null {
  if (out.length === 0) return null
  if (out.length === 1) return `${out[0].shortName} has had no touchpoint in sixty days.`
  return `${capitalise(countWord(out.length))} relationships have had no touchpoint in sixty days.`
}

function askPart(openAsks: { count: number; total: number }): string | null {
  if (openAsks.count === 0) return null
  const subject = openAsks.count === 1 ? "One ask is" : `${capitalise(countWord(openAsks.count))} asks are`
  return `${subject} in motion, ${money(openAsks.total)} in all.`
}

/** Up to three sentences; null when no one is on the page. */
export function summaryLine(input: {
  groups: Record<GroupKey, PersonRow[]>
  kinds: readonly TouchpointKind[]
  meterOn: boolean
  openAsks: { count: number; total: number }
}): string | null {
  const { groups, kinds, meterOn, openAsks } = input
  const everyone = Object.values(groups).reduce((sum, list) => sum + list.length, 0)
  if (everyone === 0) return null

  const parts = meterOn
    ? [readyPart(groups.ready), closestPart(groups.close, kinds), outOfTouchPart(groups.out_of_touch)]
    : [askPart(openAsks), outOfTouchPart(groups.out_of_touch)]
  const sentences = parts.filter((p): p is string => p !== null)
  return sentences.length > 0 ? sentences.join(" ") : "Nothing is waiting on you here."
}

// ── Ready section ───────────────────────────────────────────────────────────

export function readyCardLine(detail: ReadyDetail, today: string): string {
  let first = "The meter is full."
  if (detail.filledOn !== null && detail.filledKindLabel !== null) {
    const day = relativeDay(detail.filledOn, today)
    const when = day === "today" || day === "yesterday" ? day : `on ${day}`
    first = `The meter filled ${when} with ${withArticle(detail.filledKindLabel)}.`
  }
  if (detail.touchpointsSince === 0) return first
  const since = detail.hadAsk ? "since the last ask" : "so far"
  return `${first} ${capitalise(plural(detail.touchpointsSince, "touchpoint"))} ${since}.`
}

export function emptyReadyLine(input: {
  closest: PersonRow | null
  ownerPill: { name: string; isViewer: boolean } | null
}): string {
  const { closest, ownerPill } = input
  const whose = ownerPill ? (ownerPill.isViewer ? "your" : `${ownerPill.name}'s`) : null
  const first = whose ? `Nobody in ${whose} portfolio is ready yet.` : "Nobody is ready yet."
  if (!closest?.meter) return first
  return `${first} ${closest.name} is closest, ${pointsAway(pointsToGo(closest.meter))} away.`
}

// ── Row texts ───────────────────────────────────────────────────────────────

/** "Dana's relationship · last gift $50,000 in December 2025"; "" when nothing is known. */
export function relationshipLine(p: PersonRow, team: readonly OwnerOption[], viewerId: string): string {
  const parts: string[] = []
  if (p.ownerId === viewerId) parts.push("Your relationship")
  else {
    const owner = p.ownerId === null ? undefined : team.find((t) => t.userId === p.ownerId)
    const name = owner ? firstName(owner.name) : ""
    if (name) parts.push(`${name}'s relationship`)
  }
  if (p.lastGift) {
    const when = monthAndYear(p.lastGift.date)
    parts.push(p.lastGift.amount === null ? `last gift in ${when}` : `last gift ${money(p.lastGift.amount)} in ${when}`)
  }
  return capitalise(parts.join(" · "))
}

/** "Dana looks after this · last: text on Nov 18". */
export function rowMeta(
  p: PersonRow,
  team: readonly OwnerOption[],
  viewerId: string,
  today: string,
  opts: { outOfTouch: boolean }
): string {
  const parts: string[] = []
  if (p.ownerId === viewerId) parts.push("You look after this")
  else {
    const owner = p.ownerId === null ? undefined : team.find((t) => t.userId === p.ownerId)
    const name = owner ? firstName(owner.name) : ""
    if (name) parts.push(`${name} looks after this`)
  }
  if (p.lastTouch) {
    const days = opts.outOfTouch ? `, ${daysBetween(p.lastTouch.date, today)} days ago` : ""
    parts.push(`last: ${lowerFirst(p.lastTouch.label)} on ${shortDate(p.lastTouch.date, today)}${days}`)
  } else {
    parts.push("no touchpoint yet")
  }
  return parts.join(" · ")
}

/** "100 of 150 · 50 to go"; "80 of 80 · Ready". */
export function meterToGo(m: PersonMeter): string {
  if (m.fill >= m.capacity) return meterText(m)
  const toGo = Math.max(0, Math.round(m.capacity) - Math.round(m.fill))
  return `${meterText(m)} · ${toGo} to go`
}

/** "Last gift $5,000 · Jun 12", for rows with the meter off. */
export function lastGiftLine(p: PersonRow, today: string): string | null {
  if (!p.lastGift) return null
  const day = shortDate(p.lastGift.date, today)
  return p.lastGift.amount === null ? `Last gift · ${day}` : `Last gift ${money(p.lastGift.amount)} · ${day}`
}

export function portfolioLine(r: PortfolioRow, opts: { meterOn: boolean }): string {
  const n = r.touchpointsThisWeek
  const first = `${n.toLocaleString("en-US")} ${n === 1 ? "touchpoint" : "touchpoints"} this week`
  const parts: string[] = []
  if (opts.meterOn && r.ready > 0) parts.push(`${r.ready} ready`)
  if (opts.meterOn && r.close > 0) parts.push(`${r.close} close`)
  if (r.outOfTouch > 0) parts.push(`${r.outOfTouch} out of touch`)
  return parts.length > 0 ? `${first} · ${parts.join(", ")}` : first
}

export function peopleCountLine(n: number): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`
}
