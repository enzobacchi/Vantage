/**
 * Who turns a Capture recording into words: OpenAI Whisper, or (in local
 * browser tests only) a stand-in that returns the words the test sent.
 * Server-only: never import this from a client file.
 *
 * The audio, with any names spoken in it, goes to OpenAI: it cannot be hidden
 * the way typed names are. The words come back only to the person who spoke
 * them, and are then read like a typed note (names hidden before the model).
 * Nothing here logs the words or keeps the audio.
 */

import { allowsTestStandIn } from "./reader"

export type TranscribeInput = { audio: Blob; fileName: string; testTranscript: string | null }

/** Resolves to the words; throws `TranscribeError` on failure. */
export type Transcriber = (input: TranscribeInput) => Promise<string>

export class TranscribeError extends Error {
  constructor(readonly status: number | null) {
    super(status === null ? "transcription failed" : `transcription failed (${status})`)
    this.name = "TranscribeError"
  }
}

const WHISPER_URL = "https://api.openai.com/v1/audio/transcriptions"
const TIMEOUT_MS = 45_000
/** The longest words a test stand-in may hand back; the note itself is capped at 2,000. */
const MAX_TEST_WORDS = 4_000

export function whisperTranscriber(apiKey: string): Transcriber {
  return async ({ audio, fileName }) => {
    const form = new FormData()
    form.append("file", audio, fileName)
    form.append("model", "whisper-1")
    form.append("response_format", "json")
    // English, as Vantage is: more accurate on short clips than letting Whisper guess the language.
    form.append("language", "en")
    let res: Response
    try {
      res = await fetch(WHISPER_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch {
      throw new TranscribeError(null)
    }
    if (!res.ok) throw new TranscribeError(res.status)
    const body = (await res.json().catch(() => null)) as { text?: unknown } | null
    return typeof body?.text === "string" ? body.text : ""
  }
}

/** Local browser tests send the words to hand back in this header (read only under `allowsTestStandIn`). */
export const TEST_WORDS_HEADER = "x-vantage-capture-test-words"

/** Sent as the test words, makes the stand-in fail, so a test can check "Try again". */
export const TEST_FAIL_WORDS = "[fail]"

/** Local browser tests: the words the test sent, and no call to OpenAI. */
export function testTranscriber(): Transcriber {
  return async ({ testTranscript }) => {
    if (testTranscript === TEST_FAIL_WORDS) throw new TranscribeError(500)
    return (testTranscript ?? "").slice(0, MAX_TEST_WORDS)
  }
}

/** The stand-in only under `allowsTestStandIn`; anything else goes to Whisper (null without a key). */
export function pickTranscriber(opts: {
  testHeader: string | null
  apiKey: string | undefined
}): { transcriber: Transcriber; fixed: boolean } | null {
  if (allowsTestStandIn(opts.testHeader)) return { transcriber: testTranscriber(), fixed: true }
  if (!opts.apiKey) return null
  return { transcriber: whisperTranscriber(opts.apiKey), fixed: false }
}
