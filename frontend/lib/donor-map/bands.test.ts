import { describe, expect, it } from "vitest"

import {
  BAND_COLOURS,
  BAND_RADIUS,
  DEFAULT_BREAKS,
  MAX_BREAK,
  bandLabels,
  bandOf,
  bandSummary,
  bandsKey,
  countByBand,
  parseBreaks,
  sameBreaks,
  serialiseBreaks,
  validBreaks,
} from "./bands"

describe("bandOf", () => {
  it("puts each amount in its band, each band including its starting amount (as v1 does)", () => {
    expect(bandOf(0, DEFAULT_BREAKS)).toBe(0)
    expect(bandOf(499.99, DEFAULT_BREAKS)).toBe(0)
    expect(bandOf(500, DEFAULT_BREAKS)).toBe(1)
    expect(bandOf(4999, DEFAULT_BREAKS)).toBe(1)
    expect(bandOf(5000, DEFAULT_BREAKS)).toBe(2)
    expect(bandOf(19999.5, DEFAULT_BREAKS)).toBe(2)
    expect(bandOf(20000, DEFAULT_BREAKS)).toBe(3)
    expect(bandOf(5_000_000, DEFAULT_BREAKS)).toBe(3)
  })

  it("puts a number that is not a number in the lowest band", () => {
    expect(bandOf(Number.NaN, DEFAULT_BREAKS)).toBe(0)
  })

  it("follows the user's own amounts", () => {
    expect(bandOf(150, [100, 1000, 10000])).toBe(1)
    expect(bandOf(99, [100, 1000, 10000])).toBe(0)
  })
})

describe("validBreaks and parseBreaks", () => {
  it("accepts three whole, rising amounts from 1 up to the cap", () => {
    expect(validBreaks([1, 2, 3])).toBe(true)
    expect(validBreaks([100, 1000, MAX_BREAK])).toBe(true)
  })

  it("refuses amounts that do not rise, are not whole, are out of range or are the wrong number", () => {
    expect(validBreaks([500, 500, 20000])).toBe(false)
    expect(validBreaks([5000, 500, 20000])).toBe(false)
    expect(validBreaks([0, 500, 20000])).toBe(false)
    expect(validBreaks([1.5, 500, 20000])).toBe(false)
    expect(validBreaks([500, 5000, MAX_BREAK + 1])).toBe(false)
    expect(validBreaks([500, 5000])).toBe(false)
    expect(validBreaks([500, 5000, 20000, 50000])).toBe(false)
  })

  it("reads back what it wrote, and anything else is the defaults", () => {
    expect(parseBreaks(serialiseBreaks([100, 1000, 10000]))).toEqual([100, 1000, 10000])
    expect(parseBreaks(null)).toEqual(DEFAULT_BREAKS)
    expect(parseBreaks("not json")).toEqual(DEFAULT_BREAKS)
    expect(parseBreaks('{"a":1}')).toEqual(DEFAULT_BREAKS)
    expect(parseBreaks('["500","5000","20000"]')).toEqual(DEFAULT_BREAKS)
    expect(parseBreaks("[3,2,1]")).toEqual(DEFAULT_BREAKS)
  })

  it("compares by value", () => {
    expect(sameBreaks([1, 2, 3], [1, 2, 3])).toBe(true)
    expect(sameBreaks([1, 2, 3], [1, 2, 4])).toBe(false)
  })

  it("keeps each user's bands under their own key", () => {
    expect(bandsKey("u1")).toBe("vantage:v2:donor-map-bands:u1")
  })
})

describe("labels, counts and the summary", () => {
  it("labels the defaults with no overlap between bands", () => {
    expect(bandLabels(DEFAULT_BREAKS)).toEqual(["Under $500", "$500 to $4,999", "$5,000 to $19,999", "$20,000 and up"])
  })

  it("names a one-dollar band by its one amount", () => {
    expect(bandLabels([1, 2, 3])).toEqual(["Under $1", "$1", "$2", "$3 and up"])
  })

  it("counts everyone once, so the counts add up to the people given", () => {
    const amounts = [0, 10, 500, 7000, 7000, 25000]
    const counts = countByBand(amounts, DEFAULT_BREAKS)
    expect(counts).toEqual([2, 1, 2, 1])
    expect(counts.reduce((a, b) => a + b, 0)).toBe(amounts.length)
  })

  it("states every band's real count for screen readers", () => {
    expect(bandSummary(DEFAULT_BREAKS, [2, 1, 2, 0])).toBe(
      "Dots are coloured and sized by lifetime giving: 2 people under $500, 1 person $500 to $4,999, 2 people $5,000 to $19,999, 0 people $20,000 and up."
    )
  })
})

describe("look", () => {
  it("grows the dot with the band, so bands are not told apart by colour alone", () => {
    for (let i = 1; i < BAND_RADIUS.length; i++) expect(BAND_RADIUS[i]).toBeGreaterThan(BAND_RADIUS[i - 1])
  })

  it("has four distinct colours per theme and never marigold (kept for Ready)", () => {
    for (const theme of ["light", "dark"] as const) {
      const fill = BAND_COLOURS[theme].fill
      expect(new Set(fill).size).toBe(4)
      expect(fill.map((c) => c.toUpperCase())).not.toContain("#F5A20B")
    }
  })

  it("steps one way in lightness per theme, so the bands still read apart without colour vision", () => {
    const channel = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const light = BAND_COLOURS.light.fill.map(luminance)
    const dark = BAND_COLOURS.dark.fill.map(luminance)
    for (let i = 1; i < 4; i++) {
      expect(light[i]).toBeLessThan(light[i - 1])
      expect(dark[i]).toBeGreaterThan(dark[i - 1])
    }
  })

  it("keeps every pair of bands clearly apart, not four shades of one", () => {
    // CIE76 colour difference in Lab. The single indigo ramp this replaced had a closest pair near 12.
    const lab = (hex: string) => {
      const lin = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      const [r, g, b] = lin
      const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
      const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
      const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
      const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
    }
    const apart = (a: string, b: string) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]))
    for (const theme of ["light", "dark"] as const) {
      const fill = BAND_COLOURS[theme].fill
      for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(apart(fill[i], fill[j])).toBeGreaterThan(25)
    }
  })
})
