"use client"

import { useCommandMenu } from "@/components/command-menu"
import { ScoutDot } from "@/components/v2/scout-dot"

/**
 * The one input that is on every screen: search, command menu, Scout and touchpoint
 * logging in one place. It looks like an input but opens the capture dialog
 * (`CommandMenu`), where the typing happens.
 */
export function CaptureBar() {
  const { setOpen } = useCommandMenu()
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-keyshortcuts="Meta+K Control+K"
      className="flex h-[52px] w-full max-w-[760px] min-w-0 cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] border-border-strong bg-background pr-1.5 pl-[18px] text-left text-base transition-colors duration-150 ease-out hover:border-indigo focus-visible:border-indigo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
    >
      <ScoutDot />
      <span className="min-w-0 flex-1 truncate text-ink-3">Tell Scout what happened, or ask anything</span>
      <kbd className="mr-1.5 hidden shrink-0 rounded-lg border border-border px-2 py-0.5 font-sans text-sm text-ink-2 sm:inline-block">
        ⌘K
      </kbd>
    </button>
  )
}
