"use client"

import { Mic, Square } from "lucide-react"

import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { timerWords, voiceErrorWords } from "@/lib/capture/voice"

import type { useVoiceNote } from "./use-voice-note"
import { primeVoiceAudio } from "./voice-support"

type Voice = ReturnType<typeof useVoiceNote>

function statusWords(voice: Voice): string {
  const p = voice.phase
  switch (p.name) {
    case "idle":
      return "Speak, then tap to stop"
    case "starting":
      return "Starting the microphone…"
    case "listening":
      return "Listening… tap to stop"
    case "writing":
      return p.stoppedAtLimit ? "Stopped at two minutes. Writing down what you said…" : "Writing down what you said…"
    case "landed":
      return "Check the words, then Read it."
    case "error":
      return voiceErrorWords(p.error)
  }
}

/** The microphone row above the note in the capture window. */
export function VoiceControl({ voice }: { voice: Voice }) {
  const p = voice.phase
  const listening = p.name === "listening"
  const busy = p.name === "starting" || p.name === "writing"
  const isError = p.name === "error"

  function onMic() {
    if (listening) {
      voice.stop()
      return
    }
    // Inside the tap, so Safari lets the level bars measure the microphone.
    primeVoiceAudio()
    void voice.start()
  }

  return (
    <div className="flex min-w-0 items-center gap-4" data-testid="capture-voice">
      <button
        type="button"
        onClick={onMic}
        disabled={busy}
        aria-pressed={listening}
        aria-label={listening ? "Stop and write it down" : "Start speaking"}
        data-testid="capture-mic"
        className="inline-flex size-14 shrink-0 cursor-pointer items-center justify-center rounded-full bg-indigo-soft text-indigo-text transition-opacity duration-150 ease-out hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none"
      >
        {listening ? (
          <Square aria-hidden="true" className="size-5 fill-current" strokeWidth={1.75} />
        ) : (
          <Mic aria-hidden="true" className="size-6" strokeWidth={1.75} />
        )}
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p
          role="status"
          aria-live="polite"
          data-testid="capture-voice-status"
          className={`m-0 min-w-0 break-words font-semibold ${isError ? "text-red" : "text-ink"}`}
        >
          {statusWords(voice)}
        </p>

        {listening && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span aria-hidden="true" className="flex h-6 items-center gap-1">
              {voice.levels.map((level, i) => (
                <span
                  key={i}
                  className="h-6 w-1 origin-center rounded-full bg-indigo transition-transform duration-75 ease-out motion-reduce:transition-none"
                  style={{ transform: `scaleY(${0.3 + level * 0.7})` }}
                />
              ))}
            </span>
            <span data-testid="capture-voice-timer" className="text-base text-ink-2 tabular-nums">
              {timerWords(voice.elapsedMs)}
            </span>
            <button type="button" onClick={voice.cancel} data-testid="capture-voice-cancel" className={BTN_TEXT}>
              Cancel
            </button>
          </div>
        )}

        {isError && p.canRetry && (
          <div>
            <button type="button" onClick={voice.retry} data-testid="capture-voice-retry" className={BTN_TEXT}>
              Try again
            </button>
          </div>
        )}
      </div>

      <p className="m-0 hidden max-w-[220px] shrink-0 text-right text-base text-ink-2 md:block">
        Typed or spoken, the same thing happens.
      </p>
    </div>
  )
}
