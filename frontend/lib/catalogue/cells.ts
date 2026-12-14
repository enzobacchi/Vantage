/** The figures fetched for the rows on screen, by column then donor id. Pure. */

import { money, shortDate } from "@/lib/donor-profile/format"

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
