"use client"

import * as React from "react"

import type { GrantsRefusal } from "@/app/actions/grants"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { SectionError } from "@/components/v2/home/section-error"
import { useReturnFocus } from "@/components/v2/return-focus"
import { MESSAGES } from "@/lib/grants/validate"

/** A red text button: red is for removing and deleting only. */
export const BTN_DANGER =
  "cursor-pointer inline-flex h-11 items-center justify-center gap-2 rounded-xl px-2 font-semibold text-red transition-colors duration-150 ease-out hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none"

/** The browser's time zone, read where it is used (never during render on the server). */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

/** A message under a field, announced when it appears. Its id is "<field>-error". */
export function FieldError({ field, message }: { field: string; message: string | undefined }) {
  if (!message) return null
  return (
    <p id={`${field}-error`} role="alert" className="m-0 text-base text-red">
      {message}
    </p>
  )
}

/** The words for a refused save, by reason. */
export function refusalMessage(reason: GrantsRefusal): string {
  switch (reason) {
    case "not_found":
    case "item_not_found":
      return MESSAGES.grantGone
    case "unavailable":
      return "Grants are still being set up."
    case "forbidden":
      return MESSAGES.ownersOnly
    case "undo_expired":
      return MESSAGES.undoGone
    default:
      return MESSAGES.saveFailed
  }
}

/** "Couldn't load this." with Try again; `section` names which part failed. */
export function SectionFail({ section, onRetry }: { section: "header" | "due" | "grants"; onRetry: () => void }) {
  return (
    <div data-testid="grants-section-error" data-section={section}>
      <SectionError onRetry={onRetry} />
    </div>
  )
}

interface GrantsDialogProps {
  open: boolean
  onClose: () => void
  title: string
  description: string
  testId: string
  children: React.ReactNode
}

/** The one window shape every Grants form uses; it hands focus back to the button that opened it. */
export function GrantsDialog({ open, onClose, title, description, testId, children }: GrantsDialogProps) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent data-testid={testId} className="max-h-[85dvh] overflow-y-auto sm:max-w-lg" {...returnFocus}>
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">{title}</DialogTitle>
          <DialogDescription className="sr-only">{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** Focus the first field with an error, or the form-level message, once it is on the page. */
export function focusSoon(id: string | null, fallback: React.RefObject<HTMLElement | null>): void {
  requestAnimationFrame(() => {
    const el = id ? document.getElementById(id) : null
    if (el) el.focus()
    else fallback.current?.focus()
  })
}
