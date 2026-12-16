"use client"

import { ArrowDown, ArrowUp } from "lucide-react"

import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { cellText, fieldCellText, tagChips, type PageValues } from "@/lib/catalogue/cells"
import type { Column, PartId } from "@/lib/catalogue/parts"
import { givenCell, lastGiftCell, meterPercent, meterText, ownerLabel } from "@/lib/donors-list/format"
import { headerLabel } from "@/lib/donor-lists/view"
import { LIST_WORDS } from "@/lib/donor-lists/words"
import { STAND_LABEL, standOf } from "@/lib/donors-list/stand"
import { NO_METER } from "@/lib/meter-toggle/rules"
import { FIELD_WORDS, type FieldDef } from "@/lib/reports-v2/fields"
import type { IndexRow, MeterReading, OwnerOption, SortKey, StandContext } from "@/lib/donors-list/types"

/** The cells of the donors table, one head and one body cell per catalogue column (lib/catalogue). */

export const CELL = "px-4 align-middle"
export const HEAD_BASE = `${CELL} py-3.5 text-sm/5 font-semibold text-ink-2`
export const HEAD = `${HEAD_BASE} text-left`
export const SORT_BTN = `${LINK_FOCUS} -mx-2 inline-flex h-11 items-center gap-1.5 px-2 font-semibold text-ink-2 hover:text-ink`

/** What every body cell needs besides its row. The same for the whole table. */
export interface CellEnv {
  ctx: StandContext
  /** False when the figures behind the labels did not load. */
  standingOk: boolean
  /** When the organisation chooses who has a meter: the people switched on. Null = everyone has one. */
  tracked: ReadonlySet<string> | null
  /** Figures fetched for the rows on screen; an id that is missing is still loading. */
  values: PageValues
  owners: OwnerOption[]
  viewerId: string
  today: string
}

export function ariaSort(sort: SortKey, asc: SortKey, desc: SortKey): "ascending" | "descending" | "none" {
  return sort === asc ? "ascending" : sort === desc ? "descending" : "none"
}

export function SortArrow({ dir }: { dir: "ascending" | "descending" | "none" }) {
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

/** A fetched figure that has not arrived yet. */
function Bar({ right = false }: { right?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`block h-4 w-14 animate-pulse rounded bg-surface-2 motion-reduce:animate-none ${right ? "ml-auto" : ""}`}
    />
  )
}

/** True once the column's figure for this person is in (a missing id is still loading). */
function arrived(record: Record<string, unknown> | undefined, id: string): boolean {
  return record !== undefined && Object.hasOwn(record, id)
}

/** The columns whose heading sorts the list. The first press is newest or biggest first. */
const SORTABLE: Partial<Record<PartId, { asc: SortKey; desc: SortKey; testId: string }>> = {
  last_gift: { asc: "last_gift_asc", desc: "last_gift_desc", testId: "sort-last-gift" },
  lifetime: { asc: "lifetime_asc", desc: "lifetime_desc", testId: "sort-lifetime" },
  given_this_year: { asc: "given_asc", desc: "given_desc", testId: "sort-given" },
}

export function HeadCell({
  part,
  sort,
  onSort,
  busy = false,
}: {
  part: Column
  sort: SortKey
  onSort: (sort: SortKey) => void
  /** True while the figures this column sorts by are still being read. */
  busy?: boolean
}) {
  if (part.field) {
    // One of the organisation's own fields: never sorted; a long label is cut, the whole of it in the title.
    return (
      <th
        scope="col"
        data-column={part.id}
        title={part.label}
        className={part.align === "right" ? `${HEAD_BASE} text-right` : HEAD}
      >
        <span className="block truncate">{headerLabel(part.label)}</span>
      </th>
    )
  }
  const by = SORTABLE[part.id as PartId]
  if (by) {
    const chosen = ariaSort(sort, by.asc, by.desc)
    // While the figures are being read the rows are not in this order yet, so nothing is announced or drawn.
    const waiting = busy && chosen !== "none"
    const dir = waiting ? "none" : chosen
    const right = part.align === "right"
    return (
      <th scope="col" aria-sort={dir} aria-busy={waiting || undefined} className={right ? `${HEAD_BASE} text-right` : HEAD}>
        <button
          type="button"
          data-testid={by.testId}
          onClick={() => onSort(sort === by.desc ? by.asc : by.desc)}
          className={`${SORT_BTN} ${waiting ? "animate-pulse motion-reduce:animate-none" : ""}`}
        >
          {part.label}
          <SortArrow dir={dir} />
        </button>
      </th>
    )
  }
  return (
    <th scope="col" className={part.align === "right" ? `${HEAD_BASE} text-right` : HEAD}>
      {part.label}
    </th>
  )
}

/** A cell of one of the organisation's own fields (pages/donor-lists-fields.md → Columns). */
function FieldCell({ def, id, row, env, className }: { def: FieldDef; id: string; row: IndexRow; env: CellEnv; className: string }) {
  const number = def.kind === "number"
  if (!arrived(env.values.fields, row.id)) {
    return (
      <td data-testid="row-field" data-column={id} className={className}>
        <Bar right={number} />
      </td>
    )
  }
  const text = fieldCellText(def, env.values.fields?.[row.id])
  const look =
    def.kind === "text"
      ? "truncate"
      : number
        ? "text-right tabular-nums"
        : def.kind === "date"
          ? "tabular-nums"
          : ""
  return (
    <td
      data-testid="row-field"
      data-column={id}
      title={def.kind === "text" && text !== "" ? text : undefined}
      className={`${className} text-[15px] text-ink-2 ${look}`}
    >
      {text === "" ? <Dash why={FIELD_WORDS.notFilled} /> : text}
    </td>
  )
}

