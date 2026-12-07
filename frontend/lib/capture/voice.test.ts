import { describe, expect, it } from "vitest"

import {
  MAX_RECORDING_MS,
  MAX_UPLOAD_BYTES,
  appendTranscript,
  checkUpload,
  fileNameFor,
  micProblemFor,
  pickRecordingType,
  sniffAudio,
  timerWords,
  voiceErrorWords,
} from "./voice"

const bytes = (...xs: number[]) => new Uint8Array(xs)
const ascii = (s: string) => Array.from(s).map((c) => c.charCodeAt(0))

const WEBM = bytes(0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00)
const MP4 = bytes(0x00, 0x00, 0x00, 0x1c, ...ascii("ftypM4A "))
const OGG = bytes(...ascii("OggS"), 0x00, 0x02)
const WAV = bytes(...ascii("RIFF"), 0x24, 0x08, 0x00, 0x00, ...ascii("WAVE"))
const MP3_ID3 = bytes(...ascii("ID3"), 0x04, 0x00)
const MP3_FRAME = bytes(0xff, 0xfb, 0x90, 0x64)
const TEXT = bytes(...ascii("hello, this is not audio"))

describe("pickRecordingType", () => {
  it("takes the first type the browser can record", () => {
    expect(pickRecordingType((t) => t === "audio/webm;codecs=opus")).toBe("audio/webm;codecs=opus")
    expect(pickRecordingType((t) => t === "audio/mp4")).toBe("audio/mp4")
  })
  it("answers empty when nothing on the list is supported", () => {
    expect(pickRecordingType(() => false)).toBe("")
  })
})

describe("fileNameFor", () => {
  it("names the file by what it is", () => {
    expect(fileNameFor("webm")).toBe("voice-note.webm")
    expect(fileNameFor("mp4")).toBe("voice-note.mp4")
    expect(fileNameFor("mp3")).toBe("voice-note.mp3")
  })
})

describe("sniffAudio", () => {
  it("recognises each allowed kind by its first bytes", () => {
    expect(sniffAudio(WEBM)).toBe("webm")
    expect(sniffAudio(MP4)).toBe("mp4")
    expect(sniffAudio(OGG)).toBe("ogg")
    expect(sniffAudio(WAV)).toBe("wav")
    expect(sniffAudio(MP3_ID3)).toBe("mp3")
    expect(sniffAudio(MP3_FRAME)).toBe("mp3")
  })
  it("refuses anything else", () => {
    expect(sniffAudio(TEXT)).toBeNull()
    expect(sniffAudio(bytes())).toBeNull()
    expect(sniffAudio(bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("AVI ")))).toBeNull()
  })
  it("does not take an AAC (ADTS) frame for MP3", () => {
    expect(sniffAudio(bytes(0xff, 0xf1, 0x50, 0x80))).toBeNull()
    expect(sniffAudio(bytes(0xff, 0xf9, 0x50, 0x80))).toBeNull()
  })
  it("refuses heads too short to judge", () => {
    expect(sniffAudio(bytes(0xff))).toBeNull()
    expect(sniffAudio(bytes(0x1a, 0x45))).toBeNull()
    expect(sniffAudio(bytes(0, 0, 0, 0, 0x66, 0x74))).toBeNull()
  })
})

describe("checkUpload", () => {
  const ok = { type: "audio/webm;codecs=opus", size: 40_000, head: WEBM, reportedSeconds: 12 }

  it("accepts a normal recording and says what it is", () => {
    expect(checkUpload(ok)).toEqual({ ok: true, kind: "webm" })
    expect(checkUpload({ ...ok, type: "audio/mp4", head: MP4 })).toEqual({ ok: true, kind: "mp4" })
  })
  it("refuses an empty file", () => {
    expect(checkUpload({ ...ok, size: 0 })).toEqual({ ok: false, reason: "empty" })
  })
  it("refuses one byte over the limit", () => {
    expect(checkUpload({ ...ok, size: MAX_UPLOAD_BYTES })).toMatchObject({ ok: true })
    expect(checkUpload({ ...ok, size: MAX_UPLOAD_BYTES + 1 })).toEqual({ ok: false, reason: "too_big" })
  })
  it("refuses a text file renamed as audio", () => {
    expect(checkUpload({ ...ok, head: TEXT })).toEqual({ ok: false, reason: "bad_type" })
  })
  it("refuses a type that is not audio, whatever the bytes", () => {
    expect(checkUpload({ ...ok, type: "text/plain" })).toEqual({ ok: false, reason: "bad_type" })
    expect(checkUpload({ ...ok, type: "" })).toEqual({ ok: false, reason: "bad_type" })
  })
  it("refuses a reported length over 130 seconds", () => {
    expect(checkUpload({ ...ok, reportedSeconds: 130 })).toMatchObject({ ok: true })
    expect(checkUpload({ ...ok, reportedSeconds: 131 })).toEqual({ ok: false, reason: "too_long" })
  })
  it("needs a reported length above zero", () => {
    expect(checkUpload({ ...ok, reportedSeconds: null })).toEqual({ ok: false, reason: "no_duration" })
    expect(checkUpload({ ...ok, reportedSeconds: 0 })).toEqual({ ok: false, reason: "no_duration" })
    expect(checkUpload({ ...ok, reportedSeconds: Number.NaN })).toEqual({ ok: false, reason: "no_duration" })
  })
  it("reads the type with its parameters, in any case", () => {
    expect(checkUpload({ ...ok, type: " Audio/WebM ; codecs=opus" })).toMatchObject({ ok: true })
  })
  it("no longer takes AAC", () => {
    expect(checkUpload({ ...ok, type: "audio/aac", head: bytes(0xff, 0xf1, 0x50, 0x80) })).toEqual({ ok: false, reason: "bad_type" })
  })
})

