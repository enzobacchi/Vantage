/**
 * How a QuickBooks receipt's fund name finds its fund in Vantage. Pure.
 *
 * A fund is found by its name, without regard to case. A fund renamed in
 * Vantage keeps the name QuickBooks still sends in `qb_name`, so it is also
 * found by that. When both a fund's name and another fund's remembered name
 * match, the name wins: someone who makes a new fund with the old name means it.
 */

export type FundRow = { id: string; name: string; qb_name?: string | null }

export const fundKey = (name: string): string => name.toLowerCase().trim()

/** key → fund id. */
export function buildFundLookup(rows: readonly FundRow[]): Map<string, string> {
  const lookup = new Map<string, string>()
  for (const row of rows) {
    const remembered = typeof row.qb_name === "string" ? fundKey(row.qb_name) : ""
    if (remembered && !lookup.has(remembered)) lookup.set(remembered, row.id)
  }
  for (const row of rows) {
    const key = fundKey(row.name)
    if (key) lookup.set(key, row.id)
  }
  return lookup
}

/** The fund names on these receipts that no fund answers to yet: key → the name as QuickBooks wrote it (first seen). */
export function missingFundNames(
  names: Iterable<string | null>,
  lookup: ReadonlyMap<string, string>
): Map<string, string> {
  const missing = new Map<string, string>()
  for (const name of names) {
    if (!name) continue
    const key = fundKey(name)
    if (!key || lookup.has(key) || missing.has(key)) continue
    missing.set(key, name)
  }
  return missing
}
