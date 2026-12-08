/**
 * Voice in Capture: the rules shared by the recorder in the browser and the
 * transcription route on the server. Pure: no browser or server APIs.
 *
 * Speak, stop, then see the words. A recording becomes words in the note and
 * nothing else; the words then take exactly the typed path (Read it).
 */

/** A recording stops by itself at two minutes. */
export const MAX_RECORDING_MS = 120_000
/** Shorter than this is not sent: Whisper invents words ("Thank you.") on near-silence. */
export const MIN_RECORDING_MS = 1_000
/** The timer counts down for the last fifteen seconds. */
export const COUNTDOWN_FROM_MS = 15_000
/** A hint to the recorder. Two minutes at 32 kbps is under 0.5 MB; Safari may ignore it (~2 MB). */
export const AUDIO_BITS_PER_SECOND = 32_000
/** Under Vercel's 4.5 MB request limit, with room for the form around the file. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024
/** The length the browser reports, with a little slack over the two-minute stop. */
export const MAX_REPORTED_SECONDS = 130

/** In order of preference: Chrome and Firefox record WebM/Opus, Safari records MP4/AAC. */
const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/mpeg"]

export function pickRecordingType(isSupported: (type: string) => boolean): string {
  for (const t of RECORDING_TYPES) if (isSupported(t)) return t
  return ""
}

export type AudioKind = "webm" | "mp4" | "ogg" | "wav" | "mp3"

/** The file name sent on to the transcription service, which goes by the extension. */
export function fileNameFor(kind: AudioKind): string {
  return `voice-note.${kind}`
}

function startsWith(head: Uint8Array, at: number, sig: readonly number[]): boolean {
  if (head.length < at + sig.length) return false
  return sig.every((b, i) => head[at + i] === b)
}

const ascii = (s: string) => Array.from(s).map((c) => c.charCodeAt(0))

/** What a file is, judged by its first bytes, or null when it is not audio we accept. */
export function sniffAudio(head: Uint8Array): AudioKind | null {
  if (startsWith(head, 0, [0x1a, 0x45, 0xdf, 0xa3])) return "webm"
  if (startsWith(head, 4, ascii("ftyp"))) return "mp4"
  if (startsWith(head, 0, ascii("OggS"))) return "ogg"
  if (startsWith(head, 0, ascii("RIFF")) && startsWith(head, 8, ascii("WAVE"))) return "wav"
  if (startsWith(head, 0, ascii("ID3"))) return "mp3"
  // An MPEG audio frame: 11 sync bits, then a layer that is not 00 (00 is AAC in an ADTS frame, which we do not take).
  if (head.length >= 2 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0) return "mp3"
  return null
}

const ALLOWED_TYPES = new Set([
  "audio/webm",
  "video/webm",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/ogg",
  "audio/wav",
  "audio/wave",
  "audio/x-wav",
  "audio/mpeg",
  "audio/mp3",
])

export type UploadCheck =
  | { ok: true; kind: AudioKind }
  | { ok: false; reason: "empty" | "too_big" | "bad_type" | "too_long" | "no_duration" }

/**
 * The checks on an uploaded recording. The declared type and the first bytes must both say audio
 * (an MP4 or WebM container may also hold video; Whisper reads its sound, and the size cap bounds it).
 * The length is the browser's own measure and must be given; the size cap is the hard limit.
 */
export function checkUpload(input: {
  type: string
  size: number
  head: Uint8Array
  reportedSeconds: number | null
}): UploadCheck {
  if (input.size <= 0) return { ok: false, reason: "empty" }
  if (input.size > MAX_UPLOAD_BYTES) return { ok: false, reason: "too_big" }
  const base = input.type.split(";")[0].trim().toLowerCase()
  if (!ALLOWED_TYPES.has(base)) return { ok: false, reason: "bad_type" }
  const kind = sniffAudio(input.head)
  if (!kind) return { ok: false, reason: "bad_type" }
  if (input.reportedSeconds === null || !(input.reportedSeconds > 0)) return { ok: false, reason: "no_duration" }
  if (input.reportedSeconds > MAX_REPORTED_SECONDS) return { ok: false, reason: "too_long" }
  return { ok: true, kind }
}

/** Spoken words go after anything already in the note, on a new line; they never replace it. */
export function appendTranscript(note: string, words: string): string {
  const said = words.trim()
  if (said === "") return note
  const before = note.replace(/\s+$/, "")
  return before === "" ? said : `${before}\n${said}`
}

function clock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
}

/** "0:12 · stops at 2:00", then "Stops in 0:15" for the last fifteen seconds. */
export function timerWords(elapsedMs: number): string {
  const remaining = MAX_RECORDING_MS - elapsedMs
  if (remaining <= COUNTDOWN_FROM_MS) return `Stops in ${clock(remaining)}`
  return `${clock(Math.floor(elapsedMs / 1000) * 1000)} · stops at ${clock(MAX_RECORDING_MS)}`
}

export type MicProblem = "not_allowed" | "no_device" | "busy" | "failed_start"

/** What a `getUserMedia` / `MediaRecorder` error means, by its DOMException name. */
export function micProblemFor(errorName: string | undefined): MicProblem {
  switch (errorName) {
    case "NotAllowedError":
    case "SecurityError":
      return "not_allowed"
    case "NotFoundError":
    case "OverconstrainedError":
      return "no_device"
    case "NotReadableError":
    case "AbortError":
      return "busy"
    default:
      return "failed_start"
  }
}

export type VoiceError =
  | { kind: MicProblem }
  | { kind: "too_short" | "nothing_heard" | "failed" | "disabled" }
  | { kind: "rate_limited"; retryAfterSeconds: number }

/** Every error sentence the voice row can show. */
export function voiceErrorWords(e: VoiceError): string {
  switch (e.kind) {
    case "not_allowed":
      return "Vantage can't use your microphone. Allow it in your browser's site settings, then press the microphone again."
    case "no_device":
      return "No microphone found."
    case "busy":
      return "Your microphone is in use by another app."
    case "failed_start":
      return "The microphone couldn't start. Try again."
    case "too_short":
      return "That was too short to hear."
    case "nothing_heard":
      return "I didn't catch anything."
    case "failed":
      return "Couldn't turn that into words."
    case "disabled":
      return "Voice isn't available right now. You can type it instead."
    case "rate_limited": {
      const n = e.retryAfterSeconds
      return `That's a lot of recording in a minute. Try again in ${n} second${n === 1 ? "" : "s"}.`
    }
  }
}