describe("appendTranscript", () => {
  it("fills an empty note", () => {
    expect(appendTranscript("", "Coffee with Vanessa.")).toBe("Coffee with Vanessa.")
    expect(appendTranscript("   \n", "Coffee with Vanessa.")).toBe("Coffee with Vanessa.")
  })
  it("adds after what is there, on a new line", () => {
    expect(appendTranscript("Called Ruth.", "Coffee with Vanessa.")).toBe("Called Ruth.\nCoffee with Vanessa.")
    expect(appendTranscript("Called Ruth", "coffee with Vanessa")).toBe("Called Ruth\ncoffee with Vanessa")
    expect(appendTranscript("Called Ruth.  \n\n", " Coffee. ")).toBe("Called Ruth.\nCoffee.")
  })
  it("leaves the note alone when nothing was said", () => {
    expect(appendTranscript("Called Ruth.", "   ")).toBe("Called Ruth.")
  })
})

describe("timerWords", () => {
  it("counts up with the limit beside it", () => {
    expect(timerWords(0)).toBe("0:00 · stops at 2:00")
    expect(timerWords(12_400)).toBe("0:12 · stops at 2:00")
    expect(timerWords(65_000)).toBe("1:05 · stops at 2:00")
  })
  it("counts down in the last fifteen seconds", () => {
    expect(timerWords(MAX_RECORDING_MS - 15_000)).toBe("Stops in 0:15")
    expect(timerWords(MAX_RECORDING_MS - 1_200)).toBe("Stops in 0:02")
    expect(timerWords(MAX_RECORDING_MS + 500)).toBe("Stops in 0:00")
  })
})

describe("micProblemFor", () => {
  it("maps each browser error to what it means", () => {
    expect(micProblemFor("NotAllowedError")).toBe("not_allowed")
    expect(micProblemFor("SecurityError")).toBe("not_allowed")
    expect(micProblemFor("NotFoundError")).toBe("no_device")
    expect(micProblemFor("OverconstrainedError")).toBe("no_device")
    expect(micProblemFor("NotReadableError")).toBe("busy")
    expect(micProblemFor("AbortError")).toBe("busy")
    expect(micProblemFor("Whatever")).toBe("failed_start")
    expect(micProblemFor(undefined)).toBe("failed_start")
  })
})

describe("voiceErrorWords", () => {
  it("has a sentence for every problem, with the real wait when too fast", () => {
    expect(voiceErrorWords({ kind: "not_allowed" })).toMatch(/Allow it in your browser's site settings/)
    expect(voiceErrorWords({ kind: "no_device" })).toBe("No microphone found.")
    expect(voiceErrorWords({ kind: "busy" })).toBe("Your microphone is in use by another app.")
    expect(voiceErrorWords({ kind: "failed_start" })).toBe("The microphone couldn't start. Try again.")
    expect(voiceErrorWords({ kind: "too_short" })).toBe("That was too short to hear.")
    expect(voiceErrorWords({ kind: "nothing_heard" })).toBe("I didn't catch anything.")
    expect(voiceErrorWords({ kind: "failed" })).toBe("Couldn't turn that into words.")
    expect(voiceErrorWords({ kind: "disabled" })).toBe("Voice isn't available right now. You can type it instead.")
    expect(voiceErrorWords({ kind: "rate_limited", retryAfterSeconds: 30 })).toBe(
      "That's a lot of recording in a minute. Try again in 30 seconds."
    )
    expect(voiceErrorWords({ kind: "rate_limited", retryAfterSeconds: 1 })).toBe(
      "That's a lot of recording in a minute. Try again in 1 second."
    )
  })
})
