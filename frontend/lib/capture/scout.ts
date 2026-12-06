/**
 * Every sentence Scout says on the Capture screen. Filled in by code from the
 * cards; the model never writes these. Numbers are words up to ten.
 */

import { monthDay } from "@/lib/home/week"

import type { CaptureCard, CapturePerson } from "./types"

const WORDS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]

export function numberWord(n: number): string {
  return Number.isInteger(n) && n >= 0 && n <= 10 ? WORDS[n] : String(n)
}

function capitalise(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function dollars(amount: number): string {
  const whole = Number.isInteger(amount)
  const [int, frac] = (whole ? String(amount) : amount.toFixed(2)).split(".")
  return `$${int.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${frac ? `.${frac}` : ""}`
}

/** The one dollar amount written in a note, or null when there is none or more than one. */
export function giftAmountIn(note: string): number | null {
  const amounts = new Set<number>()
  for (const m of note.matchAll(/\$\s?(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,2})?/g)) {
    amounts.add(Number(`${m[1].replace(/,/g, "")}${m[2] ?? ""}`))
  }
  return amounts.size === 1 ? [...amounts][0] : null
}

export function heardSummary(args: {
  cards: CaptureCard[]
  heardNothing: boolean
  giftMentioned: boolean
  tooMany: boolean
  /** The amount in the note, when it could be read. */
  giftAmount?: number | null
}): string {
  if (args.tooMany) return "That's more than ten touchpoints. Try it in two goes."
  const n = args.cards.length
  const gift = args.giftMentioned
    ? ` Gifts are logged under Giving, so I left the ${args.giftAmount != null ? dollars(args.giftAmount) : "gift"} out.`
    : ""
  if (n === 0) return `I didn't hear a touchpoint in that.${gift}`

  const needEye = args.cards.filter((c) => c.person.status !== "matched").length
  const heard = `I heard ${numberWord(n)} touchpoint${n === 1 ? "" : "s"}.`
  let tail: string
  if (needEye === 0) {
    tail = n === 1 ? "It's ready to save." : n === 2 ? "Both are ready to save." : `All ${numberWord(n)} are ready to save.`
  } else if (n === 1) {
    tail = "It needs your eye."
  } else {
    tail = needEye === 1 ? "One needs your eye." : `${capitalise(numberWord(needEye))} need your eye.`
  }
  return `${heard} ${tail}${gift}`
}

export function saveButtonLabel(n: number): string {
  if (n === 1) return "Save this one"
  if (n === 2) return "Save both"
  return `Save all ${numberWord(n)}`
}

/** Why Save is off, or null when every card has a person. */
export function saveBlockedReason(cards: CaptureCard[], _people: Record<string, CapturePerson>): string | null {
  const open = cards.filter((c) => c.person.status !== "matched")
  if (open.length === 0) return null
  if (open.length > 1) return `Choose a person for ${open.length} cards first.`
  const only = open[0].person
  if (only.status === "choose") return `Choose which ${only.typed.trim().split(/\s+/)[0]} first.`
  return "Choose a person first."
}

export function savedSentence(args: {
  count: number
  readyNames: string[]
  followUpDates: string[]
  checkInDone: boolean
}): string {
  const base = `Saved ${numberWord(args.count)} touchpoint${args.count === 1 ? "" : "s"}.`
  const clauses: string[] = []
  const names = args.readyNames
  if (names.length === 1) clauses.push(`${names[0]} is ready to ask`)
  else if (names.length > 1) {
    clauses.push(`${names.slice(0, -1).join(", ")} and ${names[names.length - 1]} are ready to ask`)
  }
  const dates = args.followUpDates
  if (dates.length === 1) clauses.push(`a check-in is set for ${monthDay(dates[0])}`)
  else if (dates.length > 1) clauses.push(`${numberWord(dates.length)} check-ins are set`)
  if (args.checkInDone) clauses.push("today's check-in is marked done")
  if (clauses.length === 0) return base

  let joined: string
  if (clauses.length === 1) joined = clauses[0]
  else if (clauses.length === 2) joined = `${clauses[0]}, and ${clauses[1]}`
  else joined = `${clauses.slice(0, -1).join(", ")}, and ${clauses[clauses.length - 1]}`
  return `${base} ${capitalise(joined)}.`
}

/** Under "Which Ruth?" when more people matched than are listed. Null when everyone is listed. */
export function moreMatchesLine(word: string, shown: number, total: number): string | null {
  if (total <= shown) return null
  return `The ${shown} you were in touch with most recently, of ${total} named ${word}. For anyone else, choose Someone else and type their full name.`
}

export function cantFindLine(typed: string): string {
  return `I can't find ${typed}.`
}
