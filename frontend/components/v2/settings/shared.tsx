"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * The pieces every v2 Settings page is made of (`design-system/vantage/pages/settings.md` → Page
 * pattern): the page header, ruled sections, the green "Saved." line, a real switch, the line that
 * says who may change a page, and the in-place panel's focus handling.
 */

export { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
export { BTN_DANGER, BTN_DANGER_TEXT, INPUT, TEXTAREA } from "@/components/v2/mailings/shared"

/** The content column of a Settings page: same padding as Billing's, the frame sets the width. */
export const PAGE = "flex w-full flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"
export const PAGE_TITLE = "m-0 text-[28px] leading-9 font-bold outline-none sm:text-4xl sm:leading-[44px]"
export const SECTION = "flex flex-col gap-4"
export const SECTION_TITLE = "m-0 text-xl leading-7 font-bold"
/** A row of a ruled list. */
export const ROW = "border-t border-border py-4 first:border-t-0 first:pt-0"
export const LABEL = "text-sm leading-5 font-semibold text-ink"
export const HELP = "m-0 text-sm leading-5 text-ink-2"
/** Prose stays under about 62 characters a line. */
export const PROSE = "m-0 max-w-[62ch]"

/**
 * Title and the one line under it. The title takes focus when a page is opened from the side list
 * (`data-settings-title`, see `settings-v2.tsx`), so it has `tabIndex={-1}`.
 */
export function PageHeader({ title, line, children }: { title: string; line?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h1 data-settings-title tabIndex={-1} className={PAGE_TITLE}>
          {title}
        </h1>
        {children}
      </div>
      {line && <p className={cn(PROSE, "text-ink-2")}>{line}</p>}
    </header>
  )
}

export function Section({
  id,
  title,
  children,
  className,
}: {
  id: string
  title?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <section aria-labelledby={title ? id : undefined} className={cn(SECTION, className)}>
      {title && (
        <h2 id={id} className={SECTION_TITLE}>
          {title}
        </h2>
      )}
      {children}
    </section>
  )
}

/** One line in `--ink-2` at the top of a page a person can see but not change. */
export function WhoCanLine({ children }: { children: React.ReactNode }) {
  return <p className={cn(PROSE, "text-ink-2")}>{children}</p>
}

/**
 * A short green line in place after a save ("Saved."). It goes after four seconds; an `action`
 * (Undo) keeps it until pressed or replaced. Announced politely.
 */
export function useSavedLine(): {
  saved: string | null
  show: (text?: string, keep?: boolean) => void
  clear: () => void
} {
  const [saved, setSaved] = React.useState<string | null>(null)
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const clear = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    setSaved(null)
  }, [])
  const show = React.useCallback((text = "Saved.", keep = false) => {
    if (timer.current) clearTimeout(timer.current)
    setSaved(text)
    timer.current = keep ? null : setTimeout(() => setSaved(null), 4000)
  }, [])
  React.useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
  return { saved, show, clear }
}

export function SavedLine({ text, children }: { text: string | null; children?: React.ReactNode }) {
  return (
    <p role="status" aria-live="polite" className={cn("m-0 flex min-h-11 items-center gap-2 font-semibold text-green", !text && "sr-only")}>
      {text}
      {text && children}
    </p>
  )
}

/** A red line under a control or form, said out loud. */
export function ErrorLine({ children, id }: { children: React.ReactNode; id?: string }) {
  return (
    <p id={id} role="alert" className="m-0 text-red">
      {children}
    </p>
  )
}

/**
 * A real switch (`role="switch"`), 44px tall, with its name, one line saying when it applies, and
 * "On" / "Off" in words. It saves on its own: nothing on success, and on failure it goes back and
 * says "Couldn't save that. Try again." under itself (the caller passes `error`).
 */
