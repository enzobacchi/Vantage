import Link from "next/link"

import { UiScope } from "@/components/v2/ui-scope"
import { VantageMark } from "@/components/v2/vantage-mark"

import { CornerMark } from "./corner-mark"

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
const COLOUR_FADE = "transition-[color,background-color,border-color,opacity] duration-150 ease-out motion-reduce:transition-none"
const BUTTON_BASE = `inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-xl px-4 text-base ${COLOUR_FADE} ${FOCUS}`

export const PRIMARY_BUTTON = `${BUTTON_BASE} bg-indigo font-semibold text-on-indigo hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50`
export const SECONDARY_BUTTON = `${BUTTON_BASE} border-[1.5px] border-border-strong bg-background font-semibold text-ink hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50`
export const TEXT_LINK = `rounded-sm text-indigo-text underline-offset-4 hover:underline focus-visible:underline ${FOCUS}`
export const FIELD_INPUT = `h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-base text-ink placeholder:text-ink-3 aria-[invalid=true]:border-red ${COLOUR_FADE} ${FOCUS}`
export const FIELD_LABEL = "text-sm leading-5 font-semibold text-ink"
export const FIELD_HELP = "m-0 text-sm leading-5 text-ink-2"

const FOOT_LINK = `inline-flex min-h-11 items-center rounded-sm px-2 text-sm text-ink-2 underline-offset-4 hover:underline focus-visible:underline ${FOCUS}`

/** The frame around every signed-out page: ground, head, one card, foot. */
export function SignedOutShell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <UiScope ui="v2">
      <div className="relative isolate flex min-h-svh flex-col items-center overflow-hidden bg-surface px-4 pb-10 text-ink">
        <CornerMark />
        <header className="flex flex-col items-center gap-1 pt-8 text-center md:pt-12">
          <Link href="/" className={`flex items-center gap-3 rounded-sm text-2xl leading-8 font-bold text-ink ${FOCUS}`}>
            <VantageMark size={40} />
            <span>Vantage</span>
          </Link>
          <p className="m-0 text-base leading-6 font-medium text-indigo-text">See who needs you.</p>
        </header>
        <main
          className={`relative mt-6 w-full rounded-[20px] border border-border bg-background p-6 sm:p-8 ${wide ? "max-w-[480px]" : "max-w-[440px]"}`}
        >
          {children}
        </main>
        <footer className="mt-6 flex items-center text-sm text-ink-2">
          <Link href="/terms" className={FOOT_LINK}>
            Terms
          </Link>
          <span aria-hidden="true">·</span>
          <Link href="/privacy" className={FOOT_LINK}>
            Privacy
          </Link>
        </footer>
      </div>
    </UiScope>
  )
}

/** The page title with one sentence under it. */
export function SignedOutTitle({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 text-left">
      <h1 className="m-0 text-[28px] leading-9 font-bold tracking-[-0.02em] text-ink">{title}</h1>
      {children && <p className="mt-2 mb-0 text-base leading-6 text-ink-2">{children}</p>}
    </div>
  )
}

/** A placeholder in the card's shape while the page loads. */
export function SignedOutSkeleton() {
  const block = "animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none"
  return (
    <div role="status" className="flex flex-col gap-4">
      <div className={`${block} h-9 w-3/4`} />
      <div className={`${block} h-5 w-full`} />
      <div className={`${block} h-5 w-2/3`} />
      <div className={`${block} h-11 w-full`} />
      <span className="sr-only">Loading</span>
    </div>
  )
}
