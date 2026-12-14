/** The figures fetched for the rows on screen, by column then donor id. Pure. */

import { money, shortDate } from "@/lib/donor-profile/format"

import { answerOf, readDate, readNumber, shortDay, type FieldDef } from "@/lib/reports-v2/fields"

import type { PartId } from "./parts"

export type FirstGiftValue = { date: string; amount: number | null } | null

/** A donor id missing from a column's record is still loading. */
export type PageValues = {
  given_this_year?: Record<string, number>
  lifetime?: Record<string, number | null>
  first_gift?: Record<string, FirstGiftValue>
  tags?: Record<string, string[]>
  email?: Record<string, string | null>
  phone?: Record<string, string | null>
  /** Donor id to that donor's `custom_fields`, read once if any field column is shown. */
  fields?: Record<string, Record<string, unknown>>
}

function join<T>(a: Record<string, T> | undefined, b: Record<string, T> | undefined): Record<string, T> | undefined {
  if (!a && !b) return undefined
  return { ...a, ...b }
}

/** Adds a newly fetched batch to what is held: earlier ids stay, the same id takes the newer value. */
export function mergeValues(a: PageValues, b: PageValues): PageValues {
  const out: PageValues = {}
  const given = join(a.given_this_year, b.given_this_year)
  if (given) out.given_this_year = given
  const lifetime = join(a.lifetime, b.lifetime)
  if (lifetime) out.lifetime = lifetime
  const firstGift = join(a.first_gift, b.first_gift)
  if (firstGift) out.first_gift = firstGift
  const tags = join(a.tags, b.tags)
  if (tags) out.tags = tags
  const email = join(a.email, b.email)
  if (email) out.email = email
  const phone = join(a.phone, b.phone)
  if (phone) out.phone = phone
  const fields = join(a.fields, b.fields)
  if (fields) out.fields = fields
  return out
}

/** How many tag names a cell shows before "+n". */
const TAGS_SHOWN = 2

/** The first two names, then how many more there are. */
export function tagChips(names: readonly string[]): { shown: string[]; more: number } {
  return { shown: names.slice(0, TAGS_SHOWN), more: Math.max(0, names.length - TAGS_SHOWN) }
}

function held<T>(record: Record<string, T> | undefined, donorId: string): T | undefined {
  return record && Object.hasOwn(record, donorId) ? record[donorId] : undefined
}

/**
 * A fetched column's value as plain text: what a screen reader hears and what a file holds.
 * Empty for nothing on record, for a figure not loaded yet, and for a column that is not
 * fetched for the page (those are written from the row itself).
 */
export function cellText(part: PartId, donorId: string, values: PageValues, today: string): string {
  switch (part) {
    case "given_this_year": {
      const amount = held(values.given_this_year, donorId)
      return amount === undefined ? "" : money(amount)
    }
    case "lifetime": {
      const amount = held(values.lifetime, donorId)
      return amount === undefined || amount === null || amount <= 0 ? "" : money(amount)
    }
    case "first_gift": {
      const gift = held(values.first_gift, donorId)
      if (!gift) return ""
      const day = shortDate(gift.date, today)
      return gift.amount === null ? day : `${money(gift.amount)} · ${day}`
    }
    case "tags":
      return (held(values.tags, donorId) ?? []).join("; ")
    case "email":
      return held(values.email, donorId) ?? ""
    case "phone":
      return held(values.phone, donorId) ?? ""
    default:
      return ""
  }
}

/**
 * A field column's cell as text: a number with thousands commas, a date as "Mar 3, 2019", an
 * answer that does not read as its kind as typed, nothing as "". The cell's "-" for no answer
 * is the component's job.
 */
export function fieldCellText(def: FieldDef, answers: Record<string, unknown> | undefined): string {
  const answer = answerOf(def, answers)
  if (answer === null) return ""
  if (def.kind === "number") {
    const n = readNumber(answer)
    return n === null ? answer : n.toLocaleString("en-US")
  }
  if (def.kind === "date") {
    const day = readDate(answer)
    return day === null ? answer : shortDay(day)
  }
  return answer
}
