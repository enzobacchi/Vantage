"use client"

import { Mic } from "lucide-react"

import { useCommandMenu } from "@/components/command-menu"
import { ScoutDot } from "@/components/v2/scout-dot"
import { primeVoiceAudio, useVoiceAvailable } from "@/components/v2/capture/voice-support"

const BAR =
  "flex h-[52px] w-full max-w-[760px] min-w-0 cursor-pointer items-center gap-3 rounded-2xl border-[1.5px] border-border-strong bg-background pr-1.5 pl-[18px] text-left text-base transition-colors duration-150 ease-out hover:border-indigo focus-visible:border-indigo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"

/**
 * The one input that is on every screen: search, command menu, Scout and touchpoint
 * logging in one place. It looks like an input but opens the capture dialog
 * (`CommandMenu`), where the typing happens. With voice on for the organisation,
 * a microphone at its right end opens the capture window already listening.
 */
export function CaptureBar() {
  const { setOpen, openCapture } = useCommandMenu()
  // False on the server and the first browser render, so the bar is the same HTML until voice is known.
  const voice = useVoiceAvailable()

  const bar = (
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-keyshortcuts="Meta+K Control+K"
      className={voice ? `${BAR} pr-[52px]` : BAR}
    >
      <ScoutDot />
      <span className="min-w-0 flex-1 truncate text-ink-3">Tell Scout what happened, or ask anything</span>
      <kbd className="mr-1.5 hidden shrink-0 rounded-lg border border-border px-2 py-0.5 font-sans text-sm text-ink-2 sm:inline-block">
        ⌘K
      </kbd>
    </button>
  )

  if (!voice) return bar

  return (
    <div className="relative flex w-full max-w-[760px] min-w-0">
      {bar}
      <button
        type="button"
        aria-label="Speak instead"
        data-testid="capture-bar-mic"
        onClick={() => {
          // Inside the tap, so Safari lets the level bars measure the microphone.
          primeVoiceAudio()
          openCapture(undefined, { listen: true })
        }}
        className="absolute top-1.5 right-1.5 inline-flex size-10 cursor-pointer items-center justify-center rounded-xl bg-indigo-soft text-indigo-text transition-opacity duration-150 ease-out hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
      >
        <Mic aria-hidden="true" className="size-5" strokeWidth={1.75} />
      </button>
    </div>
  )
}
