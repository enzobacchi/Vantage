"use client"

import { ArrowDown, ArrowUp } from "lucide-react"

import { Checkbox } from "@/components/ui/checkbox"
import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import {
  givenCell,
  initialsOf,
  lastGiftCell,
  meterPercent,
  meterText,
  ownerLabel,
  townOf,
} from "@/lib/donors-list/format"
import { STAND_LABEL, standOf } from "@/lib/donors-list/stand"
import { NO_METER } from "@/lib/meter-toggle/rules"
import type { IndexRow, MeterReading, OwnerOption, SortKey, StandContext } from "@/lib/donors-list/types"

export interface DonorsTableProps {
  rows: IndexRow[]
  ctx: StandContext
  /** False when the figures behind the labels did not load. */
  standingOk: boolean
  meterOn: boolean
  /** When the organisation chooses who has a meter: the people switched on. Null = everyone has one. */
  tracked?: ReadonlySet<string> | null
  /** Given this year by donor id; an id that is missing is still loading. */
  given: Record<string, number>
  owners: OwnerOption[]
  viewerId: string
  today: string
  sort: SortKey
  onSort: (sort: SortKey) => void
  selectedId: string | null
  onSelect: (id: string) => void
  ticked: ReadonlySet<string>
  onTick: (id: string, on: boolean) => void
  onTickAll: (on: boolean) => void
}

const TICK_W = 52
const CELL = "px-4 align-middle"
const HEAD_BASE = `${CELL} py-3.5 text-sm/5 font-semibold text-ink-2`
const HEAD = `${HEAD_BASE} text-left`
// Under 768px only the name stays pinned (narrower, without the round initials); the tick boxes slide away.
const STICKY_TICK = "md:sticky md:left-0 md:z-10"
const STICKY_PERSON = "sticky left-0 z-10 md:left-[52px]"
const SORT_BTN = `${LINK_FOCUS} -mx-2 inline-flex h-11 items-center gap-1.5 px-2 font-semibold text-ink-2 hover:text-ink`

function ariaSort(sort: SortKey, asc: SortKey, desc: SortKey): "ascending" | "descending" | "none" {
  return sort === asc ? "ascending" : sort === desc ? "descending" : "none"
}

function SortArrow({ dir }: { dir: "ascending" | "descending" | "none" }) {
  if (dir === "none") return null
  const Icon = dir === "ascending" ? ArrowUp : ArrowDown
  return <Icon aria-hidden="true" size={18} strokeWidth={1.75} />
}

function Dash({ why }: { why: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{why}</span>
    </>
  )
}

function MeterCell({ reading }: { reading: MeterReading }) {
  const full = reading.capacity > 0 && reading.fill >= reading.capacity
  return (
    <div className="flex max-w-[132px] flex-col gap-1">
      <div className="h-2 overflow-hidden rounded-full bg-surface-2">
        <div
          className={`h-full rounded-full ${full ? "bg-marigold" : "bg-indigo"}`}
          style={{ width: `${meterPercent(reading)}%` }}
        />
      </div>
      <span className={`text-sm/5 tabular-nums ${full ? "font-semibold text-marigold-ink" : "text-ink-2"}`}>
        {meterText(reading)}
      </span>
    </div>
  )
}

function LastGift({ row, today }: { row: IndexRow; today: string }) {
  const text = lastGiftCell(row.lastGiftAmount, row.lastGiftDate, today)
  const at = text.indexOf(" · ")
  if (at < 0) return <>{text}</>
  return (
    <>
      <span className="font-semibold">{text.slice(0, at)}</span>
      <span className="text-sm text-ink-2">{text.slice(at)}</span>
    </>
  )
}

