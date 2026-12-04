import { describe, expect, it } from "vitest"

import { legMiles, legSeconds, nearestNeighbourOrder, shortestOrder } from "./order"

type Table = Array<Array<number | null>>

function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function randomTable(n: number, seed: number): number[][] {
  const next = seeded(seed)
  return Array.from({ length: n + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === j ? 0 : Math.floor(next() * 3000) + 60))
  )
}

function total(table: ReadonlyArray<ReadonlyArray<number | null>>, order: readonly number[]): number {
  let prev = 0
  let sum = 0
  for (const stop of order) {
    sum += table[prev][stop + 1] as number
    prev = stop + 1
  }
  return sum
}

function permutations(n: number): number[][] {
  if (n === 0) return [[]]
  const out: number[][] = []
  const rec = (rest: number[], acc: number[]) => {
    if (rest.length === 0) return void out.push(acc)
    for (let i = 0; i < rest.length; i++) rec([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, rest[i]])
  }
  rec(Array.from({ length: n }, (_, i) => i), [])
  return out
}

describe("shortestOrder", () => {
  it("handles no stops, one and two", () => {
    expect(shortestOrder([[0]])).toEqual([])
    expect(shortestOrder([[0, 5], [5, 0]])).toEqual([0])
    expect(
      shortestOrder([
        [0, 10, 5],
        [10, 0, 1],
        [5, 1, 0],
      ])
    ).toEqual([1, 0])
    expect(
      shortestOrder([
        [0, 5, 10],
        [5, 0, 1],
        [10, 1, 0],
      ])
    ).toEqual([0, 1])
  })

  it("beats nearest-neighbour on an asymmetric table", () => {
    // The nearest first stop (A, 1s) leads into 100s legs; B then C then A costs 2 + 1 + 1.
    const t = [
      [0, 1, 2, 100],
      [100, 0, 100, 100],
      [100, 100, 0, 1],
      [100, 1, 100, 0],
    ]
    const best = shortestOrder(t)
    expect(best).toEqual([1, 2, 0])
    expect(total(t, best as number[])).toBe(4)
    expect(total(t, [0, 1, 2])).toBe(102)
  })

  it("matches the brute-force minimum for n = 1 to 8", () => {
    for (let n = 1; n <= 8; n++) {
      for (const seed of [1, 7, 42]) {
        const t = randomTable(n, seed * 100 + n)
        const order = shortestOrder(t)
        expect(order).not.toBeNull()
        const best = Math.min(...permutations(n).map((p) => total(t, p)))
        expect(total(t, order as number[])).toBe(best)
        expect([...(order as number[])].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i))
      }
    }
  })

  it("solves ten stops", () => {
    const t = randomTable(10, 99)
    const order = shortestOrder(t)
    expect(order).toHaveLength(10)
    expect(new Set(order).size).toBe(10)
  })

  it("prefers the lexicographically smaller order on a tie", () => {
    const flat = Array.from({ length: 4 }, (_, i) => Array.from({ length: 4 }, (_, j) => (i === j ? 0 : 100)))
    expect(shortestOrder(flat)).toEqual([0, 1, 2])
  })

  it("is null for a table it cannot use", () => {
    const ok = randomTable(3, 5)
    expect(shortestOrder([])).toBeNull()
    expect(shortestOrder(ok.map((r) => r.slice(0, 3)))).toBeNull()
    expect(shortestOrder(ok.slice(0, 3))).toBeNull()
    const withNull: Table = ok.map((r) => [...r])
    withNull[1][2] = null
    expect(shortestOrder(withNull)).toBeNull()
    const withNaN: Table = ok.map((r) => [...r])
    withNaN[0][1] = Number.NaN
    expect(shortestOrder(withNaN)).toBeNull()
    const withNeg: Table = ok.map((r) => [...r])
    withNeg[3][1] = -1
    expect(shortestOrder(withNeg)).toBeNull()
    const withInf: Table = ok.map((r) => [...r])
    withInf[2][3] = Infinity
    expect(shortestOrder(withInf)).toBeNull()
  })

  it("does not need entries it never uses (the way back to the start, the diagonal)", () => {
    const t: Table = randomTable(3, 5).map((r) => [...r])
    t[1][0] = null
    t[2][0] = null
    t[0][0] = null
    t[1][1] = null
    expect(shortestOrder(t)).not.toBeNull()
  })

  it("is null for eleven stops", () => {
    expect(shortestOrder(randomTable(11, 3))).toBeNull()
  })
})

describe("legSeconds", () => {
  it("lists each leg along the order, first leg from the start", () => {
    const t = [
      [0, 10, 20],
      [11, 0, 30],
      [21, 31, 0],
    ]
    expect(legSeconds(t, [1, 0])).toEqual([20, 31])
    expect(legSeconds(t, [0, 1])).toEqual([10, 30])
    expect(legSeconds(t, [])).toEqual([])
  })
})

describe("nearestNeighbourOrder and legMiles", () => {
  const start = { lat: 0, lng: 0 }
  const stops = [
    { lat: 0, lng: 3 },
    { lat: 0, lng: 1 },
    { lat: 0, lng: 2 },
  ]
  it("goes to the nearest unvisited stop each time", () => {
    expect(nearestNeighbourOrder(start, stops)).toEqual([1, 2, 0])
    expect(nearestNeighbourOrder(start, [])).toEqual([])
  })
  it("breaks ties by lower index", () => {
    expect(nearestNeighbourOrder(start, [{ lat: 1, lng: 0 }, { lat: -1, lng: 0 }])).toEqual([0, 1])
  })
  it("measures each straight-line leg", () => {
    const miles = legMiles(start, stops, [1, 2, 0])
    expect(miles).toHaveLength(3)
    expect(miles[0]).toBeCloseTo(69.1, 0)
    expect(miles[1]).toBeCloseTo(69.1, 0)
    expect(miles[2]).toBeCloseTo(69.1, 0)
    expect(legMiles(start, stops, [])).toEqual([])
  })
})
