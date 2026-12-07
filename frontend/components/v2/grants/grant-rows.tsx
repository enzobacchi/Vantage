"use client"

import * as React from "react"
import { toast } from "sonner"

import { markNotSentV2, removeDueItemV2, removePaymentV2, type GrantsRefusal } from "@/app/actions/grants"
import { RowMenu, type RowAction } from "@/components/v2/grants/row-menu"
import { BTN_DANGER, refusalMessage } from "@/components/v2/grants/shared"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { lowerFirst } from "@/lib/donor-profile/format"
import { dueWords } from "@/lib/grants/due"
import type { DueItem, HistoryRow, Payment } from "@/lib/grants/types"
import { MESSAGES } from "@/lib/grants/validate"

interface RowCallbacks {
  today: string
  onChangeDate: (item: DueItem) => void
  onChangeSent: (item: DueItem) => void
  onChangePayment: (payment: Payment) => void
  /** After a change made here: reload. */
  onChanged: () => void
}

/** Runs one change from a row's menu: a toast on failure, a reload on success. */
function useRowWork(onChanged: () => void) {
  const [busy, setBusy] = React.useState(false)
  const run = React.useCallback(
    async (work: () => Promise<{ ok: true } | { ok: false; reason: GrantsRefusal }>, done: string) => {
      setBusy(true)
      try {
        const result = await work()
        if (result.ok) {
          toast.success(done)
          onChanged()
        } else toast.error(refusalMessage(result.reason))
      } catch {
        toast.error(MESSAGES.saveFailed)
      } finally {
        setBusy(false)
      }
    },
    [onChanged]
  )
  return { busy, run }
}

interface RemoveConfirmProps {
  question: string
  busy: boolean
  onRemove: () => void
  onKeep: () => void
}

/** "Remove the …? This can't be undone." asked in place. */
function RemoveConfirm({ question, busy, onRemove, onKeep }: RemoveConfirmProps) {
  const keepRef = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => keepRef.current?.focus(), [])
  return (
    <div data-testid="remove-confirm" className="flex flex-col gap-1 pb-2">
      <p role="alert" className="m-0 text-ink">
        {question}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BTN_DANGER} onClick={onRemove} disabled={busy}>
          Remove
        </button>
        <button ref={keepRef} type="button" className={BTN_TEXT} onClick={onKeep} disabled={busy}>
          Keep it
        </button>
      </div>
    </div>
  )
}

/** A sent deadline or a payment in the history. */
export function HistoryRowItem({
  row,
  items,
  payments,
  ...cb
}: RowCallbacks & { row: HistoryRow; items: DueItem[]; payments: Payment[] }) {
  const { busy, run } = useRowWork(cb.onChanged)
  const [confirming, setConfirming] = React.useState(false)

  const item = row.type === "sent" ? items.find((i) => i.id === row.id) : undefined
  const payment = row.type === "payment" ? payments.find((p) => p.id === row.id) : undefined
  if (!item && !payment) return null

  const name = item ? item.title : "this payment"
  const actions: RowAction[] = item
    ? [
        { label: "Change the sent date or amount", onSelect: () => cb.onChangeSent(item) },
        {
          label: "Mark as not sent",
          onSelect: () => void run(() => markNotSentV2({ itemId: item.id }), "Marked as not sent"),
        },
      ]
    : [
        { label: "Change this payment", onSelect: () => payment && cb.onChangePayment(payment) },
        { label: "Remove this payment", onSelect: () => setConfirming(true), danger: true },
      ]

  return (
    <li data-testid="history-row" data-key={row.key} className="flex flex-col border-b border-border last:border-b-0">
      <div className="flex items-start justify-between gap-2 py-1">
        <div className="flex min-w-0 flex-col gap-1 py-3">
          <p className="m-0 break-words text-ink">{row.text}</p>
          {row.note && <p className="m-0 text-sm leading-5 break-words text-ink-2">{row.note}</p>}
        </div>
        <RowMenu name={name} actions={actions} disabled={busy} />
      </div>
      {confirming && payment && (
        <RemoveConfirm
          question="Remove this payment? This can't be undone."
          busy={busy}
          onKeep={() => setConfirming(false)}
          onRemove={() => void run(() => removePaymentV2({ paymentId: payment.id }), "Removed")}
        />
      )}
    </li>
  )
}

/** A deadline not yet sent. */
export function ComingUpRowItem({ item, ...cb }: RowCallbacks & { item: DueItem }) {
  const { busy, run } = useRowWork(cb.onChanged)
  const [confirming, setConfirming] = React.useState(false)
  const actions: RowAction[] = [
    { label: "Change the date", onSelect: () => cb.onChangeDate(item) },
    { label: "Remove this one", onSelect: () => setConfirming(true), danger: true },
  ]
  return (
    <li data-testid="coming-up-row" data-item-id={item.id} className="flex flex-col border-b border-border last:border-b-0">
      <div className="flex items-center justify-between gap-2 py-1">
        <p className="m-0 min-w-0 py-3 break-words text-ink">
          {item.title} · <span className="tabular-nums text-ink-2">{dueWords(item.dueOn, cb.today)}</span>
        </p>
        <RowMenu name={item.title} actions={actions} disabled={busy} />
      </div>
      {confirming && (
        <RemoveConfirm
          question={`Remove the ${lowerFirst(item.title)}? This can't be undone.`}
          busy={busy}
          onKeep={() => setConfirming(false)}
          onRemove={() => void run(() => removeDueItemV2({ itemId: item.id }), "Removed")}
        />
      )}
    </li>
  )
}
