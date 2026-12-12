/** The figures fetched for the rows on screen, by column then donor id. Pure. */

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
