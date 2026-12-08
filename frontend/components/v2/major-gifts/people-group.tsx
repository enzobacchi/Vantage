"use client"

import Link from "next/link"

import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { MeterLine } from "@/components/v2/major-gifts/meter-line"
import { initialsOf } from "@/lib/donors-list/format"
import { GROUP_CAP } from "@/lib/major-gifts/rules"
import { lastGiftLine, rowMeta } from "@/lib/major-gifts/scout"
import type { GroupKey, OwnerOption, PersonRow } from "@/lib/major-gifts/types"

interface PeopleGroupProps {
  groupKey: Exclude<GroupKey, "ready">
  title: string
  hint: string
  rows: readonly PersonRow[]
  expanded: boolean
  onExpand: () => void
  team: readonly OwnerOption[]
  viewerId: string
  today: string
  meterOn: boolean
  /** Reach out opens the quick log; false sends it to the profile instead. */
  canLog: boolean
  onReachOut: (row: PersonRow) => void
}

/** One ruled group of people. A group with no one renders nothing. */
export function PeopleGroup({
  groupKey,
  title,
  hint,
  rows,
  expanded,
  onExpand,
  team,
  viewerId,
  today,
  meterOn,
  canLog,
  onReachOut,
}: PeopleGroupProps) {
  if (rows.length === 0) return null
  const shown = expanded ? rows : rows.slice(0, GROUP_CAP)
  const outOfTouch = groupKey === "out_of_touch"
  const headingId = `mg-group-${groupKey}-heading`

  return (
    <section aria-labelledby={headingId} data-testid={`mg-group-${groupKey}`} className="flex min-w-0 flex-col">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 pb-2">
        <h3 id={headingId} className="m-0 text-lg/7 font-bold text-ink">
          {title}
        </h3>
        <p className="m-0 text-sm/5 text-ink-2">{hint}</p>
      </div>
      {/* A container, so a row lays itself out by the width of this list, not of the window. */}
      <ul className="@container m-0 flex list-none flex-col p-0">
        {shown.map((p) => {
          const gift = p.meter && meterOn ? null : lastGiftLine(p, today)
          const profile = `/dashboard/donors/${p.id}`
          return (
            <li
              key={p.id}
              data-testid="mg-row"
              data-donor-id={p.id}
              className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3 border-t border-border py-3"
            >
              {/* Two lines in a narrow list (who, then meter and button); one line from 672px. */}
              <div className="flex min-w-0 basis-full items-center gap-4 @2xl:flex-1 @2xl:basis-48">
                <div
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-full bg-indigo-soft text-sm font-bold text-indigo-text"
                >
                  {initialsOf(p.name)}
                </div>
                <div className="flex min-w-0 flex-col">
                  <span className="font-semibold break-words text-ink">{p.name}</span>
                  <span className="text-sm/5 break-words text-ink-2">
                    {rowMeta(p, team, viewerId, today, { outOfTouch })}
                  </span>
                </div>
              </div>
              {meterOn && p.meter ? (
                <MeterLine meter={p.meter} className="min-w-40 flex-1 @2xl:w-64 @2xl:flex-none" />
              ) : gift ? (
                <span className="min-w-40 flex-1 text-sm/5 text-ink-2 tabular-nums @2xl:w-64 @2xl:flex-none">{gift}</span>
              ) : null}
              {outOfTouch && canLog ? (
                <button
                  type="button"
                  onClick={() => onReachOut(p)}
                  aria-label={`Reach out to ${p.name}`}
                  className={`${BTN_SECONDARY} shrink-0`}
                >
                  Reach out
                </button>
              ) : (
                <Link prefetch={false} href={profile} aria-label={`${outOfTouch ? "Reach out to" : "Open"} ${p.name}`} className={`${BTN_SECONDARY} shrink-0`}>
                  {outOfTouch ? "Reach out" : "Open"}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
      {!expanded && rows.length > GROUP_CAP && (
        <div className="border-t border-border pt-1">
          <button type="button" onClick={onExpand} className={BTN_TEXT}>
            Show all {rows.length}
          </button>
        </div>
      )}
    </section>
  )
}
