/**
 * Capture's test stand-ins (the fixed reader and transcriber), kept apart from `reader.ts` so the
 * signed-in layouts can ask whether voice is on without loading the AI SDK. Server-only.
 */

import type { ResolvedFeatures } from "@/lib/org-features"

/** The request header that asks for the fixed reader. Honoured only on a local stack (see `pickReader`). */
export const FIXED_READER_HEADER = "x-vantage-capture-test"
const FIXED_READER_VALUE = "fixed-reader"

function isLocalSupabase(): boolean {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!raw) return false
  try {
    const host = new URL(raw).hostname
    return host === "127.0.0.1" || host === "localhost"
  } catch {
    return false
  }
}

/**
 * Local browser tests only, when every one holds: not a production build, not
 * on Vercel, the database is the local stack, and the request asked for it.
 * The one rule for Capture's test stand-ins (the reader and the transcriber).
 */
export function allowsTestStandIn(testHeader: string | null): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    !process.env.VERCEL &&
    isLocalSupabase() &&
    testHeader === FIXED_READER_VALUE
  )
}

/**
 * Whether Capture may offer the microphone: v2 and `capture_voice` are on for the organisation,
 * and the server can transcribe (an OpenAI key, or the local test stand-in). The browser still
 * checks that it can record. Asked by the signed-in layouts (`lib/shell-session.ts`), which pass
 * the answer to the frame, so no server call is needed on page load.
 */
export function captureVoiceOn(features: ResolvedFeatures, testHeader: string | null): boolean {
  if (!features.experience_v2 || !features.capture_voice) return false
  if (process.env.OPENAI_API_KEY) return true
  return allowsTestStandIn(testHeader)
}