export function SwitchRow({
  id,
  name,
  line,
  checked,
  disabled,
  error,
  onChange,
}: {
  id: string
  name: string
  line: string
  checked: boolean
  disabled?: boolean
  error?: string | null
  onChange: (next: boolean) => void
}) {
  const lineId = `${id}-line`
  const errorId = `${id}-error`
  return (
    <div className={cn(ROW, "flex flex-col gap-1")}>
      <div className="flex items-start justify-between gap-6">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={id} className="cursor-pointer font-semibold">
            {name}
          </label>
          <p id={lineId} className={cn(HELP, "max-w-[62ch]")}>
            {line}
          </p>
        </div>
        <button
          id={id}
          type="button"
          role="switch"
          aria-checked={checked}
          aria-describedby={error ? `${lineId} ${errorId}` : lineId}
          disabled={disabled}
          onClick={() => onChange(!checked)}
          className={cn(
            "inline-flex h-11 shrink-0 cursor-pointer items-center gap-3 rounded-xl px-1 font-semibold transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none",
            checked ? "text-indigo-text" : "text-ink-2"
          )}
        >
          <span className="w-7 text-right text-sm">{checked ? "On" : "Off"}</span>
          <span
            aria-hidden
            className={cn(
              "relative inline-flex h-7 w-12 items-center rounded-full border-[1.5px] transition-colors duration-150 ease-out motion-reduce:transition-none",
              checked ? "border-indigo bg-indigo" : "border-border-strong bg-surface-2"
            )}
          >
            <span
              className={cn(
                "absolute size-5 rounded-full transition-[left] duration-150 ease-out motion-reduce:transition-none",
                checked ? "left-[22px] bg-on-indigo" : "left-[3px] bg-ink-2"
              )}
            />
          </span>
        </button>
      </div>
      {error && <ErrorLine id={errorId}>{error}</ErrorLine>}
    </div>
  )
}

/**
 * An in-place panel's focus: when it opens, its first field (or first button) takes focus; on
 * Cancel or Escape it closes and gives focus back to the button that opened it. Put `ref={attach}` on the
 * panel and `onKeyDown` on it too; call `close()` for Cancel.
 */
export function useInPlacePanel(open: boolean, onClose: () => void) {
  const node = React.useRef<HTMLDivElement | null>(null)
  const opener = React.useRef<HTMLElement | null>(null)
  // A callback ref, so the hook hands back no ref object to read during render.
  const attach = React.useCallback((el: HTMLDivElement | null) => {
    node.current = el
  }, [])
  React.useEffect(() => {
    if (!open) return
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const first = node.current?.querySelector<HTMLElement>(
      "input:not([type=hidden]):not([disabled]), textarea:not([disabled]), select:not([disabled]), [data-autofocus]"
    )
    first?.focus()
  }, [open])
  const close = React.useCallback(() => {
    onClose()
    const back = opener.current
    opener.current = null
    // After the panel has gone, so focus is not lost with it.
    requestAnimationFrame(() => back?.isConnected && back.focus())
  }, [onClose])
  const onKeyDown = React.useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        close()
      }
    },
    [close]
  )
  return React.useMemo(() => ({ attach, close, onKeyDown }), [attach, close, onKeyDown])
}

/** The panel's box: a quiet `--surface` panel in the flow, under what opened it. */
export const PANEL = "flex flex-col gap-4 rounded-[20px] bg-surface p-5 sm:p-6"

function Block({ className }: { className: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none", className)} />
}

/** A list-shaped skeleton for a page's body while it loads. */
export function ListSkeleton({ rows = 4, label }: { rows?: number; label: string }) {
  return (
    <div aria-busy="true" className="flex flex-col gap-4">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Block key={i} className="h-14 w-full" />
      ))}
    </div>
  )
}

/** Initials in an `--indigo-soft` circle, as everywhere else in v2. */
export function Initials({ name, email, size = 40 }: { name: string; email: string; size?: number }) {
  const text = initialsOf(name, email)
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-indigo-soft text-sm font-semibold text-indigo-text"
    >
      {text}
    </span>
  )
}

export function initialsOf(name: string, email: string): string {
  // Words only: brackets, dashes and other marks never become an initial ("Sample Outreach (Connections)" is SC).
  const parts = name.match(/[\p{L}\p{N}]+/gu) ?? []
  const first = parts[0]
  const last = parts[parts.length - 1]
  if (first && last && parts.length >= 2) return (first[0] + last[0]).toUpperCase()
  if (first) return first.slice(0, 2).toUpperCase()
  const local = email.match(/[\p{L}\p{N}]+/u)?.[0] ?? ""
  return local ? local.slice(0, 2).toUpperCase() : "?"
}
