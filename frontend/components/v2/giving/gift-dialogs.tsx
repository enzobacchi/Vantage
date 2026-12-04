"use client"

import * as React from "react"
import { toast } from "sonner"

import {
  changeGiftsV2,
  clearGiftsThankedV2,
  markGiftsThankedV2,
  undoGiftsThankedV2,
  type GiftChange,
} from "@/app/actions/giving"
import { BulkDialog, RadioList } from "@/components/v2/donors/bulk-dialogs"
import { SETTABLE_METHOD_OPTIONS } from "@/lib/giving/methods"
import type { GiftRow, GivingOption, GivingShell } from "@/lib/giving/types"

export type GiftDialogKind = "fund" | "campaign" | "category" | "method" | "thank" | "clear"

/** A window that has been opened: what it does, the gifts it acts on (fixed when it opened) and a number for each opening. */
export interface OpenGiftDialog {
  kind: GiftDialogKind
  rows: GiftRow[]
  id: number
}

interface GiftDialogCallbacks {
  shell: GivingShell
  onClose: () => void
  /** After any successful write: the list clears its ticks and reloads quietly. */
  onDone: () => void
  /** After an Undo, which can come minutes later: reload the list and nothing else. */
  onReload: () => void
  /** An option turned out to be gone: reload the shell. */
  onShellStale: () => void
}

export interface GiftDialogProps extends GiftDialogCallbacks {
  /** The open window, or null when none is open. */
  dialog: OpenGiftDialog | null
}

interface WindowProps extends GiftDialogCallbacks {
  open: boolean
  rows: GiftRow[]
}

const SAVE_FAILED = "Couldn't save that. Please try again."
/** The Undo toast goes by itself after a few seconds (owner's call, 2026-12-04); Clear thanked is the way back later. */
const UNDO_TOAST_MS = 6000
const PARTIAL_WHY = "Gifts with no name on record can't be changed yet."

const giftsWord = (n: number): string => (n === 1 ? "1 gift" : `${n} gifts`)
/** "3 gifts", or "2 of 3 gifts" when only some were changed. */
const countPhrase = (changed: number, asked: number): string =>
  changed === asked ? giftsWord(changed) : `${changed} of ${asked} gifts`

const INPUT =
  "h-11 w-full rounded-xl border-[1.5px] border-border-strong bg-background px-3 text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

const CHANGE_TEXT: Record<"fund" | "campaign" | "category", { title: string; none: string; legend: string; noneTarget: string }> = {
  fund: { title: "Change fund", none: "No fund", legend: "Fund", noneTarget: "no fund" },
  campaign: { title: "Change campaign", none: "No campaign", legend: "Campaign", noneTarget: "no campaign" },
  category: { title: "Change category", none: "No category", legend: "Category", noneTarget: "no category" },
}

/**
 * Switches on the kind. After the window is closed it stays mounted with its last content and
 * `open={false}`, so Radix runs its own closing (focus back, the page clickable again) instead of
 * the window being removed while open.
 */
export function GiftDialog({ dialog, ...callbacks }: GiftDialogProps) {
  const [last, setLast] = React.useState<OpenGiftDialog | null>(dialog)
  if (dialog !== null && dialog !== last) setLast(dialog)
  const shown = dialog ?? last
  if (shown === null) return null
  const props: WindowProps = { ...callbacks, rows: shown.rows, open: dialog !== null }
  if (shown.kind === "thank") return <ThankDialog key={shown.id} {...props} />
  if (shown.kind === "clear") return <ClearDialog key={shown.id} {...props} />
  return <ChangeDialog key={shown.id} {...props} kind={shown.kind} />
}

function ChangeDialog({ kind, rows, shell, open, onClose, onDone, onShellStale }: WindowProps & { kind: "fund" | "campaign" | "category" | "method" }) {
  const [choice, setChoice] = React.useState<string | null>(null)
  const n = rows.length
  const isMethod = kind === "method"
  const options: GivingOption[] = kind === "fund" ? shell.funds : kind === "campaign" ? shell.campaigns : kind === "category" ? shell.categories : []
  const text = isMethod ? null : CHANGE_TEXT[kind]
  const title = isMethod ? "Change how it was given" : (text?.title ?? "")
  const sent = rows.some((r) => r.qbStatus === "synced")

  async function confirm() {
    if (choice === null) throw new Error("Nothing chosen")
    let change: GiftChange
    let target: string
    if (isMethod) {
      const method = SETTABLE_METHOD_OPTIONS.find((o) => o.value === choice)
      if (!method) throw new Error("Unknown method")
      change = { field: "method", method: method.value }
      target = method.label
    } else if (choice === "none") {
      change = { field: kind, optionId: null }
      target = text?.noneTarget ?? ""
    } else {
      change = { field: kind, optionId: choice }
      target = options.find((o) => o.id === choice)?.name ?? ""
    }

    let result: Awaited<ReturnType<typeof changeGiftsV2>>
    try {
      result = await changeGiftsV2({ ids: rows.map((r) => r.id), change })
    } catch {
      toast.error(SAVE_FAILED)
      return
    }
    if (!result.ok) {
      if (result.reason === "option_missing") {
        toast.error("That choice no longer exists.")
        onShellStale()
      } else {
        toast.error(SAVE_FAILED)
      }
      return
    }
    const { changed, asked } = result
    if (changed === 0) {
      toast.error("Nothing was changed.", { description: PARTIAL_WHY })
    } else {
      const phrase = countPhrase(changed, asked)
      const message = isMethod
        ? `Changed how ${phrase} ${asked === 1 ? "was" : "were"} given to ${target}`
        : `Moved ${phrase} to ${target}`
      toast(message, changed < asked ? { description: PARTIAL_WHY } : undefined)
    }
    onDone()
  }

  return (
    <BulkDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title={title}
      description={`${giftsWord(n)} selected.`}
      confirmLabel={`${isMethod ? "Change" : "Move"} ${giftsWord(n)}`}
      confirmDisabled={choice === null}
      onConfirm={confirm}
    >
      <RadioList
        legend={isMethod ? "How it was given" : (text?.legend ?? "")}
        name={`gift-change-${kind}`}
        options={
          isMethod
            ? SETTABLE_METHOD_OPTIONS.map((o) => ({ value: o.value, label: o.label }))
            : [{ value: "none", label: text?.none ?? "" }, ...options.map((o) => ({ value: o.id, label: o.name }))]
        }
        value={choice}
        onChange={setChoice}
      />
      {sent && <p className="m-0 text-base text-ink-2">QuickBooks keeps the old value for gifts already sent.</p>}
    </BulkDialog>
  )
}

