/**
 * The name index and name spotting for Capture.
 *
 * Names come from every name field a donor has (display name, first name, last
 * name, household greeting). Every way a person may be
 * written in a note ("Vanessa Hart", "Vanessa", "Hart", "Bob & Sue Smith",
 * "the Smiths") is a folded phrase pointing at the people it could be. Spotting
 * walks the note once and looks phrases up by their first word, so a
 * 5,000-person organisation costs one Map lookup per word, not one pattern per
 * name.
 */

import { COMMON_WORD_NAMES, NICKNAMES, ORGANISATION_WORDS, SHORT_WORDS, TITLES, fold, foldWithMap } from "./name-words"
import type { IndexPerson } from "./types"

type Entry = {
  ids: string[]
  /** A single word that is also an ordinary English word. */
  common: boolean
  /** A last name or family name, so "the Smiths" may stand for it. */
  last: boolean
}

export type NameIndex = {
  entries: Map<string, Entry>
  /** For each first word, the phrase lengths (in words) that start with it, longest first. */
  lengths: Map<string, number[]>
  maxWords: number
}

/** `maybeWord`: an everyday-word name ("will", "Grace") the note does not clearly use as a name. */
export type NameHit = { start: number; end: number; typed: string; personIds: string[]; maybeWord: boolean }

const MAX_PHRASE_WORDS = 8
const MAX_PARTS_FOR_COMBOS = 6
const TOKEN = /[\p{L}\p{N}]+|&/gu
/** What may sit between two words of one name: spaces, apostrophes, hyphens. */
const GAP = /^[\s'’ʼ\-‐‑]+$/u
const NOT_NAME_WORDS = new Set(["and", "the", "family", "household"])

function tokensOf(text: string): string[] {
  return text.match(TOKEN) ?? []
}

/** One whitespace-separated piece of a name, as the ways it may be written. */
function partForms(part: string): { variants: string[]; subs: string[] } {
  const tokens = part.match(/[\p{L}\p{N}]+/gu) ?? []
  if (tokens.length === 0) return { variants: [], subs: [] }
  const variants = [tokens.join(" ")]
  if (tokens.length > 1) variants.push(tokens.join(""))
  return { variants, subs: tokens.length > 1 ? tokens : [] }
}

type Parsed =
  | { kind: "organisation"; full: string }
  | { kind: "family"; surname: string }
  | { kind: "people"; persons: string[][]; connector: string[] | null }

function stripTitleAndSuffix(folded: string): string {
  let s = folded.replace(/\s+/g, " ").trim()
  s = s.replace(/[,\s]+(jr|sr|ii|iii|iv)\.?$/u, "").trim()
  for (let i = 0; i < 2; i++) {
    const m = /^([\p{L}]+)\.?\s+(.+)$/u.exec(s)
    if (m && TITLES.has(m[1]) && m[2].trim()) s = m[2].trim()
    else break
  }
  return s
}

function parseName(displayName: string): Parsed | null {
  let s = stripTitleAndSuffix(fold(displayName))
  if (!s) return null
  const words = tokensOf(s).filter((w) => w !== "&")

  const family = /^(?:the\s+)?(.+?)\s+(?:family|household)$/u.exec(s)
  if (family && !s.includes(",")) return { kind: "family", surname: family[1].trim() }

  if (words.some((w) => ORGANISATION_WORDS.has(w))) return { kind: "organisation", full: tokensOf(s).join(" ") }

  const commas = (s.match(/,/g) ?? []).length
  if (commas === 1) {
    const [left, right] = s.split(",").map((x) => x.trim())
    if (left && right) s = `${right} ${left}`
  } else if (commas > 1) {
    s = s.replace(/,/g, " ")
  }

  const parts = s
    .split(/\s+/)
    .map((p) => p.replace(/\.$/u, ""))
    .filter((p) => p && /[\p{L}\p{N}&]/u.test(p))
  if (parts.length === 0) return null
  if (parts.length > MAX_PHRASE_WORDS + 2) return null

  const k = parts.findIndex((p) => p === "and" || p === "&")
  if (k > 0 && k < parts.length - 1) {
    const L = parts.slice(0, k)
    const R = parts.slice(k + 1)
    let first: string[]
    let second: string[]
    if (L.length === 1 && R.length >= 2) {
      first = [L[0], ...R.slice(1)]
      second = R
    } else if (L.length >= 2 && R.length >= 2) {
      first = L
      second = R
    } else if (L.length >= 2 && R.length === 1) {
      first = L
      second = [R[0], L[L.length - 1]]
    } else {
      first = L
      second = R
    }
    return { kind: "people", persons: [first, second], connector: parts }
  }
  return { kind: "people", persons: [parts], connector: null }
}

/** Every combination of one variant per part, joined by spaces. */
function combos(parts: string[][]): string[] {
  let out = [""]
  for (const variants of parts) {
    const next: string[] = []
    for (const prefix of out) for (const v of variants) next.push(prefix ? `${prefix} ${v}` : v)
    out = next
    if (out.length > 64) break
  }
  return out.filter(Boolean)
}

function usableSingle(word: string): boolean {
  return (
    word.length >= 2 &&
    !SHORT_WORDS.has(word) &&
    !ORGANISATION_WORDS.has(word) &&
    !TITLES.has(word) &&
    !NOT_NAME_WORDS.has(word)
  )
}

/** Every name field of a person, each once, empty ones left out. */
export function namesOf(person: { displayName: string; otherNames?: readonly string[] }): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of [person.displayName, ...(person.otherNames ?? [])]) {
    const key = name?.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(name.trim())
  }
  return out
}

