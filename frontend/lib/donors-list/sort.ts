/** Ordering and paging for the donors list. Pure. */

import { UNNAMED_DONOR } from "@/lib/home/derive"

import type { ChipKey, IndexRow, MeterReading, SortKey, StandContext } from "./types"

export const PAGE_SIZE = 50

export function defaultSortFor(chip: ChipKey): SortKey {
  return chip === "ready_or_close" ? "meter_desc" : "last_gift_desc"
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

export function sortRows(rows: readonly IndexRow[], sort: SortKey, ctx: StandContext): IndexRow[] {
  const compare =
    sort === "last_gift_desc"
      ? lastGift(-1)
      : sort === "last_gift_asc"
        ? lastGift(1)
        : sort === "name_asc"
          ? name(1)
          : sort === "name_desc"
            ? name(-1)
            : meter(ctx)
  return [...rows].sort(compare)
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
