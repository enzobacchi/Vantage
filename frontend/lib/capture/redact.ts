/**
 * Hiding names, emails and phone numbers from the model, and putting them back.
 *
 * The only text the model sees is the note after `redactNote`. Every name that
 * the index can spot becomes [PERSON_n] (a name that is also an everyday word,
 * used where it could be a name, too, marked `maybeWord`); emails and phone numbers become
 * [EMAIL_n] and [PHONE_n]. `restoreText` undoes it for text the model wrote.
 */

import { COMMON_WORD_NAMES, ORGANISATION_WORDS, SHORT_WORDS, TITLES, fold } from "./name-words"
import { nameWordsOf, namesOf, spotNames, type NameIndex } from "./names"
import type { IndexPerson, Placeholder } from "./types"

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g
const PHONE_US =
  /(?<![\d])(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-]?)\d{3}[\s.-]?\d{4}(?!\d)/g
const PHONE_SEVEN = /(?<![\d])\d{3}[\s.-]\d{4}(?!\d)/g
const PHONE_RUN = /(?<![\d$.,])\d{2,4}(?:[\s.-]\d{2,4}){2,}(?![\d])/g
const LOOKS_LIKE_PLACEHOLDER = /\[([A-Z_]+\d*)\]/g
const KNOWN_TOKEN = /\[(?:PERSON|EMAIL|PHONE)_\d+\]/g

type Range = { start: number; end: number }

function digitsOf(s: string): string {
  return s.replace(/\D/g, "")
}

/** A date written with digits and separators is not a phone number. */
function looksLikeDate(s: string): boolean {
  return /^\d{4}[-.\s]\d{1,2}[-.\s]\d{1,2}$/.test(s) || /^\d{1,2}[-.\s]\d{1,2}[-.\s]\d{2,4}$/.test(s)
}

function phoneRanges(text: string, taken: Range[]): Range[] {
  const found: Range[] = []
  for (const re of [PHONE_US, PHONE_SEVEN, PHONE_RUN]) {
    for (const m of text.matchAll(re)) {
      const value = m[0].trim()
      const digits = digitsOf(value)
      if (digits.length < 7) continue
      if (re === PHONE_RUN && looksLikeDate(value)) continue
      found.push({ start: m.index, end: m.index + m[0].length })
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end)
  const out: Range[] = []
  for (const r of found) {
    const last = out[out.length - 1]
    if (last && r.start < last.end) continue
    if (taken.some((t) => r.start < t.end && r.end > t.start)) continue
    out.push(r)
  }
  return out
}

export function redactNote(text: string, index: NameIndex): { redacted: string; placeholders: Placeholder[] } {
  const clean = text.replace(LOOKS_LIKE_PLACEHOLDER, "($1)")

  type Piece = Range & { kind: "person" | "email" | "phone"; ids: string[]; maybeWord?: boolean }
  const pieces: Piece[] = []

  const emailRanges: Range[] = []
  for (const m of clean.matchAll(EMAIL)) {
    const r = { start: m.index, end: m.index + m[0].length }
    emailRanges.push(r)
    pieces.push({ ...r, kind: "email", ids: [] })
  }
  for (const r of phoneRanges(clean, emailRanges)) pieces.push({ ...r, kind: "phone", ids: [] })

  const claimed = [...pieces]
  for (const hit of spotNames(clean, index)) {
    if (claimed.some((c) => hit.start < c.end && hit.end > c.start)) continue
    pieces.push({ start: hit.start, end: hit.end, kind: "person", ids: hit.personIds, maybeWord: hit.maybeWord })
  }
  pieces.sort((a, b) => a.start - b.start)

  const counters = { person: 0, email: 0, phone: 0 }
  const byValue = new Map<string, string>()
  const placeholders: Placeholder[] = []
  let out = ""
  let cursor = 0
  for (const piece of pieces) {
    const typed = clean.slice(piece.start, piece.end)
    const normal =
      piece.kind === "email" ? typed.toLowerCase() : piece.kind === "phone" ? digitsOf(typed) : fold(typed).replace(/\s+/g, " ")
    const valueKey = `${piece.kind}:${normal}`
    let token = byValue.get(valueKey)
    if (!token) {
      counters[piece.kind] += 1
      token = `[${piece.kind.toUpperCase()}_${counters[piece.kind]}]`
      byValue.set(valueKey, token)
      const placeholder: Placeholder = { token, kind: piece.kind, typed, personIds: piece.ids }
      if (piece.maybeWord) placeholder.maybeWord = true
      placeholders.push(placeholder)
    } else if (!piece.maybeWord) {
      // Used clearly as a name anywhere in the note: it is a name throughout.
      const placeholder = placeholders.find((p) => p.token === token)
      if (placeholder) delete placeholder.maybeWord
    }
    out += clean.slice(cursor, piece.start) + token
    cursor = piece.end
  }
  out += clean.slice(cursor)
  return { redacted: out, placeholders }
}

/** Puts typed words back for known tokens; any other token becomes "someone". */
export function restoreText(text: string, placeholders: Placeholder[]): string {
  const typedBy = new Map(placeholders.map((p) => [p.token, p.typed]))
  return text
    .replace(KNOWN_TOKEN, (token) => typedBy.get(token) ?? "someone")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
}

/**
 * Test helper: the name words of the given people that appear, as whole words,
 * in `input`. Ordinary-word names, short words, titles and organisation words
 * are not counted (the index hides those only where they could be a name, see commonWordUse).
 */
export function readerInputContainsNames(input: string, people: IndexPerson[]): string[] {
  const folded = fold(input)
  const words = new Set(folded.match(/[\p{L}\p{N}]+/gu) ?? [])
  for (const w of fold(input).replace(/['’ʼ\-‐‑]/g, "").match(/[\p{L}\p{N}]+/gu) ?? []) words.add(w)
  const found = new Set<string>()
  for (const person of people) {
    for (const word of namesOf(person).flatMap(nameWordsOf)) {
      if (word.length < 2) continue
      if (SHORT_WORDS.has(word) || ORGANISATION_WORDS.has(word) || COMMON_WORD_NAMES.has(word) || TITLES.has(word)) continue
      if (words.has(word)) found.add(word)
    }
  }
  return [...found]
}