/** The words of a person's name that must never reach the model (for tests and the redaction check). */
export function nameWordsOf(displayName: string): string[] {
  const parsed = parseName(displayName)
  const out = new Set<string>()
  const add = (w: string) => {
    if (!w.includes(" ") && usableSingle(w)) out.add(w)
  }
  if (!parsed) return []
  if (parsed.kind === "organisation") {
    for (const part of parsed.full.split(" ")) {
      const { variants, subs } = partForms(part)
      for (const w of [...variants, ...subs]) add(w)
    }
  } else if (parsed.kind === "family") {
    for (const part of parsed.surname.split(/\s+/)) {
      const { variants, subs } = partForms(part)
      for (const w of [...variants, ...subs]) add(w)
    }
  } else {
    for (const person of parsed.persons) {
      for (const part of person) {
        const { variants, subs } = partForms(part)
        for (const w of [...variants, ...subs]) add(w)
      }
      const first = person[0] ? partForms(person[0]).variants[0] : undefined
      for (const nick of (first && NICKNAMES.get(first)) || []) add(nick)
    }
  }
  return [...out]
}

export function buildNameIndex(people: IndexPerson[]): NameIndex {
  const entries = new Map<string, Entry>()

  const addKey = (key: string, id: string, last = false) => {
    const words = key.split(" ")
    if (words.length > MAX_PHRASE_WORDS) return
    // A single word that is an organisation word or a title ("Sarah Church", "Tom Bishop") is still a
    // name: it is hidden like an ordinary-word name, wherever it could be a name (see commonWordUse).
    const wordLike = words.length === 1 && (ORGANISATION_WORDS.has(key) || TITLES.has(key))
    if (words.length === 1 && !wordLike && !usableSingle(key)) return
    if (wordLike && (key.length < 2 || SHORT_WORDS.has(key))) return
    const common = words.length === 1 && (wordLike || COMMON_WORD_NAMES.has(key))
    const existing = entries.get(key)
    if (existing) {
      if (!existing.ids.includes(id)) existing.ids.push(id)
      existing.last = existing.last || last
      existing.common = existing.common || common
      return
    }
    entries.set(key, { ids: [id], common, last })
  }

  const addPerson = (parts: string[], id: string) => {
    const forms = parts.map(partForms).filter((f) => f.variants.length > 0)
    if (forms.length === 0) return
    if (forms.length <= MAX_PARTS_FOR_COMBOS) {
      for (const key of combos(forms.map((f) => f.variants))) addKey(key, id)
    }
    if (forms.length >= 2) {
      const pair = [forms[0].variants, forms[forms.length - 1].variants]
      for (const key of combos(pair)) addKey(key, id)
    }
    forms.forEach((f, i) => {
      const isLast = i === forms.length - 1
      for (const w of [...f.variants, ...f.subs]) addKey(w, id, isLast && forms.length >= 2)
    })
    // Nicknames of the first name ("Dan" for "Daniel"), alone and with the last name.
    const first = forms[0].variants[0]
    for (const nick of NICKNAMES.get(first) ?? []) {
      addKey(nick, id)
      if (forms.length >= 2) for (const lastForm of forms[forms.length - 1].variants) addKey(`${nick} ${lastForm}`, id)
    }
  }

  const indexName = (name: string, personId: string) => {
    const parsed = parseName(name)
    if (!parsed) return
    if (parsed.kind === "organisation") {
      const full = parsed.full.startsWith("the ") ? parsed.full.slice(4) : parsed.full
      addKey(parsed.full, personId)
      addKey(full, personId)
      // "First Baptist" for "First Baptist Church": the name without its trailing organisation words,
      // when what is left is two words or more, or one word that is not an ordinary one.
      // Also the words before the first organisation word ("First Baptist" for "First Baptist Church of Franklin").
      const all = full.split(" ")
      const trimmed = [...all]
      while (trimmed.length > 0 && ORGANISATION_WORDS.has(trimmed[trimmed.length - 1])) trimmed.pop()
      const firstOrgWord = all.findIndex((w) => ORGANISATION_WORDS.has(w))
      const shorts = [trimmed, firstOrgWord > 0 ? all.slice(0, firstOrgWord) : []]
      for (const words of shorts) {
        const short = words.join(" ")
        if (short && short !== full && (words.length >= 2 || (short.length >= 4 && !COMMON_WORD_NAMES.has(short)))) {
          addKey(short, personId)
        }
      }
    } else if (parsed.kind === "family") {
      const s = tokensOf(parsed.surname).join(" ")
      for (const noun of ["family", "household"]) {
        addKey(`${s} ${noun}`, personId)
        addKey(`the ${s} ${noun}`, personId)
      }
      for (const part of parsed.surname.split(/\s+/)) {
        const { variants, subs } = partForms(part)
        for (const w of [...variants, ...subs]) addKey(w, personId, true)
      }
      const plural = parsed.surname.split(/\s+/).pop() ?? ""
      if (plural) addKey(`${plural.replace(/[^\p{L}\p{N}]/gu, "")}s`, personId)
    } else {
      for (const p of parsed.persons) addPerson(p, personId)
      if (parsed.connector) {
        const withWord = (w: string) =>
          parsed.connector
            ?.map((part) => (part === "and" || part === "&" ? w : part))
            .map((part) => partForms(part).variants[0] ?? part)
            .join(" ") ?? ""
        for (const w of ["and", "&"]) {
          const key = withWord(w)
          if (key) addKey(key, personId)
        }
      }
    }
  }

  for (const person of people) {
    for (const name of namesOf(person)) indexName(name, person.id)
  }

  const lengths = new Map<string, number[]>()
  let maxWords = 1
  for (const key of entries.keys()) {
    const words = key.split(" ")
    maxWords = Math.max(maxWords, words.length)
    const list = lengths.get(words[0]) ?? []
    if (!list.includes(words.length)) list.push(words.length)
    lengths.set(words[0], list)
  }
  for (const list of lengths.values()) list.sort((a, b) => b - a)
  return { entries, lengths, maxWords }
}

