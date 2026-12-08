"use client"

import * as React from "react"

import { DateDialog } from "@/components/v2/grants/date-dialog"
import { GrantDialog } from "@/components/v2/grants/grant-dialog"
import { PaymentDialog } from "@/components/v2/grants/payment-dialog"
import { SentDialog } from "@/components/v2/grants/sent-dialog"
import type { DueItem, GrantKind, GrantView, Payment } from "@/lib/grants/types"

/** Which window is open, and for what. */
export type DialogTarget =
  | { kind: "grant"; view: GrantView | null }
  | { kind: "payment"; view: GrantView; payment: Payment | null }
  | { kind: "sent"; mode: "mark" | "change"; item: DueItem; grantKind: GrantKind }
  | { kind: "date"; item: DueItem }

interface GrantsDialogsProps {
  target: DialogTarget | null
  open: boolean
  today: string
  timeZone: string
  canDelete: boolean
  onClose: () => void
  /** After a save that changes what the page shows: close and reload. */
  onSaved: () => void
  /** After a mark as sent: close, and keep the card in place with its Undo. */
  onMarked: (itemId: string, at: string) => void
}

/**
 * The four windows, mounted only for the one last opened. They stay mounted while closing, so
 * focus goes back to the button that opened them.
 */
export function GrantsDialogs({ target, open, today, timeZone, canDelete, onClose, onSaved, onMarked }: GrantsDialogsProps) {
  if (!target) return null
  switch (target.kind) {
    case "grant":
      return (
        <GrantDialog
          open={open}
          view={target.view}
          today={today}
          timeZone={timeZone}
          canDelete={canDelete}
          onClose={onClose}
          onDone={onSaved}
        />
      )
    case "payment":
      return (
        <PaymentDialog
          open={open}
          view={target.view}
          payment={target.payment}
          today={today}
          timeZone={timeZone}
          onClose={onClose}
          onSaved={onSaved}
        />
      )
    case "sent":
      return (
        <SentDialog
          open={open}
          mode={target.mode}
          item={target.item}
          kind={target.grantKind}
          today={today}
          timeZone={timeZone}
          onClose={onClose}
          onDone={(result) => (result.mode === "mark" ? onMarked(result.itemId, result.at) : onSaved())}
        />
      )
    case "date":
      return <DateDialog open={open} item={target.item} onClose={onClose} onSaved={onSaved} />
  }
}
