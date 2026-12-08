"use client"

import * as React from "react"

import { useAppShell } from "@/components/app-shell"

/**
 * Small, always-loaded pieces of Capture's voice, shared by the capture bar
 * (on every v2 page) and the capture window (loaded the first time it opens).
 */

/** The browser can record: a microphone API and a recorder. */
export function browserCanRecord(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  )
}

/** Whether the browser can record never changes during a visit. */
const noChange = () => () => {}

/**
 * Whether to show a microphone: the organisation has voice on (decided on the
 * server and passed by the layout, `captureVoiceOn`) and this browser can
 * record. False until the browser is known, so the server and first browser
 * render agree and nothing appears before it is real.
 */
export function useVoiceAvailable(): boolean {
  const { captureVoice } = useAppShell()
  const canRecord = React.useSyncExternalStore(noChange, browserCanRecord, () => false)
  return captureVoice && canRecord
}

type AudioContextCtor = typeof AudioContext

let primed: AudioContext | null = null

/**
 * Starts sound analysis inside a tap. Safari keeps an audio context made
 * outside a tap suspended, so the level bars would not move. Call this first
 * thing in a microphone button's click handler. Never throws.
 */
export function primeVoiceAudio(): void {
  try {
    const Ctor: AudioContextCtor | undefined =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext
    if (!Ctor) return
    if (!primed || primed.state === "closed") primed = new Ctor()
    void primed.resume().catch(() => {})
  } catch {
    primed = null
  }
}

/** The audio context primed by the last tap, if it is running. */
export function primedAudioContext(): AudioContext | null {
  return primed && primed.state === "running" ? primed : null
}
