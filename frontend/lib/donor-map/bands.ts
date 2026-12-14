/**
 * Giving bands for the v2 donor map: every dot is coloured and sized by the donor's lifetime giving, in four
 * bands whose three starting amounts each user can set (saved in their browser). Pure: reading and writing
 * storage is the caller's job.
 *
 * Colours are literals because Mapbox paint cannot take var(). The bands are a cool family (gray, sky,
 * blue, violet) chosen to stay apart, and they also step one way in lightness: lighter to deeper on the light map, dimmer to
 * brighter on the dark one. So the bands read apart with any kind of colour vision. Marigold and orange are
 * left for Ready, and red is left out because it reads as a warning. Size grows with the band too.
 */

/** Where the second, third and top bands start, in whole dollars. v1's map used the same defaults. */
export type Breaks = readonly [number, number, number]

export const DEFAULT_BREAKS: Breaks = [500, 5000, 20000]

/** The largest amount a band may start at. */
export const MAX_BREAK = 100_000_000

export const BAND_COUNT = 4

export type Band = 0 | 1 | 2 | 3

export const bandsKey = (viewerId: string): string => `vantage:v2:donor-map-bands:${viewerId}`

/** The band an amount falls in: each band includes its starting amount. */
export function bandOf(amount: number, breaks: Breaks): Band {
  if (!(amount >= breaks[0])) return 0
  if (amount < breaks[1]) return 1
  if (amount < breaks[2]) return 2
  return 3
}

/** True when the three amounts are whole dollars from 1 up to `MAX_BREAK`, each more than the one before. */
export function validBreaks(b: readonly number[]): b is Breaks {
  return (
    b.length === 3 &&
    b.every((n) => Number.isInteger(n) && n >= 1 && n <= MAX_BREAK) &&
    b[0] < b[1] &&
    b[1] < b[2]
  )
}

export function parseBreaks(raw: string | null): Breaks {
  if (raw === null) return DEFAULT_BREAKS
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return DEFAULT_BREAKS
  }
  if (!Array.isArray(data) || !data.every((n) => typeof n === "number")) return DEFAULT_BREAKS
  return validBreaks(data) ? [data[0], data[1], data[2]] : DEFAULT_BREAKS
}

export function serialiseBreaks(b: Breaks): string {
  return JSON.stringify(b)
}

export const sameBreaks = (a: Breaks, b: Breaks): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]

const dollars = (n: number): string => `$${n.toLocaleString("en-US")}`

/** "Under $500", "$500 to $4,999", "$5,000 to $19,999", "$20,000 and up". */
export function bandLabels(b: Breaks): [string, string, string, string] {
  const range = (from: number, to: number) => (to - 1 === from ? dollars(from) : `${dollars(from)} to ${dollars(to - 1)}`)
  return [`Under ${dollars(b[0])}`, range(b[0], b[1]), range(b[1], b[2]), `${dollars(b[2])} and up`]
}

/** How many people are in each band. */
export function countByBand(amounts: Iterable<number>, b: Breaks): [number, number, number, number] {
  const counts: [number, number, number, number] = [0, 0, 0, 0]
  for (const a of amounts) counts[bandOf(a, b)] += 1
  return counts
}

const peopleWord = (n: number): string => `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`

/** The screen-reader summary of the legend, with the real counts. */
export function bandSummary(b: Breaks, counts: readonly number[]): string {
  const labels = bandLabels(b)
  const parts = labels.map((l, i) => `${peopleWord(counts[i] ?? 0)} ${l.charAt(0).toLowerCase()}${l.slice(1)}`)
  return `Dots are coloured and sized by lifetime giving: ${parts.join(", ")}.`
}

/** Dot radius in pixels for each band. The legend's swatches use the same sizes. */
export const BAND_RADIUS: readonly [number, number, number, number] = [3.5, 5, 6.5, 8.5]

export interface BandColours {
  fill: readonly [string, string, string, string]
  /** The thin outline that keeps overlapping dots apart. */
  stroke: string
}

export const BAND_COLOURS: Record<"light" | "dark", BandColours> = {
  light: { fill: ["#858C99", "#128FC2", "#3457D5", "#3B1A80"], stroke: "#FFFFFF" },
  dark: { fill: ["#6F7786", "#1496B8", "#93A2FF", "#F0E4FF"], stroke: "#14132E" },
}
