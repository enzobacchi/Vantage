"use client"

import * as React from "react"
import Link from "next/link"
import { Check } from "lucide-react"
import { toast } from "sonner"

import { markThanked, setTaskDone, undoMarkThanked } from "@/app/actions/home"
import { Chip } from "@/components/v2/chip"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { MeterPill } from "@/components/v2/meter-pill"
import { ScoutLine } from "@/components/v2/scout-line"
import type { NeedReason, NeedRow } from "@/lib/home/types"
import { cn } from "@/lib/utils"

const FAILED = "Couldn't save that. Try again."

const CHIP_LABEL: Record<Exclude<NeedReason, "ready_to_ask">, string> = {
  follow_up_due: "Follow-up due",
  thank_them: "Thank them",
  slipping_away: "Slipping away",
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("")
}

export interface QuickLogControl {
  enabled: boolean
  open: (donor?: { id: string; name: string }) => void
}

interface NeedsYouRowProps {
  row: NeedRow
  /** Filled indigo button; only one row on the screen gets it. */
  primary: boolean
  /** Marked done or thanked, and still inside its undo window. */
  resolved: boolean
  quickLog: QuickLogControl
  onResolve: (row: NeedRow) => void
  /** Undo succeeded. */
  onUndo: (row: NeedRow) => void
  /** Undo was clicked; called before the server call so the confirmation's timer stops. */
  onHold: (row: NeedRow) => void
  /** Undo failed; the confirmation (and its timer) should come back. */
  onUndoFailed: (row: NeedRow) => void
  /** The row was already handled elsewhere; reload. */
  onStale: () => void
}

export function NeedsYouRow({ row, primary, resolved, quickLog, onResolve, onUndo, onHold, onUndoFailed, onStale }: NeedsYouRowProps) {
  const [pending, setPending] = React.useState(false)
  const thanked = React.useRef<{ ids: string[]; at: string } | null>(null)
  const profile = `/dashboard/donors/${row.donorId}`

  async function run(action: () => Promise<boolean>, then: () => void, onFail?: () => void) {
    setPending(true)
    try {
      if (await action()) then()
      else {
        toast.error(FAILED)
        onFail?.()
      }
    } catch {
      toast.error(FAILED)
      onFail?.()
    } finally {
      setPending(false)
    }
  }

  const markDone = async () => {
    if (!row.taskId) {
      toast.error(FAILED)
      return
    }
    const taskId = row.taskId
    setPending(true)
    try {
      const result = await setTaskDone({ taskId, done: true })
      if (!result.ok) toast.error(FAILED)
      else if (result.changed) onResolve(row)
      else {
        toast("That follow-up was already done.")
        onStale()
      }
    } catch {
      toast.error(FAILED)
    } finally {
      setPending(false)
    }
  }

  const thank = async () => {
    if (!row.donationIds?.length) {
      toast.error(FAILED)
      return
    }
    setPending(true)
    try {
      const result = await markThanked(row.donationIds)
      if (result.ok && result.ids.length > 0 && result.at) {
        thanked.current = { ids: result.ids, at: result.at }
        onResolve(row)
      } else if (result.ok && result.ids.length === 0) {
        toast("Already marked as thanked.")
        onStale()
      } else {
        toast.error(FAILED)
      }
    } catch {
      toast.error(FAILED)
    } finally {
      setPending(false)
    }
  }

  const undo = () => {
    onHold(row)
    return run(
      async () => {
        if (row.reason === "follow_up_due" && row.taskId) {
          return (await setTaskDone({ taskId: row.taskId, done: false })).ok
        }
        if (row.reason === "thank_them" && thanked.current) {
          return (await undoMarkThanked({ donationIds: thanked.current.ids, at: thanked.current.at })).ok
        }
        return false
      },
      () => onUndo(row),
      () => onUndoFailed(row)
    )
  }

  if (resolved) {
    return (
      <article
        data-testid="need-resolved"
        className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border py-4"
      >
        <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2">
          <Check aria-hidden="true" className="size-[18px] shrink-0 text-green" strokeWidth={1.75} />
          <span className="font-semibold text-green">
            {row.reason === "thank_them" ? "Marked as thanked." : "Marked done."}
          </span>
          <span className="text-ink-2">{row.name}</span>
        </p>
        <button type="button" onClick={undo} disabled={pending} className={BTN_TEXT}>
          Undo
        </button>
      </article>
    )
  }

  const ready = row.reason === "ready_to_ask"
  return (
    <article
      data-testid="need-row"
      data-reason={row.reason}
      className="flex flex-wrap gap-x-5 gap-y-4 border-t border-border py-6"
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-12 flex-none items-center justify-center rounded-full font-bold",
          ready ? "bg-marigold-soft text-marigold-ink" : "bg-indigo-soft text-indigo-text"
        )}
      >
        {initials(row.name)}
      </span>
      <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-2.5 max-md:flex-[1_1_200px]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h3 className="m-0 text-lg leading-[26px] font-bold">
            <Link
              prefetch={false}
              href={profile}
              className={cn(LINK_FOCUS, "inline-flex min-h-11 items-center hover:underline")}
            >
              {row.name}
            </Link>
          </h3>
          {ready ? <Chip variant="ready">Ready to ask</Chip> : <Chip variant="neutral">{CHIP_LABEL[row.reason as Exclude<NeedReason, "ready_to_ask">]}</Chip>}
        </div>
        <ScoutLine>{row.scoutLine}</ScoutLine>
        {row.detail && <p className="m-0 max-w-[58ch] text-base leading-6 text-ink-2">{row.detail}</p>}
        {row.meter && <MeterPill fill={row.meter.fill} capacity={row.meter.capacity} />}
      </div>
      <div className="flex flex-wrap items-center gap-2 self-center max-md:basis-full max-md:pl-[68px]">
        {ready && (
          <Link prefetch={false} href={profile} className={primary ? BTN_PRIMARY : BTN_SECONDARY}>
            Plan the ask
          </Link>
        )}
        {row.reason === "follow_up_due" && (
          <>
            {quickLog.enabled && (
              <button
                type="button"
                disabled={pending}
                onClick={() => quickLog.open({ id: row.donorId, name: row.name })}
                className={BTN_SECONDARY}
              >
                Log it
              </button>
            )}
            <button
              type="button"
              disabled={pending}
              onClick={markDone}
              aria-label={`Mark follow-up with ${row.name} done`}
              className={cn(BTN_SECONDARY, "w-11 px-0")}
            >
              <Check aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            </button>
          </>
        )}
        {row.reason === "thank_them" && (
          <button type="button" disabled={pending} onClick={thank} className={BTN_SECONDARY}>
            Mark thanked
          </button>
        )}
        {row.reason === "slipping_away" && (
          <Link prefetch={false} href={profile} className={BTN_SECONDARY}>
            See what happened
          </Link>
        )}
      </div>
    </article>
  )
}
