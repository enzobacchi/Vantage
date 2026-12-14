"use client"

import * as React from "react"

import { Checkbox } from "@/components/ui/checkbox"
import {
  ariaSort,
  BodyCell,
  CELL,
  HEAD,
  HeadCell,
  SORT_BTN,
  SortArrow,
  type CellEnv,
} from "@/components/v2/donors/cells"
import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import type { PageValues } from "@/lib/catalogue/cells"
import { tableMinWidth } from "@/lib/catalogue/columns"
import { columnOf, TICK_WIDTH, type Column, type ColumnId } from "@/lib/catalogue/parts"
import { initialsOf, townOf } from "@/lib/donors-list/format"
import type { IndexRow, OwnerOption, SortKey, StandContext } from "@/lib/donors-list/types"
import type { FieldDef } from "@/lib/reports-v2/fields"

export interface DonorsTableProps {
  rows: IndexRow[]
  ctx: StandContext
  /** False when the figures behind the labels did not load. */
  standingOk: boolean
  /** The columns after Person, in order (lib/catalogue). */
  columns: readonly ColumnId[]
  /** The organisation's own fields, for field columns; a column whose field is gone is not drawn. */
  fields: readonly FieldDef[]
  /** Figures fetched for the rows on screen, by column then donor id; an id that is missing is still loading. */
  values: PageValues
  /** When the organisation chooses who has a meter: the people switched on. Null = everyone has one. */
  tracked?: ReadonlySet<string> | null
  owners: OwnerOption[]
  viewerId: string
  today: string
  sort: SortKey
  onSort: (sort: SortKey) => void
  /** True while everyone's Given this year is being read for a sort by it. */
  sortBusy?: boolean
  selectedId: string | null
  onSelect: (id: string) => void
  ticked: ReadonlySet<string>
  onTick: (id: string, on: boolean) => void
  onTickAll: (on: boolean) => void
}

// Under 768px only the name stays pinned (narrower, without the round initials); the tick boxes slide away.
const STICKY_TICK = "md:sticky md:left-0 md:z-10"
const STICKY_PERSON = "sticky left-0 z-10 md:left-[52px]"

export function DonorsTable(props: DonorsTableProps) {
  const { rows, ctx, standingOk, columns, fields, values, owners, viewerId, today, sort, onSort } = props
  const { selectedId, onSelect, ticked, onTick, onTickAll } = props
  const tracked = props.tracked ?? null

  const parts = React.useMemo(
    () => columns.map((id) => columnOf(id, fields)).filter((part): part is Column => part !== null),
    [columns, fields]
  )
  const env = React.useMemo<CellEnv>(
    () => ({ ctx, standingOk, tracked, values, owners, viewerId, today }),
    [ctx, standingOk, tracked, values, owners, viewerId, today]
  )
  // The table is never narrower than its columns; on a phone the person column gives up its initials.
  const minWidth = {
    "--table-min": `${tableMinWidth(columns, false, fields)}px`,
    "--table-min-phone": `${tableMinWidth(columns, true, fields)}px`,
  } as React.CSSProperties

  const tickedOnPage = rows.filter((r) => ticked.has(r.id)).length
  const allChecked: boolean | "indeterminate" =
    rows.length > 0 && tickedOnPage === rows.length ? true : tickedOnPage > 0 ? "indeterminate" : false

  const nameSort = ariaSort(sort, "name_asc", "name_desc")

  return (
    // `relative`: the hidden labels in the cells ("Nothing logged yet") are absolutely positioned,
    // and without a positioned scroll box they sit outside it and make the whole page scroll sideways.
    <div className="relative overflow-x-auto">
      <table
        data-testid="donors-table"
        style={minWidth}
        className="w-full min-w-[var(--table-min)] table-fixed border-separate border-spacing-0 text-left max-md:min-w-[var(--table-min-phone)]"
      >
        <colgroup>
          <col style={{ width: TICK_WIDTH }} />
          {/* Person takes the room that is left; the table's min-width keeps it at 208px or more. */}
          <col />
          {parts.map((part) => (
            <col key={part.id} style={{ width: part.width }} />
          ))}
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
            {parts.map((part) => (
              <HeadCell
                key={part.id}
                part={part}
                sort={sort}
                onSort={onSort}
                busy={part.id === "given_this_year" && props.sortBusy === true}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selected = row.id === selectedId
            const bg = selected ? "bg-indigo-soft" : "bg-background group-hover:bg-surface"
            const town = townOf(row)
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
                {parts.map((part) => (
                  <BodyCell key={part.id} part={part} row={row} env={env} className={cell} />
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
