"use client"

import * as React from "react"
import { Check } from "lucide-react"
import { toast } from "sonner"

import { markSentV2, undoMarkSentV2 } from "@/app/actions/grants"
import { DaysPill } from "@/components/v2/grants/days-pill"
import { refusalMessage } from "@/components/v2/grants/shared"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { ScoutLine } from "@/components/v2/scout-line"
import { dueWords, previousSentLine } from "@/lib/grants/due"
import { paymentFollowsLine } from "@/lib/grants/scout"
import type { DueItem, DueSoonItem } from "@/lib/grants/types"
import { MESSAGES } from "@/lib/grants/validate"

const UNDO_MS = 10 * 60 * 1000

export interface DueCardProps {
  item: DueSoonItem
  today: string
  timeZone: string
  /** Filled (indigo) on the first card only. */
  primary: boolean
  /** The grant's deadlines, for the line about the one before it; null when they could not be loaded. */
  grantItems: DueItem[] | null
  /** What is still to come on the grant, for the payment line; null when unknown. */
  stillToCome: number | null
  /** Set once this card has been marked as sent: the stored instant, which Undo needs. */
  markedAt: string | null
  onMarked: (itemId: string, at: string) => void
  /** A reimbursement contract asks the amount claimed first. */
  onAskSent: (item: DueSoonItem) => void
  onUndone: (itemId: string) => void
}

/** One deadline that is late or soon: what, for whom, when, and the one action. */
export function DueCard(props: DueCardProps) {
  const { item, today, timeZone, primary, grantItems, stillToCome, markedAt } = props
  const [busy, setBusy] = React.useState(false)
  // The mark whose Undo has run out (ten minutes, or a refusal); the line stays without it.
  const [expiredFor, setExpiredFor] = React.useState<string | null>(null)
  const undoGone = markedAt !== null && expiredFor === markedAt

  React.useEffect(() => {
    if (!markedAt) return
    const left = Math.max(0, Date.parse(markedAt) + UNDO_MS - Date.now())
    const timer = window.setTimeout(() => setExpiredFor(markedAt), Number.isFinite(left) ? left : 0)
    return () => window.clearTimeout(timer)
  }, [markedAt])

  async function mark() {
    if (item.kind === "reimbursement") {
      props.onAskSent(item)
      return
    }
    setBusy(true)
    try {
      const result = await markSentV2({ itemId: item.id, timeZone })
      if (result.ok) props.onMarked(item.id, result.at)
      else toast.error(refusalMessage(result.reason))
    } catch {
      toast.error(MESSAGES.saveFailed)
    } finally {
      setBusy(false)
    }
  }

  async function undo() {
    if (!markedAt) return
    setBusy(true)
    try {
      const result = await undoMarkSentV2({ itemId: item.id, at: markedAt })
      if (result.ok) {
        props.onUndone(item.id)
        return
      }
      toast.error(MESSAGES.undoGone)
      setExpiredFor(markedAt)
    } catch {
      toast.error(MESSAGES.undoGone)
      setExpiredFor(markedAt)
    } finally {
      setBusy(false)
    }
  }

  const paymentLine = stillToCome === null ? null : paymentFollowsLine(item, stillToCome)
  const previousLine = grantItems ? previousSentLine(item, grantItems, today) : null

  return (
    <article
      data-testid="due-card"
      data-item-id={item.id}
      className="flex min-w-0 flex-col gap-3 rounded-[20px] border border-border p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <h3 className="m-0 min-w-0 text-lg leading-6 font-bold break-words">{item.title}</h3>
        <DaysPill dueOn={item.dueOn} today={today} />
      </div>
      <p className="m-0 text-ink-2">
        {item.funderName} · <span className="tabular-nums">{dueWords(item.dueOn, today)}</span>
      </p>
      {paymentLine && <ScoutLine dot data-testid="due-payment-line">{paymentLine}</ScoutLine>}
      {previousLine && (
        <p data-testid="due-previous-line" className="m-0 text-sm leading-5 text-ink-2">
          {previousLine}
        </p>
      )}
      <div className="mt-auto pt-1">
        {markedAt ? (
          <div data-testid="due-sent-line" className="flex flex-wrap items-center gap-x-2 text-green">
            <Check aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
            <span className="font-semibold">Marked as sent.</span>
            {!undoGone && (
              <button type="button" onClick={undo} disabled={busy} className={BTN_TEXT}>
                Undo
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            data-testid="due-mark-sent"
            data-primary={primary ? "true" : "false"}
            onClick={mark}
            disabled={busy}
            className={primary ? BTN_PRIMARY : BTN_SECONDARY}
          >
            {busy ? "Saving…" : "Mark as sent"}
          </button>
        )}
      </div>
    </article>
  )
}
