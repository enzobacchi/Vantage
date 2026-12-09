"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import type { NavView } from "@/lib/app-shell"
import { MOVED_INTRO, MOVED_ITEMS, MOVED_TITLE, movedHiddenKey, type MovedItem } from "@/lib/home/moved"
import { cn } from "@/lib/utils"

interface MovedPanelProps {
  /** Only used to remember "Got it" per organisation in this browser. */
  orgId: string
  onOpenView: (view: NavView) => void
  onOpenCapture: () => void
  onOpenFeedback: () => void
}

// At least 44px, and taller when a long name wraps (narrow phones, large text).
const NOW_BUTTON = cn(BTN_TEXT, "-mx-2 h-auto min-h-11 py-2 text-left")

/** Home's panel for an organisation moved from the old interface: old menu names beside the new ones. */
export function MovedPanel({ orgId, onOpenView, onOpenCapture, onOpenFeedback }: MovedPanelProps) {
  const headingId = React.useId()
  // null until localStorage has been read.
  const [hidden, setHidden] = React.useState<boolean | null>(null)
  // Hidden by the button just now (not remembered from an earlier visit): keeps keyboard focus on the page.
  const [justHidden, setJustHidden] = React.useState(false)
  const hiddenNote = React.useRef<HTMLParagraphElement>(null)

  React.useEffect(() => {
    if (justHidden) hiddenNote.current?.focus()
  }, [justHidden])

  React.useEffect(() => {
    let value = false
    try {
      value = window.localStorage.getItem(movedHiddenKey(orgId)) === "1"
    } catch {
      value = false
    }
    // Deferred a tick, as the setup panel does: the effect itself never sets state.
    let live = true
    void Promise.resolve().then(() => {
      if (live) setHidden(value)
    })
    return () => {
      live = false
    }
  }, [orgId])

  if (hidden !== false) {
    if (!justHidden) return null
    return (
      <p ref={hiddenNote} tabIndex={-1} role="status" className="sr-only">
        Where things moved is hidden.
      </p>
    )
  }

  function hide() {
    try {
      window.localStorage.setItem(movedHiddenKey(orgId), "1")
    } catch {
      // Private mode: hide for this visit only.
    }
    setJustHidden(true)
    setHidden(true)
  }

  /** The words for this width: the phone's own where it has them (under 768px), else the same. */
  function words(wide: string, phone: string | undefined) {
    if (!phone) return wide
    return (
      <>
        <span className="max-md:hidden">{wide}</span>
        <span className="md:hidden">{phone}</span>
      </>
    )
  }

  function renderNow(item: MovedItem) {
    const label = words(item.now, item.phone?.now)
    const testId = `moved-open-${item.id}`
    if (item.target.kind === "href") {
      return (
        <Link prefetch={false} href={item.target.href} className={NOW_BUTTON} data-testid={testId}>
          {label}
        </Link>
      )
    }
    const target = item.target
    const onClick = target.kind === "view" ? () => onOpenView(target.view) : onOpenCapture
    return (
      <button type="button" onClick={onClick} className={NOW_BUTTON} data-testid={testId}>
        {label}
      </button>
    )
  }

  return (
    <section
      data-testid="moved-panel"
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-[20px] bg-surface p-6"
    >
      <div className="flex flex-wrap items-start gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
          <h2 id={headingId} className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">
            {MOVED_TITLE}
          </h2>
          <p className="m-0 max-w-[62ch] text-ink-2">{MOVED_INTRO}</p>
        </div>
        <button type="button" onClick={hide} data-testid="moved-hide" className={cn(BTN_TEXT, "ml-auto")}>
          Got it
        </button>
      </div>
      <ul className="m-0 grid list-none grid-cols-1 gap-x-10 p-0 lg:grid-cols-2">
        {MOVED_ITEMS.map((item) => (
          <li
            key={item.id}
            data-testid="moved-item"
            data-item={item.id}
            className="flex flex-col border-t border-border py-2"
          >
            <p className="m-0 flex flex-wrap items-center gap-x-3">
              <span className="text-ink-2">{item.was}</span>
              <ArrowRight aria-hidden="true" className="size-[18px] shrink-0 text-ink-3" strokeWidth={1.75} />
              <span className="sr-only">is now</span>
              {renderNow(item)}
            </p>
            <p className="m-0 pb-1 text-[15px] leading-[22px] text-ink-2">{words(item.hint, item.phone?.hint)}</p>
          </li>
        ))}
      </ul>
      <p className="m-0 flex flex-wrap items-center gap-x-3 border-t border-border pt-2 text-ink-2">
        <span>Can&apos;t find something you used before?</span>
        <button type="button" onClick={onOpenFeedback} data-testid="moved-feedback" className={NOW_BUTTON}>
          Tell us
        </button>
      </p>
    </section>
  )
}
