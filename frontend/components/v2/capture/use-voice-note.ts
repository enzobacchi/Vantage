"use client"

import * as React from "react"

import {
  AUDIO_BITS_PER_SECOND,
  MAX_RECORDING_MS,
  MIN_RECORDING_MS,
  micProblemFor,
  pickRecordingType,
  type VoiceError,
} from "@/lib/capture/voice"

import { primedAudioContext } from "./voice-support"

/**
 * Capture's recorder: speak, stop, then the words. The recording stays in
 * this hook (never stored anywhere else) until it becomes words, so a failed
 * transcription can be tried again without speaking again.
 */

export type VoicePhase =
  | { name: "idle" }
  | { name: "starting" }
  | { name: "listening" }
  | { name: "writing"; stoppedAtLimit: boolean }
  | { name: "landed" }
  | { name: "error"; error: VoiceError; canRetry: boolean }

const BAR_COUNT = 7
const LEVEL_EVERY_MS = 80
const TICK_MS = 250
const ENDPOINT = "/api/capture/transcribe"

type Recording = { blob: Blob; seconds: number }

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
}

async function errorFromResponse(res: Response): Promise<{ error: VoiceError; canRetry: boolean }> {
  if (res.status === 429) {
    const body = (await res.json().catch(() => null)) as { retryAfter?: unknown } | null
    const header = Number(res.headers.get("Retry-After"))
    const fromBody = typeof body?.retryAfter === "number" ? body.retryAfter : NaN
    const seconds = Number.isFinite(fromBody) ? fromBody : Number.isFinite(header) ? header : 60
    return { error: { kind: "rate_limited", retryAfterSeconds: Math.max(1, Math.ceil(seconds)) }, canRetry: false }
  }
  if (res.status === 401 || res.status === 403 || res.status === 503) {
    return { error: { kind: "disabled" }, canRetry: false }
  }
  return { error: { kind: "failed" }, canRetry: true }
}