const QUOTE_OR_OPEN = /[\s"'“”‘’(\[]/u

/** True when the word at `start` begins a sentence (start of text, after . ! ? or a line break). */
function atSentenceStart(text: string, start: number): boolean {
  let j = start - 1
  let sawBreak = false
  while (j >= 0 && QUOTE_OR_OPEN.test(text[j])) {
    if (text[j] === "\n" || text[j] === "\r") sawBreak = true
    j--
  }
  if (j < 0 || sawBreak) return true
  const c = text[j]
  if (c === "!" || c === "?") return true
  if (c === ".") {
    const before = /([\p{L}]+)$/u.exec(text.slice(Math.max(0, j - 12), j))
    if (before && TITLES.has(fold(before[1]))) return false
    return true
  }
  return false
}

function startsUpper(text: string, start: number): boolean {
  const ch = text[start]
  return ch !== undefined && ch !== ch.toLowerCase()
}

type Tok = { word: string; fs: number; fe: number }

/** Words after which a lower-case everyday-word name is taken as a person ("coffee with grace"). */
const PERSON_CUES = new Set([
  "with", "call", "called", "calling", "met", "meet", "meeting", "saw", "see", "seeing", "visit", "visited",
  "visiting", "text", "texted", "email", "emailed", "phone", "phoned", "thank", "thanked", "tell", "told",
  "ask", "asked", "invite", "invited", "from",
])

/** Month and weekday names that are also first names, and the words that put a date before them. */
const MONTH_NAMES = new Set(["january", "march", "april", "may", "june", "august", "monday"])
const DATE_WORDS = new Set(["in", "by", "until", "till", "since", "early", "late", "mid", "next", "this", "last", "of", "before", "after", "on"])

/**
 * How a single word that is a name and also an everyday word ("will", "Grace") is used here:
 * true when it is clearly a name (capitalised mid-sentence), false when it may be a name and is
 * hidden all the same (capitalised at a sentence start, or lower case after a person word such as
 * "with" or a title, or before "'s"), null when it reads as the ordinary word and is left alone.
 */
function commonWordUse(text: string, folded: string, toks: Tok[], i: number, starts: number[]): boolean | null {
  const start = starts[toks[i].fs]
  // "in May", "by March 3": a month name used as a date is hidden all the same, but only as maybe a name.
  if (MONTH_NAMES.has(toks[i].word) && (DATE_WORDS.has(toks[i - 1]?.word ?? "") || /^\s+\d/u.test(folded.slice(toks[i].fe)))) {
    return startsUpper(text, start) || PERSON_CUES.has(toks[i - 1]?.word ?? "") ? false : null
  }
  if (startsUpper(text, start)) return !atSentenceStart(text, start)
  const prev = toks[i - 1]
  if (prev && /^[\s.]+$/u.test(folded.slice(prev.fe, toks[i].fs)) && (PERSON_CUES.has(prev.word) || TITLES.has(prev.word))) {
    return false
  }
  if (/^['’ʼ]s\b/u.test(folded.slice(toks[i].fe))) return false
  return null
}

export function spotNames(text: string, index: NameIndex): NameHit[] {
  if (index.entries.size === 0 || !text) return []
  const { folded, starts, ends } = foldWithMap(text)
  const toks: Tok[] = []
  for (const m of folded.matchAll(TOKEN)) {
    toks.push({ word: m[0], fs: m.index, fe: m.index + m[0].length })
  }

  const hits: NameHit[] = []
  let i = 0
  while (i < toks.length) {
    const lens = index.lengths.get(toks[i].word)
    const plural = lens ? null : pluralStem(toks[i].word, index)
    let hit: { len: number; entry: Entry; maybeWord: boolean } | null = null

    if (lens) {
      for (const len of lens) {
        if (i + len > toks.length) continue
        let ok = true
        for (let k = 1; k < len; k++) {
          if (!GAP.test(folded.slice(toks[i + k - 1].fe, toks[i + k].fs))) {
            ok = false
            break
          }
        }
        if (!ok) continue
        const key = len === 1 ? toks[i].word : toks.slice(i, i + len).map((t) => t.word).join(" ")
        const entry = index.entries.get(key)
        if (!entry) continue
        let maybeWord = false
        if (len === 1 && entry.common) {
          const sure = commonWordUse(text, folded, toks, i, starts)
          if (sure === null) continue
          maybeWord = !sure
        }
        hit = { len, entry, maybeWord }
        break
      }
    }
    if (!hit && plural) {
      const sure = plural.common ? commonWordUse(text, folded, toks, i, starts) : true
      if (sure !== null) hit = { len: 1, entry: plural, maybeWord: !sure }
    }

    if (hit) {
      const start = starts[toks[i].fs]
      const end = ends[toks[i + hit.len - 1].fe - 1]
      hits.push({ start, end, typed: text.slice(start, end), personIds: [...hit.entry.ids], maybeWord: hit.maybeWord })
      i += hit.len
    } else {
      i++
    }
  }
  return hits
}

/** "smiths" and "joneses" for the last name or family name they stand for, when the plural is not itself an entry. */
function pluralStem(word: string, index: NameIndex): Entry | null {
  if (word.length < 4 || !word.endsWith("s")) return null
  for (const stem of [word.slice(0, -1), word.endsWith("es") ? word.slice(0, -2) : ""]) {
    if (!stem) continue
    const entry = index.entries.get(stem)
    if (entry?.last) return entry
  }
  return null
}
