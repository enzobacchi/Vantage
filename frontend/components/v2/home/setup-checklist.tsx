"use client"

import * as React from "react"
import Link from "next/link"
import { Check, Circle } from "lucide-react"

import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { setupHiddenKey, type SetupAction, type SetupChecklist as Checklist } from "@/lib/home/setup"
import { cn } from "@/lib/utils"

interface SetupChecklistProps {
  checklist: Checklist
  /** Only used to remember "Hide" per organisation in this browser. */
  orgId: string
  onLogTouchpoint: () => void
  onCapture: () => void
  onOpenDonors: () => void
}

export function SetupChecklist({ checklist, orgId, onLogTouchpoint, onCapture, onOpenDonors }: SetupChecklistProps) {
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
      value = window.localStorage.getItem(setupHiddenKey(orgId)) === "1"
    } catch {
      value = false
    }
    // Deferred a tick, as Home's own first load is: the effect itself never sets state.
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
        Getting set up is hidden.
      </p>
    )
  }

  function hide() {
    try {
      window.localStorage.setItem(setupHiddenKey(orgId), "1")
    } catch {
      // Private mode: hide for this visit only.
    }
    setJustHidden(true)
    setHidden(true)
  }

  function renderAction(action: SetupAction) {
    const className = action.primary ? BTN_PRIMARY : BTN_SECONDARY
    if (action.kind === "link") {
      return (
        <Link prefetch={false} key={action.id} href={action.href} className={className} data-testid={`setup-action-${action.id}`}>
          {action.label}
        </Link>
      )
    }
    const onClick =
      action.kind === "donors" ? onOpenDonors : action.kind === "quick_log" ? onLogTouchpoint : onCapture
    return (
      <button
        key={action.id}
        type="button"
        onClick={onClick}
        className={className}
        data-testid={`setup-action-${action.id}`}
      >
        {action.label}
      </button>
    )
  }

  return (
    <section
      data-testid="setup-checklist"
      aria-labelledby={headingId}
      className="flex flex-col gap-4 rounded-[20px] bg-surface p-6"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <h2 id={headingId} className="m-0 text-xl leading-7 font-bold tracking-[-0.01em]">
          Getting set up
        </h2>
        <span data-testid="setup-count" className="text-ink-2 tabular-nums">
          {checklist.countLine}
        </span>
        <button
          type="button"
          onClick={hide}
          data-testid="setup-hide"
          aria-label="Hide getting set up"
          className={cn(BTN_TEXT, "ml-auto")}
        >
          Hide
        </button>
      </div>
      <ol className="m-0 flex list-none flex-col p-0">
        {checklist.steps.map((step) => (
          <li
            key={step.id}
            data-testid="setup-step"
            data-step={step.id}
            data-done={String(step.done)}
            className="flex flex-wrap items-start gap-x-4 gap-y-3 border-t border-border py-4"
          >
            {step.done ? (
              <Check aria-hidden="true" className="mt-[3px] size-[18px] shrink-0 text-green" strokeWidth={1.75} />
            ) : (
              <Circle aria-hidden="true" className="mt-[3px] size-[18px] shrink-0 text-ink-3" strokeWidth={1.75} />
            )}
            <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-1 max-md:flex-[1_1_200px]">
              <p className="m-0 flex flex-wrap items-center gap-x-2">
                <span className={cn("font-semibold", step.done ? "text-ink-2" : "text-ink")}>{step.title}</span>
                {step.done && <span className="text-sm font-semibold text-green">Done</span>}
              </p>
              {!step.done && <p className="m-0 text-ink-2">{step.help}</p>}
              {!step.done && step.note && <p className="m-0 text-ink-2">{step.note}</p>}
            </div>
            {step.actions.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 self-center max-md:basis-full max-md:pl-[34px]">{step.actions.map(renderAction)}</div>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
