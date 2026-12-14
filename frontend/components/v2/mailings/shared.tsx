"use client"

import * as React from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { listStatus } from "@/lib/mailings/format"
import type { RecipientCounts } from "@/lib/mailings/types"

export const NOT_SET_UP = "Group email is not set up here yet."

/**
 * Pressing Continue on the list carries on sending when the email opens. The
 * wish travels in this tab's session storage, never in the address: a link
 * someone was sent must not be able to start a send.
 */
const CONTINUE_KEY = "mailings:continue"

export function rememberContinue(mailingId: string) {
  try {
    window.sessionStorage.setItem(CONTINUE_KEY, mailingId)
  } catch {
    // Storage is off: the email opens paused and Continue is pressed there.
  }
}

export function wantsContinue(mailingId: string): boolean {
  try {
    return window.sessionStorage.getItem(CONTINUE_KEY) === mailingId
  } catch {
    return false
  }
}

export function forgetContinue() {
  try {
    window.sessionStorage.removeItem(CONTINUE_KEY)
  } catch {
    // Nothing to forget.
  }
}

export const INPUT =
  "h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50"
export const TEXTAREA =
  "min-h-28 w-full rounded-xl border border-border-strong bg-background px-3 py-2 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

/** Destructive confirms: the secondary button in red (there is no on-red token for a filled one). */
export const BTN_DANGER =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none inline-flex h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-red bg-background px-5 font-semibold text-red hover:bg-surface-2"
/** A text-sized red button, for Delete and Remove beside a row. */
export const BTN_DANGER_TEXT =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none inline-flex h-11 items-center justify-center gap-2 rounded-xl px-2 font-semibold text-red hover:opacity-80"
/** A 44px square for an icon with a screen-reader label. */
export const BTN_ICON =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo aria-disabled:cursor-not-allowed aria-disabled:opacity-40 disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none inline-flex size-11 shrink-0 items-center justify-center rounded-xl border-[1.5px] border-border-strong bg-background text-ink hover:bg-surface-2"

export const SECTION_TITLE = "m-0 text-xl leading-7 font-bold"
export const PAGE_TITLE = "m-0 text-[28px] leading-9 font-bold sm:text-4xl sm:leading-[44px]"

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

/** The browser's own calendar date as "YYYY-MM-DD". */
export function localIsoDate(now: Date = new Date()): string {
  const m = String(now.getMonth() + 1).padStart(2, "0")
  const d = String(now.getDate()).padStart(2, "0")
  return `${now.getFullYear()}-${m}-${d}`
}

/** Warns before the tab closes while `active`. */
export function useBeforeUnload(active: boolean) {
  React.useEffect(() => {
    if (!active) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", handler)
    return () => window.removeEventListener("beforeunload", handler)
  }, [active])
}

/** "Stopped after 120 of 412" for an email that was stopped, from the shared wording. */
export function stoppedLine(counts: RecipientCounts): string {
  return listStatus({
    id: "",
    subject: "",
    status: "stopped",
    audienceLabel: "",
    counts,
    updatedAt: "",
    queuedAt: null,
    finishedAt: null,
    sentByName: null,
  })
}

export function Skel({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

export function BackLink({ href = "/dashboard/mailings", label = "All mailings" }: { href?: string; label?: string }) {
  return (
    <Link prefetch={false} href={href} className={`${LINK_FOCUS} inline-flex min-h-11 items-center gap-2 font-semibold text-indigo-text`}>
      <ArrowLeft aria-hidden="true" className="size-[18px]" strokeWidth={1.75} />
      {label}
    </Link>
  )
}

export function NotFound({ message, backLabel = "All mailings" }: { message: string; backLabel?: string }) {
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col items-start gap-4 px-4 py-16 text-ink sm:px-6 md:px-10">
      <p className="m-0 text-lg">{message}</p>
      <Link prefetch={false} href="/dashboard/mailings" className={`${LINK_FOCUS} inline-flex min-h-11 items-center font-semibold text-indigo-text`}>
        {backLabel}
      </Link>
    </div>
  )
}

interface TextFieldProps {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  onBlur?: () => void
  error?: string | null
  hint?: string
  multiline?: boolean
  rows?: number
  type?: "text" | "url"
  optional?: boolean
  autoComplete?: string
  disabled?: boolean
}

/** A label, one control, an optional hint and an error tied to the control. */
export function TextField(props: TextFieldProps) {
  const { id, label, value, onChange, onBlur, error, hint, multiline, rows = 6, type = "text", optional, autoComplete = "off" } = props
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined
  const common = {
    id,
    value,
    onBlur,
    disabled: props.disabled,
    autoComplete,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="font-semibold text-ink">
        {label}
        {optional && <span className="font-normal text-ink-2"> (optional)</span>}
      </label>
      {multiline ? (
        <textarea {...common} rows={rows} onChange={(e) => onChange(e.target.value)} className={TEXTAREA} />
      ) : (
        <input {...common} type={type} onChange={(e) => onChange(e.target.value)} className={INPUT} />
      )}
      {hint && (
        <p id={`${id}-hint`} className="m-0 text-sm leading-5 text-ink-2">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="m-0 text-base text-red">
          {error}
        </p>
      )}
    </div>
  )
}

interface SegmentedProps<T extends string> {
  legend: string
  name: string
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  /** Hide the legend visually (it stays for screen readers). */
  hideLegend?: boolean
}

/** A two-way (or few-way) choice made of real radio buttons. */
export function Segmented<T extends string>({ legend, name, value, options, onChange, hideLegend }: SegmentedProps<T>) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
      <legend className={hideLegend ? "sr-only" : "mb-2 p-0 font-semibold text-ink"}>{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border-[1.5px] border-border-strong bg-background px-4 font-semibold text-ink transition-colors duration-150 hover:bg-surface-2 has-[:checked]:border-indigo has-[:checked]:bg-indigo-soft has-[:checked]:text-indigo-text has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-indigo motion-reduce:transition-none"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
              className="size-4 shrink-0 accent-indigo"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