async function undoThanked(ids: string[], at: string, onReload: () => void) {
  try {
    const result = await undoGiftsThankedV2({ ids, at })
    if (result.ok) {
      toast(result.count > 0 ? "Undone." : "Nothing to undo: these were changed since.")
      onReload()
    } else if (result.reason === "expired") {
      toast.error("Too late to undo. Use Clear thanked instead.")
    } else {
      toast.error(SAVE_FAILED)
    }
  } catch {
    toast.error(SAVE_FAILED)
  }
}

function ThankDialog({ rows, open, onClose, onDone, onReload, shell }: WindowProps) {
  const [by, setBy] = React.useState(shell.viewerName)
  const todo = rows.filter((r) => r.thankedAt === null)
  const already = rows.length - todo.length

  async function confirm() {
    let result: Awaited<ReturnType<typeof markGiftsThankedV2>>
    try {
      result = await markGiftsThankedV2({ ids: todo.map((r) => r.id), thankedBy: by })
    } catch {
      toast.error(SAVE_FAILED)
      return
    }
    if (!result.ok) {
      toast.error(SAVE_FAILED)
      return
    }
    if (result.ids.length === 0) {
      toast("Already thanked.")
    } else {
      const { ids, at } = result
      toast(`Marked ${giftsWord(ids.length)} as thanked`, {
        duration: UNDO_TOAST_MS,
        action: at === null ? undefined : { label: "Undo", onClick: () => void undoThanked(ids, at, onReload) },
      })
    }
    onDone()
  }

  const description =
    todo.length === 0
      ? "These are all thanked already."
      : already > 0
        ? `${already} of these ${already === 1 ? "is" : "are"} already thanked and will be left as ${already === 1 ? "it is" : "they are"}.`
        : `Mark ${giftsWord(todo.length)} as thanked.`

  return (
    <BulkDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Mark thanked"
      description={description}
      confirmLabel={todo.length === 0 ? null : "Mark thanked"}
      onConfirm={confirm}
    >
      {todo.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor="gifts-thanked-by" className="font-semibold text-ink">
            Thanked by
          </label>
          <input
            id="gifts-thanked-by"
            data-testid="thanked-by"
            type="text"
            value={by}
            onChange={(e) => setBy(e.target.value)}
            maxLength={120}
            autoComplete="off"
            aria-describedby="gifts-thanked-by-hint"
            className={INPUT}
          />
          <p id="gifts-thanked-by-hint" className="m-0 text-sm text-ink-2">
            Optional.
          </p>
        </div>
      )}
    </BulkDialog>
  )
}

function ClearDialog({ rows, open, onClose, onDone }: WindowProps) {
  const thanked = rows.filter((r) => r.thankedAt !== null)

  async function confirm() {
    let result: Awaited<ReturnType<typeof clearGiftsThankedV2>>
    try {
      result = await clearGiftsThankedV2({ ids: thanked.map((r) => r.id) })
    } catch {
      toast.error(SAVE_FAILED)
      return
    }
    if (!result.ok) {
      toast.error(SAVE_FAILED)
      return
    }
    toast(result.cleared > 0 ? `Cleared the thanked mark on ${giftsWord(result.cleared)}` : "Nothing to clear.")
    onDone()
  }

  return (
    <BulkDialog
      open={open}
      onOpenChange={(o) => !o && onClose()}
      title="Clear thanked"
      description={
        thanked.length === 0
          ? "None of these are thanked."
          : `Clear the thanked mark on ${giftsWord(thanked.length)}? The date and who thanked them will be removed.`
      }
      confirmLabel={thanked.length === 0 ? null : "Clear thanked"}
      onConfirm={confirm}
    />
  )
}