export function DonorsTable(props: DonorsTableProps) {
  const { rows, ctx, standingOk, meterOn, given, owners, viewerId, today, sort, onSort } = props
  const { selectedId, onSelect, ticked, onTick, onTickAll } = props
  const tracked = props.tracked ?? null

  const tickedOnPage = rows.filter((r) => ticked.has(r.id)).length
  const allChecked: boolean | "indeterminate" =
    rows.length > 0 && tickedOnPage === rows.length ? true : tickedOnPage > 0 ? "indeterminate" : false

  const nameSort = ariaSort(sort, "name_asc", "name_desc")
  const giftSort = ariaSort(sort, "last_gift_asc", "last_gift_desc")

  return (
    // `relative`: the hidden labels in the cells ("Nothing logged yet") are absolutely positioned,
    // and without a positioned scroll box they sit outside it and make the whole page scroll sideways.
    <div className="relative overflow-x-auto">
      <table
        data-testid="donors-table"
        className={`w-full table-fixed border-separate border-spacing-0 text-left ${meterOn ? "min-w-[940px] max-md:min-w-[892px]" : "min-w-[792px] max-md:min-w-[744px]"}`}
      >
        <colgroup>
          <col style={{ width: TICK_W }} />
          {/* Person takes the room that is left; the table's min-width keeps it at 208px or more. */}
          <col />
          <col className="w-[108px]" />
          <col className="w-[152px]" />
          {meterOn && <col className="w-[148px]" />}
          <col className="w-[148px]" />
          <col className="w-[124px]" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={`${STICKY_TICK} bg-background px-0 py-0`}>
              <div className="flex h-11 items-center justify-center">
                <Checkbox
                  data-testid="tick-all"
                  aria-label="Select everyone on this page"
                  checked={allChecked}
                  disabled={rows.length === 0}
                  onCheckedChange={(v) => onTickAll(v === true)}
                  className="relative size-5 after:absolute after:-inset-3.5 after:content-['']"
                />
              </div>
            </th>
            <th scope="col" aria-sort={nameSort} className={`${STICKY_PERSON} bg-background ${HEAD}`}>
              <button
                type="button"
                data-testid="sort-name"
                onClick={() => onSort(sort === "name_asc" ? "name_desc" : "name_asc")}
                className={SORT_BTN}
              >
                Person
                <SortArrow dir={nameSort} />
              </button>
            </th>
            <th scope="col" className={`${HEAD_BASE} text-right`}>
              Given this year
            </th>
            <th scope="col" aria-sort={giftSort} className={HEAD}>
              <button
                type="button"
                data-testid="sort-last-gift"
                onClick={() => onSort(sort === "last_gift_desc" ? "last_gift_asc" : "last_gift_desc")}
                className={SORT_BTN}
              >
                Last gift
                <SortArrow dir={giftSort} />
              </button>
            </th>
            {meterOn && (
              <th scope="col" className={HEAD}>
                Meter
              </th>
            )}
            <th scope="col" className={HEAD}>
              Where they stand
            </th>
            <th scope="col" className={HEAD}>
              Owner
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selected = row.id === selectedId
            const bg = selected ? "bg-indigo-soft" : "bg-background group-hover:bg-surface"
            const town = townOf(row)
            const stand = standOf(row, ctx)
            const givenText = givenCell(Object.hasOwn(given, row.id) ? given[row.id] : undefined, stand)
            const reading = ctx.meters !== null && Object.hasOwn(ctx.meters, row.id) ? ctx.meters[row.id] : null
            const owner = ownerLabel(row.assignedTo, owners, viewerId)
            const cell = `${CELL} h-[68px] border-t border-border ${bg} transition-colors duration-150 ease-out motion-reduce:transition-none`
            return (
              <tr
                key={row.id}
                data-testid="donor-row"
                data-donor-id={row.id}
                data-selected={selected}
                onClick={() => onSelect(row.id)}
                className="group cursor-pointer"
              >
                <td
                  onClick={(e) => e.stopPropagation()}
                  className={`${STICKY_TICK} h-[68px] border-t border-border px-0 align-middle ${bg}`}
                >
                  <div className="flex h-11 items-center justify-center">
                    <Checkbox
                      data-testid="row-tick"
                      aria-label={`Select ${row.name}`}
                      checked={ticked.has(row.id)}
                      onCheckedChange={(v) => onTick(row.id, v === true)}
                      className="relative size-5 after:absolute after:-inset-3.5 after:content-['']"
                    />
                  </div>
                </td>
                <td className={`${STICKY_PERSON} ${cell} py-2`}>
                  <div className="flex items-center gap-3">
                    <div
                      aria-hidden="true"
                      className={`flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-ink max-md:hidden ${selected ? "bg-background" : "bg-surface-2"}`}
                    >
                      {initialsOf(row.name)}
                    </div>
                    <div className="flex min-w-0 flex-col">
                      <button
                        type="button"
                        data-testid="row-name"
                        aria-pressed={selected}
                        onClick={(e) => {
                          e.stopPropagation()
                          onSelect(row.id)
                        }}
                        // The whole row selects too; `after` gives the name itself a 44px-tall target.
                        className={`${LINK_FOCUS} relative text-left font-semibold text-ink after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-['']`}
                      >
                        <span className="line-clamp-2 break-words">{row.name}</span>
                      </button>
                      {town && <span className="mt-0.5 truncate text-sm text-ink-2">{town}</span>}
                    </div>
                  </div>
                </td>
                <td data-testid="row-given" className={`${cell} text-right font-semibold tabular-nums`}>
                  {givenText === null ? (
                    <span
                      aria-hidden="true"
                      className="ml-auto block h-4 w-14 animate-pulse rounded bg-surface-2 motion-reduce:animate-none"
                    />
                  ) : (
                    givenText
                  )}
                </td>
                <td data-testid="row-last-gift" className={`${cell} tabular-nums`}>
                  {row.lastGiftDate === null ? <Dash why="No gift on record" /> : <LastGift row={row} today={today} />}
                </td>
                {meterOn && (
                  <td data-testid="row-meter" className={cell}>
                    {!standingOk ? (
                      <Dash why="Couldn't load this" />
                    ) : tracked && !tracked.has(row.id) ? (
                      <span data-testid="row-no-meter" className="text-sm/5 text-ink-3 whitespace-nowrap">
                        {NO_METER}
                      </span>
                    ) : reading === null ? (
                      <Dash why="Nothing logged yet" />
                    ) : (
                      <MeterCell reading={reading} />
                    )}
                  </td>
                )}
                <td data-testid="row-stand" className={cell}>
                  {standingOk ? (
                    <span className="inline-flex h-7 items-center rounded-full border border-border-strong px-3 text-sm font-semibold whitespace-nowrap text-ink">
                      {STAND_LABEL[stand]}
                    </span>
                  ) : (
                    <Dash why="Couldn't load this" />
                  )}
                </td>
                <td
                  data-testid="row-owner"
                  className={`${cell} truncate text-[15px] ${owner.muted ? "text-ink-3" : "text-ink-2"}`}
                >
                  {owner.text}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