export interface BodyCellProps {
  part: Column
  row: IndexRow
  env: CellEnv
  /** The row's shared cell classes: padding, height, top border and the row's background. */
  className: string
}

export function BodyCell({ part, row, env, className }: BodyCellProps) {
  if (part.field) return <FieldCell def={part.field} id={part.id} row={row} env={env} className={className} />
  switch (part.id) {
    case "given_this_year": {
      const given = env.values.given_this_year
      const amount = given && Object.hasOwn(given, row.id) ? given[row.id] : undefined
      const text = givenCell(amount, standOf(row, env.ctx))
      return (
        <td data-testid="row-given" className={`${className} text-right font-semibold tabular-nums`}>
          {text === null ? (
            <span
              aria-hidden="true"
              className="ml-auto block h-4 w-14 animate-pulse rounded bg-surface-2 motion-reduce:animate-none"
            />
          ) : (
            text
          )}
        </td>
      )
    }
    case "last_gift":
      return (
        <td data-testid="row-last-gift" className={`${className} tabular-nums`}>
          {row.lastGiftDate === null ? <Dash why="No gift on record" /> : <LastGift row={row} today={env.today} />}
        </td>
      )
    case "meter": {
      const meters = env.ctx.meters
      const reading = meters !== null && Object.hasOwn(meters, row.id) ? meters[row.id] : null
      return (
        <td data-testid="row-meter" className={className}>
          {!env.standingOk ? (
            <Dash why="Couldn't load this" />
          ) : env.tracked && !env.tracked.has(row.id) ? (
            <span data-testid="row-no-meter" className="text-sm/5 text-ink-3 whitespace-nowrap">
              {NO_METER}
            </span>
          ) : reading === null ? (
            <Dash why="Nothing logged yet" />
          ) : (
            <MeterCell reading={reading} />
          )}
        </td>
      )
    }
    case "stand":
      return (
        <td data-testid="row-stand" className={className}>
          {env.standingOk ? (
            <span className="inline-flex h-7 items-center rounded-full border border-border-strong px-3 text-sm font-semibold whitespace-nowrap text-ink">
              {STAND_LABEL[standOf(row, env.ctx)]}
            </span>
          ) : (
            <Dash why="Couldn't load this" />
          )}
        </td>
      )
    case "owner": {
      const owner = ownerLabel(row.assignedTo, env.owners, env.viewerId)
      return (
        <td
          data-testid="row-owner"
          className={`${className} truncate text-[15px] ${owner.muted ? "text-ink-3" : "text-ink-2"}`}
        >
          {owner.text}
        </td>
      )
    }
    case "lifetime": {
      const text = cellText("lifetime", row.id, env.values, env.today)
      return (
        <td data-testid="row-lifetime" className={`${className} text-right font-semibold tabular-nums`}>
          {!arrived(env.values.lifetime, row.id) ? <Bar right /> : text === "" ? <Dash why={LIST_WORDS.noGift} /> : text}
        </td>
      )
    }
    case "first_gift": {
      const text = cellText("first_gift", row.id, env.values, env.today)
      const at = text.indexOf(" · ")
      return (
        <td data-testid="row-first-gift" className={`${className} tabular-nums`}>
          {!arrived(env.values.first_gift, row.id) ? (
            <Bar />
          ) : text === "" ? (
            <Dash why={LIST_WORDS.noGift} />
          ) : at < 0 ? (
            text
          ) : (
            <>
              <span className="font-semibold">{text.slice(0, at)}</span>
              <span className="text-sm text-ink-2">{text.slice(at)}</span>
            </>
          )}
        </td>
      )
    }
    case "tags": {
      const names = env.values.tags?.[row.id] ?? []
      const chips = tagChips(names)
      return (
        <td data-testid="row-tags" className={className}>
          {!arrived(env.values.tags, row.id) ? (
            <Bar />
          ) : names.length === 0 ? (
            <Dash why={LIST_WORDS.noTags} />
          ) : (
            <span title={names.join(", ")} className="flex min-w-0 items-center gap-1.5">
              {chips.shown.map((name, i) => (
                <span
                  key={`${i}:${name}`}
                  className="inline-block h-7 max-w-[76px] min-w-0 truncate rounded-full border border-border-strong px-2.5 text-sm/[26px] font-semibold text-ink"
                >
                  {name}
                </span>
              ))}
              {chips.more > 0 && (
                <span className="shrink-0 text-sm font-semibold text-ink-2 tabular-nums">
                  +{chips.more}
                  <span className="sr-only">: {names.slice(chips.shown.length).join(", ")}</span>
                </span>
              )}
            </span>
          )}
        </td>
      )
    }
    case "email":
    case "phone": {
      const text = cellText(part.id, row.id, env.values, env.today)
      const record = part.id === "email" ? env.values.email : env.values.phone
      return (
        <td
          data-testid={part.id === "email" ? "row-email" : "row-phone"}
          title={text === "" ? undefined : text}
          className={`${className} truncate text-[15px] text-ink-2 ${part.id === "phone" ? "tabular-nums" : ""}`}
        >
          {!arrived(record, row.id) ? (
            <Bar />
          ) : text === "" ? (
            <Dash why={part.id === "email" ? "No email on record" : "No phone on record"} />
          ) : (
            text
          )}
        </td>
      )
    }
    default:
      return <td className={className} />
  }
}
