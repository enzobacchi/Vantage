"use client"

import * as React from "react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet"
import { useReturnFocus } from "@/components/v2/return-focus"

const PHONE_QUERY = "(max-width: 767px)"

function subscribePhone(onChange: () => void): () => void {
  const mq = window.matchMedia(PHONE_QUERY)
  mq.addEventListener("change", onChange)
  return () => mq.removeEventListener("change", onChange)
}
const phoneNow = (): boolean => window.matchMedia(PHONE_QUERY).matches
const phoneOnServer = (): boolean => false

/**
 * A small panel beside its button from 768px, and a sheet from the bottom of the screen below
 * that (pages/donor-lists.md: the picker and Columns). The button is the same element either
 * way; only what it opens differs, and that is decided when it opens, never while rendering on
 * the server. Escape returns focus to the button in both.
 */
export function PopoverSheet(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** One element that can take a ref and a click (a button). */
  trigger: React.ReactElement
  title: string
  description: string
  /** Shown as the sheet's heading; in the panel the title is for screen readers only unless `showTitle`. */
  showTitle?: boolean
  /** Which edge of the button the panel lines up with. */
  align?: "start" | "end"
  children: React.ReactNode
}) {
  const { open, onOpenChange, trigger, title, description, showTitle = false, align = "start", children } = props
  const phone = React.useSyncExternalStore(subscribePhone, phoneNow, phoneOnServer)
  const returnFocus = useReturnFocus()

  return (
    <>
      <Popover open={open && !phone} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          align={align}
          sideOffset={8}
          collisionPadding={16}
          role="dialog"
          aria-label={title}
          className="flex max-h-[min(560px,var(--radix-popover-content-available-height))] w-[360px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-2xl border border-border bg-background p-0 text-ink shadow-sm motion-reduce:animate-none"
        >
          {showTitle && <p className="m-0 shrink-0 px-4 pt-4 text-lg/7 font-bold text-ink">{title}</p>}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        </PopoverContent>
      </Popover>
      <Sheet open={open && phone} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          {...returnFocus}
          className="max-h-[85dvh] gap-0 rounded-t-[20px] border-border p-0 text-ink motion-reduce:data-[state=closed]:animate-none motion-reduce:data-[state=open]:animate-none"
        >
          <SheetTitle className="shrink-0 px-5 pt-4 pb-1 text-lg leading-7 font-bold text-ink">{title}</SheetTitle>
          <SheetDescription className="sr-only">{description}</SheetDescription>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(16px,env(safe-area-inset-bottom),var(--phone-home-indicator,0px))]">
            {children}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
