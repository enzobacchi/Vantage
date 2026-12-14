/** Ordering and paging for the donors list. Pure. */

import { UNNAMED_DONOR } from "@/lib/home/derive"

import type { ChipKey, GivenTotals, IndexRow, MeterReading, SortKey, StandContext } from "./types"

export const PAGE_SIZE = 50

export function defaultSortFor(chip: ChipKey): SortKey {
  return chip === "ready_or_close" ? "meter_desc" : chip === "biggest_givers" ? "lifetime_desc" : "last_gift_desc"
}

const byText = (a: string, b: string): number => a.localeCompare(b, "en", { sensitivity: "base" })
const byId = (a: IndexRow, b: IndexRow): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byNameThenId = (a: IndexRow, b: IndexRow): number => byText(a.name, b.name) || byId(a, b)

function lastGift(dir: 1 | -1) {
  return (a: IndexRow, b: IndexRow): number => {
    const x = a.lastGiftDate
    const y = b.lastGiftDate
    if (x === null && y === null) return byNameThenId(a, b)
    if (x === null) return 1
    if (y === null) return -1
    if (x === y) return byNameThenId(a, b)
    return (x < y ? -1 : 1) * dir
  }
}

function name(dir: 1 | -1) {
  return (a: IndexRow, b: IndexRow): number => {
    const ua = a.name === UNNAMED_DONOR
    const ub = b.name === UNNAMED_DONOR
    if (ua !== ub) return ua ? 1 : -1
    return byText(a.name, b.name) * dir || byId(a, b)
  }
}

function meterOf(ctx: StandContext, id: string): MeterReading | null {
  return ctx.meters !== null && Object.hasOwn(ctx.meters, id) ? ctx.meters[id] : null
}

const share = (m: MeterReading): number => (m.capacity > 0 ? m.fill / m.capacity : 0)

/** Fullest first, the same order as the Ready-to-ask list; no meter last. */
function meter(ctx: StandContext) {
  return (a: IndexRow, b: IndexRow): number => {
    const x = meterOf(ctx, a.id)
    const y = meterOf(ctx, b.id)
    if (!x && !y) return byNameThenId(a, b)
    if (!x) return 1
    if (!y) return -1
    return share(y) - share(x) || y.fill - x.fill || byNameThenId(a, b)
  }
}

/** By the stored lifetime total; no amount on record last either way. */
function lifetime(dir: 1 | -1) {
  return (a: IndexRow, b: IndexRow): number => {
    const x = a.lifetime
    const y = b.lifetime
    if (x === null && y === null) return byNameThenId(a, b)
    if (x === null) return 1
    if (y === null) return -1
    return (x - y) * dir || byNameThenId(a, b)
  }
}

/** By this calendar year's total; nothing given is 0. Until the totals arrive the order is A to Z. */
function givenThisYear(dir: 1 | -1, totals: GivenTotals | null) {
  if (totals === null) return byNameThenId
  const of = (id: string): number => (Object.hasOwn(totals, id) ? totals[id] : 0)
  return (a: IndexRow, b: IndexRow): number => (of(a.id) - of(b.id)) * dir || byNameThenId(a, b)
}

export function sortRows(
  rows: readonly IndexRow[],
  sort: SortKey,
  ctx: StandContext,
  given: GivenTotals | null = null
): IndexRow[] {
  const compare =
    sort === "lifetime_desc"
      ? lifetime(-1)
      : sort === "lifetime_asc"
        ? lifetime(1)
        : sort === "given_desc"
          ? givenThisYear(-1, given)
          : sort === "given_asc"
            ? givenThisYear(1, given)
            : compareOther(sort, ctx)
  return [...rows].sort(compare)
}

function compareOther(sort: SortKey, ctx: StandContext) {
  return (
    sort === "last_gift_desc"
      ? lastGift(-1)
      : sort === "last_gift_asc"
        ? lastGift(1)
        : sort === "name_asc"
          ? name(1)
          : sort === "name_desc"
            ? name(-1)
            : meter(ctx)
  )
}

export function pageOf<T>(
  rows: readonly T[],
  page: number,
  size: number = PAGE_SIZE
): { rows: T[]; page: number; from: number; to: number } {
  if (rows.length === 0) return { rows: [], page: 0, from: 0, to: 0 }
  const last = Math.ceil(rows.length / size) - 1
  const clamped = Number.isInteger(page) && page > 0 ? Math.min(page, last) : 0
  const start = clamped * size
  return { rows: rows.slice(start, start + size), page: clamped, from: start + 1, to: Math.min(rows.length, start + size) }
}
