import { NextResponse } from "next/server"

import { requireUserOrg } from "@/lib/auth"
import { FIXED_READER_HEADER } from "@/lib/capture/reader"
import { TEST_WORDS_HEADER, pickTranscriber, TranscribeError } from "@/lib/capture/transcriber"
import { CAPTURE_VOICE_METRIC, countCaptureUse } from "@/lib/capture/usage"
import { MAX_UPLOAD_BYTES, checkUpload, fileNameFor } from "@/lib/capture/voice"
import { getOrgFeatures } from "@/lib/org-features"
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Capture: one recording in, its words back to the person who
 * spoke them. The words then go into the note like typed text; nothing is read
 * or saved here.
 *
 * Organisation and user from the session only. Refused unless the
 * organisation has both `experience_v2` and `capture_voice`. Reads nothing
 * else and writes only the usage counter for the session's organisation.
 * Never logs the words or the audio, and never passes the transcription
 * service's error text to the browser.
 *
 * Not `/api/transcribe`: that route hands back words with names swapped for
 * placeholders (for a model, not a person) and is left as it is.
 */

export const runtime = "nodejs"
export const maxDuration = 60

const LOG = "[capture-v2 voice]"
const RECORDINGS_PER_MINUTE = 10
/** Room for the form around the file. */
const MAX_BODY_BYTES = MAX_UPLOAD_BYTES + 64 * 1024

function refuse(status: number, error: string) {
  return NextResponse.json({ error }, { status })
}

export async function POST(request: Request) {
  const auth = await requireUserOrg()
  if (!auth.ok) return auth.response
  const { orgId, userId } = auth

  const admin = createAdminClient()
  // A failed lookup reads as the registry defaults, so both switches count as off.
  const features = await getOrgFeatures(orgId, admin)
  if (!features.experience_v2 || !features.capture_voice) return refuse(403, "disabled")

  const picked = pickTranscriber({
    testHeader: request.headers.get(FIXED_READER_HEADER),
    apiKey: process.env.OPENAI_API_KEY,
  })
  if (!picked) return refuse(503, "disabled")

  // The test stand-in is not speed-limited, so a browser test can record several times in a minute.
  if (!picked.fixed) {
    const rl = await checkRateLimit(`capture-voice:${userId}`, RECORDINGS_PER_MINUTE, 60_000)
    if (rl.limited) return rateLimitResponse(rl.retryAfterMs)
  }

  // The size is known before the body is read: a request that does not say how big it is is refused.
  const lengthHeader = request.headers.get("content-length")
  const declared = lengthHeader === null || lengthHeader.trim() === "" ? NaN : Number(lengthHeader)
  if (!Number.isFinite(declared) || declared < 0) return refuse(411, "length_required")
  if (declared > MAX_BODY_BYTES) return refuse(413, "too_big")

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return refuse(400, "invalid")
  }
  const file = form.get("audio")
  if (!(file instanceof Blob)) return refuse(400, "invalid")

  const durationRaw = form.get("duration")
  const reported = typeof durationRaw === "string" && durationRaw.trim() !== "" ? Number(durationRaw) : null
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer())
  const check = checkUpload({
    type: file.type,
    size: file.size,
    head,
    reportedSeconds: reported !== null && Number.isFinite(reported) ? reported : null,
  })
  if (!check.ok) {
    return refuse(check.reason === "too_big" || check.reason === "too_long" ? 413 : 400, check.reason)
  }

  const testWords = picked.fixed ? request.headers.get(TEST_WORDS_HEADER) : null
  let text: string
  try {
    text = await picked.transcriber({
      audio: file,
      fileName: fileNameFor(check.kind),
      testTranscript: testWords,
    })
  } catch (e) {
    const status = e instanceof TranscribeError ? e.status : null
    console.error(`${LOG} transcription failed`, { status })
    return refuse(502, "failed")
  }

  await countCaptureUse(admin, orgId, CAPTURE_VOICE_METRIC)
  return NextResponse.json({ text: text.trim() })
}
