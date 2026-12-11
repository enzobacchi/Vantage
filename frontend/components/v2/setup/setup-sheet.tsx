"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"

import { PanelSheet } from "@/components/v2/giving/gift-panel"

/** Marks an in-place panel or field inside a set-up sheet: Escape there closes the panel, not the sheet. */
export const IN_PLACE = { "data-setup-in-place": "" } as const

/**
 * The frame of "Funds and categories" and "Fields and tags": the Giving gift panel's sheet (440px
 * from the right, full width on a phone; `design-system/vantage/pages/settings.md` → Release 3b).
 * Not modal, and it never closes on a click outside: only by its own close button or Escape.
 * Escape pressed inside an in-place panel belongs to that panel (Radix hears the key before React
 * does, so it is held back here).
 */
export function SetupSheet({
  open,
  onClose,
  testId,
  title,
  description,
  children,
}: {
  open: boolean
  onClose: () => void
  testId: string
  title: string
  description: string
  children: React.ReactNode
}) {
  return (
    <PanelSheet
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose()
      }}
      testId={testId}
      contentProps={{
        onInteractOutside: (e) => e.preventDefault(),
        onFocusOutside: (e) => e.preventDefault(),
        onEscapeKeyDown: (e) => {
          const at = document.activeElement
          if (at instanceof HTMLElement && at.closest("[data-setup-in-place]")) e.preventDefault()
        },
      }}
    >
      <DialogPrimitive.Title className="px-6 pt-12 text-xl leading-7 font-bold text-ink">{title}</DialogPrimitive.Title>
      <DialogPrimitive.Description className="px-6 text-ink-2">{description}</DialogPrimitive.Description>
      {open && <div className="flex flex-col gap-10 px-6 pb-10">{children}</div>}
    </PanelSheet>
  )
}
