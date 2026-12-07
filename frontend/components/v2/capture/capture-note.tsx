"use client"

import * as React from "react"

import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { MAX_NOTE_CHARS } from "@/lib/capture/types"

/** The count shows only once the note is getting long. */
const COUNT_FROM = 1600
const LINE_PX = 24
const MIN_LINES = 3
const MAX_LINES = 8
const VERTICAL_PADDING_PX = 24

interface CaptureNoteProps {
  value: string
  onChange: (value: string) => void
  onRead: () => void
  reading: boolean
  /** Cards exist, so Read it again is secondary and Save is the filled button. */
  hasCards: boolean
  /** The note was edited after the last read. */
  stale: boolean
  textareaRef: React.RefObject<HTMLTextAreaElement | null>
  /** Voice is on: the placeholder says so. */
  voiceOn?: boolean
  /** Listening or writing down what was said: Read it waits for the words. */
  voiceBusy?: boolean
}

const n = (x: number) => x.toLocaleString("en-US")

export function CaptureNote({
  value,
  onChange,
  onRead,
  reading,
  hasCards,
  stale,
  textareaRef,
  voiceOn = false,
  voiceBusy = false,
}: CaptureNoteProps) {
  const length = value.length
  const tooLong = length > MAX_NOTE_CHARS
  const empty = value.trim() === ""
  const canRead = !reading && !voiceBusy && !empty && !tooLong

  // Three lines to start, growing to eight, then it scrolls.
  React.useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = "auto"
    const min = MIN_LINES * LINE_PX + VERTICAL_PADDING_PX
    const max = MAX_LINES * LINE_PX + VERTICAL_PADDING_PX
    el.style.height = `${Math.min(Math.max(el.scrollHeight, min), max)}px`
  }, [value, textareaRef])

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.nativeEvent.isComposing) return
    e.preventDefault()
    if (canRead) onRead()
  }

  const countId = React.useId()
  const primary = !hasCards
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor="capture-note" className="font-semibold text-ink">
        What happened today
      </label>
      <textarea
        id="capture-note"
        ref={textareaRef}
        data-testid="capture-note"
        rows={MIN_LINES}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        aria-invalid={tooLong ? true : undefined}
        aria-describedby={length > COUNT_FROM ? countId : undefined}
        placeholder={
          voiceOn ? "Say or type what happened…" : "Coffee with Vanessa. She's thinking about year-end. Remember her dog is sick."
        }
        className="block w-full resize-none overflow-y-auto rounded-xl border border-border-strong bg-background px-3 py-3 text-base leading-6 text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
      />
      {length > COUNT_FROM && (
        <p id={countId} data-testid="capture-count" aria-live="polite" className={`m-0 text-base ${tooLong ? "font-semibold text-red" : "text-ink-2"}`}>
          {n(length)} of {n(MAX_NOTE_CHARS)}
          {tooLong && <span> · Notes can be up to {n(MAX_NOTE_CHARS)} characters. Split it in two.</span>}
        </p>
      )}
      {stale && hasCards && !reading && (
        <p role="status" className="m-0 text-base text-ink-2">
          You changed the note. Read it again to update the cards.
        </p>
      )}
      <div>
        <button
          type="button"
          data-testid="capture-read"
          onClick={onRead}
          disabled={!canRead}
          className={primary ? BTN_PRIMARY : BTN_SECONDARY}
        >
          {reading ? "Reading…" : hasCards ? "Read it again" : "Read it"}
        </button>
      </div>
    </div>
  )
}
