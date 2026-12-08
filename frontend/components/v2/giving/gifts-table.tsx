"use client"

import { ArrowDown, ArrowUp, Check, CircleAlert, Clock } from "lucide-react"

import { Checkbox } from "@/components/ui/checkbox"
import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { giftDate, giftMoney, panelHeading, thankedCell } from "@/lib/giving/format"
import { quickBooksState, quickBooksWords } from "@/lib/giving/quickbooks-state"
import type { GiftRow, GiftSort, QuickBooksState as QuickBooksStateKey } from "@/lib/giving/types"

export interface GiftsTableProps {
  rows: GiftRow[]
  /** "YYYY-MM-DD" in the viewer's time zone. */
  today: string
  timeZone: string
  showQuickBooks: boolean
  sort: GiftSort
  onSort: (sort: GiftSort) => void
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
// Under 768px only the name stays pinned; the tick boxes slide away with the other columns.
const STICKY_TICK = "md:sticky md:left-0 md:z-10"
const STICKY_FROM = "sticky left-0 z-10 md:left-[52px]"
const SORT_BTN = `${LINK_FOCUS} -mx-2 inline-flex h-11 items-center gap-1.5 px-2 font-semibold text-ink-2 hover:text-ink`

type Dir = "ascending" | "descending" | "none"

function ariaSort(sort: GiftSort, asc: GiftSort, desc: GiftSort): Dir {
  return sort === asc ? "ascending" : sort === desc ? "descending" : "none"
}

function SortArrow({ dir }: { dir: Dir }) {
  if (dir === "none") return null
  const Icon = dir === "ascending" ? ArrowUp : ArrowDown
  return <Icon aria-hidden="true" size={18} strokeWidth={1.5} />
}

/** A dash that screen readers read as words. */
function Dash({ why }: { why: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{why}</span>
    </>
  )
}

const STATE_LOOK: Record<QuickBooksStateKey, string> = {
  failed: "text-red",
  pending: "text-ink-2",
  synced: "text-green",
  from_quickbooks: "text-ink-2",
  none: "text-ink-3",
}

/** One of the five QuickBooks states, always in words. Also used by the details panel. */
export function QuickBooksStateLabel({ row }: { row: Pick<GiftRow, "qbStatus" | "source"> }) {
  const state = quickBooksState(row)
  const icon = { size: 18, strokeWidth: 1.5, "aria-hidden": true } as const
  return (
    <span className={`inline-flex items-center gap-1.5 ${STATE_LOOK[state]}`}>
      {state === "failed" && <CircleAlert {...icon} />}
      {state === "pending" && <Clock {...icon} />}
      {state === "synced" && <Check {...icon} />}
      {quickBooksWords(state)}
    </span>
  )
}

export function GiftsTable(props: GiftsTableProps) {
  const { rows, today, timeZone, showQuickBooks, sort, onSort } = props
  const { selectedId, onSelect, ticked, onTick, onTickAll } = props

  const tickedOnPage = rows.filter((r) => ticked.has(r.id)).length
  const allChecked: boolean | "indeterminate" =
    rows.length > 0 && tickedOnPage === rows.length ? true : tickedOnPage > 0 ? "indeterminate" : false

  const dateSort = ariaSort(sort, "date_asc", "date_desc")
  const amountSort = ariaSort(sort, "amount_asc", "amount_desc")

  return (
    // `relative`: the hidden labels in the cells ("No campaign") are absolutely positioned, and
    // without a positioned scroll box they sit outside it and make the whole page scroll sideways.
    <div className="relative overflow-x-auto">
      <table
        data-testid="gifts-table"
        className={`w-full table-fixed border-separate border-spacing-0 text-left ${showQuickBooks ? "min-w-[1020px]" : "min-w-[900px]"}`}
      >
        <colgroup>
          <col style={{ width: TICK_W }} />
          <col />
          <col className="w-[112px]" />
          <col className="w-[104px]" />
          <col />
          <col />
          <col className="w-[148px]" />
          {showQuickBooks && <col className="w-[176px]" />}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className={`${STICKY_TICK} bg-background px-0 py-0`}>
              <div className="flex h-11 items-center justify-center">
                <Checkbox
                  data-testid="tick-all"
                  aria-label="Select every gift on this page"
                  checked={allChecked}
                  disabled={rows.length === 0}
                  onCheckedChange={(v) => onTickAll(v === true)}
                  className="relative size-5 after:absolute after:-inset-3.5 after:content-['']"
                />
              </div>
            </th>
            <th scope="col" className={`${STICKY_FROM} bg-background ${HEAD}`}>
              From
            </th>
            <th scope="col" aria-sort={dateSort} className={HEAD}>
              <button
                type="button"
                data-testid="sort-date"
                onClick={() => onSort(sort === "date_desc" ? "date_asc" : "date_desc")}
                className={SORT_BTN}
              >
                Date
                <SortArrow dir={dateSort} />
              </button>
            </th>
            <th scope="col" aria-sort={amountSort} className={`${HEAD_BASE} text-right`}>
              <button
                type="button"
                data-testid="sort-amount"
                onClick={() => onSort(sort === "amount_desc" ? "amount_asc" : "amount_desc")}
                className={`${SORT_BTN} -mr-2 ml-auto`}
              >
                Amount
                <SortArrow dir={amountSort} />
              </button>
            </th>
            <th scope="col" className={HEAD}>
              Fund
            </th>
            <th scope="col" className={HEAD}>
              Campaign
            </th>
            <th scope="col" className={HEAD}>
              Thanked
            </th>
            {showQuickBooks && (
              <th scope="col" className={HEAD}>
                QuickBooks
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selected = row.id === selectedId
            const bg = selected ? "bg-indigo-soft" : "bg-background group-hover:bg-surface"
            const cell = `${CELL} h-[60px] border-t border-border ${bg} transition-colors duration-150 ease-out motion-reduce:transition-none`
            const name = (row.donorName ?? "").trim()
            return (
              <tr
                key={row.id}
                data-testid="gift-row"
                data-gift-id={row.id}
                data-selected={selected}
                onClick={() => onSelect(row.id)}
                className="group cursor-pointer"
              >
                <td
                  onClick={(e) => e.stopPropagation()}
                  className={`${STICKY_TICK} h-[60px] border-t border-border px-0 align-middle ${bg}`}
                >
                  <div className="flex h-11 items-center justify-center">
                    <Checkbox
                      data-testid="row-tick"
                      aria-label={`Select ${panelHeading(row)}`}
                      checked={ticked.has(row.id)}
                      onCheckedChange={(v) => onTick(row.id, v === true)}
                      className="relative size-5 after:absolute after:-inset-3.5 after:content-['']"
                    />
                  </div>
                </td>
                <td className={`${STICKY_FROM} ${cell} py-2`}>
                  <button
                    type="button"
                    data-testid="row-name"
                    aria-pressed={selected}
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelect(row.id)
                    }}
                    // The whole row selects too; `after` gives the name itself a 44px-tall target.
                    className={`${LINK_FOCUS} relative text-left font-semibold after:absolute after:inset-x-0 after:-inset-y-2.5 after:content-[''] ${name === "" ? "text-ink-3" : "text-ink"}`}
                  >
                    <span className="line-clamp-2 break-words">{name === "" ? "No name on record" : name}</span>
                  </button>
                </td>
                <td data-testid="row-date" className={`${cell} tabular-nums`}>
                  {row.date === null ? <Dash why="No date on record" /> : giftDate(row.date, today)}
                </td>
                <td data-testid="row-amount" className={`${cell} text-right font-semibold tabular-nums`}>
                  {giftMoney(row.amount)}
                </td>
                <td data-testid="row-fund" className={`${cell} ${row.fundName ? "text-ink" : "text-ink-3"}`}>
                  <span className="line-clamp-2 break-words">{row.fundName ?? "No fund yet"}</span>
                </td>
                <td data-testid="row-campaign" className={`${cell} text-ink`}>
                  {row.campaignName ? (
                    <span className="line-clamp-2 break-words">{row.campaignName}</span>
                  ) : (
                    <Dash why="No campaign" />
                  )}
                </td>
                <td data-testid="row-thanked" className={`${cell} ${row.thankedAt ? "text-ink" : "text-ink-2"}`}>
                  {row.thankedAt ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Check aria-hidden="true" size={18} strokeWidth={1.5} />
                      {thankedCell(row.thankedAt, today, timeZone)}
                    </span>
                  ) : (
                    "Not yet"
                  )}
                </td>
                {showQuickBooks && (
                  <td data-testid="row-quickbooks" className={cell}>
                    <QuickBooksStateLabel row={row} />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