export function useVoiceNote(onWords: (words: string) => void) {
  const [phase, setPhase] = React.useState<VoicePhase>({ name: "idle" })
  const [elapsedMs, setElapsedMs] = React.useState(0)
  const [levels, setLevels] = React.useState<number[]>(() => Array(BAR_COUNT).fill(0))

  const onWordsRef = React.useRef(onWords)
  React.useEffect(() => {
    onWordsRef.current = onWords
  })

  const recorderRef = React.useRef<MediaRecorder | null>(null)
  const streamRef = React.useRef<MediaStream | null>(null)
  const chunksRef = React.useRef<Blob[]>([])
  const startedAtRef = React.useRef(0)
  const tickRef = React.useRef<ReturnType<typeof setInterval> | null>(null)
  const limitRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const frameRef = React.useRef<number | null>(null)
  const sourceRef = React.useRef<MediaStreamAudioSourceNode | null>(null)
  /** What to do when the recorder has stopped: write it down, or throw it away. */
  const onStopRef = React.useRef<"write" | "discard">("write")
  const stoppedAtLimitRef = React.useRef(false)
  const keptRef = React.useRef<Recording | null>(null)
  const uploadSeq = React.useRef(0)
  const mounted = React.useRef(true)

  /** Turns the microphone off (the browser's mic light goes out) and stops timers and the level loop. */
  const release = React.useCallback(() => {
    if (tickRef.current) clearInterval(tickRef.current)
    if (limitRef.current) clearTimeout(limitRef.current)
    tickRef.current = null
    limitRef.current = null
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
    try {
      sourceRef.current?.disconnect()
    } catch {
      /* already disconnected */
    }
    sourceRef.current = null
    for (const track of streamRef.current?.getTracks() ?? []) track.stop()
    streamRef.current = null
  }, [])

  React.useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      onStopRef.current = "discard"
      const rec = recorderRef.current
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop()
        } catch {
          /* gone */
        }
      }
      release()
      keptRef.current = null
    }
  }, [release])

  const upload = React.useCallback(async (recording: Recording) => {
    const seq = ++uploadSeq.current
    const form = new FormData()
    const type = recording.blob.type || "audio/webm"
    const ext = type.includes("mp4") ? "mp4" : type.includes("ogg") ? "ogg" : type.includes("mpeg") ? "mp3" : "webm"
    form.append("audio", new File([recording.blob], `voice-note.${ext}`, { type }))
    form.append("duration", String(Math.round(recording.seconds)))
    let res: Response
    try {
      res = await fetch(ENDPOINT, { method: "POST", body: form })
    } catch {
      if (mounted.current && seq === uploadSeq.current) setPhase({ name: "error", error: { kind: "failed" }, canRetry: true })
      return
    }
    if (!mounted.current || seq !== uploadSeq.current) return
    if (!res.ok) {
      const { error, canRetry } = await errorFromResponse(res)
      if (mounted.current && seq === uploadSeq.current) setPhase({ name: "error", error, canRetry })
      return
    }
    const body = (await res.json().catch(() => null)) as { text?: unknown } | null
    if (!mounted.current || seq !== uploadSeq.current) return
    const text = typeof body?.text === "string" ? body.text.trim() : ""
    if (text === "") {
      setPhase({ name: "error", error: { kind: "nothing_heard" }, canRetry: false })
      return
    }
    keptRef.current = null
    setPhase({ name: "landed" })
    onWordsRef.current(text)
  }, [])

  const measureLevels = React.useCallback((stream: MediaStream) => {
    if (reducedMotion()) return
    const ctx = primedAudioContext()
    if (!ctx) return
    try {
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      source.connect(analyser)
      sourceRef.current = source
      const data = new Uint8Array(analyser.fftSize)
      let last = 0
      const loop = (now: number) => {
        frameRef.current = requestAnimationFrame(loop)
        if (now - last < LEVEL_EVERY_MS) return
        last = now
        analyser.getByteTimeDomainData(data)
        let sum = 0
        for (const v of data) {
          const x = (v - 128) / 128
          sum += x * x
        }
        // Speech sits around 0.02–0.2 RMS; scale so normal talking fills most of the bar.
        const level = Math.min(1, Math.sqrt(sum / data.length) * 5)
        setLevels((prev) => [...prev.slice(1), level])
      }
      frameRef.current = requestAnimationFrame(loop)
    } catch {
      /* the bars stay still; the words and timer still say what is happening */
    }
  }, [])

  const start = React.useCallback(async () => {
    if (phase.name === "starting" || phase.name === "listening" || phase.name === "writing") return
    uploadSeq.current += 1
    keptRef.current = null
    setPhase({ name: "starting" })
    setElapsedMs(0)
    setLevels(Array(BAR_COUNT).fill(0))

    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (e) {
      if (mounted.current) {
        const name = e instanceof DOMException || e instanceof Error ? e.name : undefined
        setPhase({ name: "error", error: { kind: micProblemFor(name) }, canRetry: false })
      }
      return
    }
    if (!mounted.current) {
      for (const t of stream.getTracks()) t.stop()
      return
    }

    const mimeType = pickRecordingType((t) => MediaRecorder.isTypeSupported(t))
    let recorder: MediaRecorder
    try {
      const options: MediaRecorderOptions = { audioBitsPerSecond: AUDIO_BITS_PER_SECOND }
      if (mimeType) options.mimeType = mimeType
      recorder = new MediaRecorder(stream, options)
    } catch {
      for (const t of stream.getTracks()) t.stop()
      setPhase({ name: "error", error: { kind: "failed_start" }, canRetry: false })
      return
    }

    chunksRef.current = []
    onStopRef.current = "write"
    stoppedAtLimitRef.current = false
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data)
    }
    recorder.onstop = () => {
      const ms = Date.now() - startedAtRef.current
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType || "audio/webm" })
      chunksRef.current = []
      recorderRef.current = null
      release()
      if (!mounted.current || onStopRef.current === "discard") {
        if (mounted.current) setPhase({ name: "idle" })
        return
      }
      if (ms < MIN_RECORDING_MS || blob.size === 0) {
        setPhase({ name: "error", error: { kind: "too_short" }, canRetry: false })
        return
      }
      const recording = { blob, seconds: ms / 1000 }
      keptRef.current = recording
      setPhase({ name: "writing", stoppedAtLimit: stoppedAtLimitRef.current })
      void upload(recording)
    }

    streamRef.current = stream
    recorderRef.current = recorder
    startedAtRef.current = Date.now()
    try {
      recorder.start()
    } catch {
      release()
      recorderRef.current = null
      setPhase({ name: "error", error: { kind: "failed_start" }, canRetry: false })
      return
    }
    setPhase({ name: "listening" })
    measureLevels(stream)
    tickRef.current = setInterval(() => setElapsedMs(Date.now() - startedAtRef.current), TICK_MS)
    limitRef.current = setTimeout(() => {
      stoppedAtLimitRef.current = true
      if (recorderRef.current?.state === "recording") recorderRef.current.stop()
    }, MAX_RECORDING_MS)
  }, [phase.name, measureLevels, release, upload])

  /** Stop listening and write down what was said. The microphone goes off at once. */
  const stop = React.useCallback(() => {
    const rec = recorderRef.current
    if (!rec || rec.state === "inactive") return
    onStopRef.current = "write"
    rec.stop()
  }, [])

  /** Stop listening and keep nothing. */
  const cancel = React.useCallback(() => {
    const rec = recorderRef.current
    keptRef.current = null
    if (rec && rec.state !== "inactive") {
      onStopRef.current = "discard"
      rec.stop()
    } else {
      uploadSeq.current += 1
      setPhase({ name: "idle" })
    }
  }, [])

  /** Send the kept recording again. */
  const retry = React.useCallback(() => {
    const kept = keptRef.current
    if (!kept) return
    setPhase({ name: "writing", stoppedAtLimit: false })
    void upload(kept)
  }, [upload])

  /** Forget a status line ("Check the words…", an error) once the note moves on. */
  const settle = React.useCallback(() => {
    setPhase((p) => (p.name === "landed" || (p.name === "error" && !p.canRetry) ? { name: "idle" } : p))
  }, [])

  return { phase, elapsedMs, levels, start, stop, cancel, retry, settle }
}
