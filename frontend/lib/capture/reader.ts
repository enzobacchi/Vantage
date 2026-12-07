/**
 * Who reads a Capture note: the model, or (in local browser tests only) a
 * fixed set of rules that needs no model. Server-only: never import this from
 * a client file.
 *
 * Both readers receive only what `buildSystemPrompt` / `buildUserPrompt` made:
 * the placeholdered note, today and the organisation's kinds.
 */

import { anthropic } from "@ai-sdk/anthropic"
import { generateObject } from "ai"

import { answerSchema } from "./prompt"
import type { ModelAnswer, ModelTouchpoint } from "./types"

export type ReaderInput = { system: string; prompt: string }
/** Throws on failure (a `NoObjectGeneratedError` when the model answered with an unusable object). */
export type Reader = (input: ReaderInput) => Promise<ModelAnswer>

const MODEL_ID = "claude-haiku-4-5-20251001"
const TIMEOUT_MS = 20_000
/** Up to MAX_CARDS touchpoints, each with an excerpt of the note: more room than a Reports question needs. */
const MAX_OUTPUT_TOKENS = 4096

/** The request header that asks for the fixed reader. Honoured only on a local stack (see `pickReader`). */
export const FIXED_READER_HEADER = "x-vantage-capture-test"
const FIXED_READER_VALUE = "fixed-reader"

export function modelReader(): Reader {
  return async ({ system, prompt }) => {
    const result = await generateObject({
      model: anthropic(MODEL_ID),
      schema: answerSchema,
      system,
      prompt,
      temperature: 0,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
      // As Reports: the JSON tool accepts the optional fields that native structured output refuses.
      providerOptions: { anthropic: { structuredOutputMode: "jsonTool" } },
    })
    return result.object
  }
}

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

/** The fixed reader under `allowsTestStandIn`; anything else reads with the model. */
export function pickReader(opts: { testHeader: string | null }): { reader: Reader; fixed: boolean } {
  const fixed = allowsTestStandIn(opts.testHeader)
  return fixed ? { reader: fixedReader(), fixed: true } : { reader: modelReader(), fixed: false }
}

// ── The fixed reader (browser tests) ─────────────────────────────────────────

const PERSON_TOKEN = /\[PERSON_\d+\]/g
const UNKNOWN_PERSON = /\b(?:with|called|visited|texted|emailed|met|saw)\s+([A-Z][a-z]+)\b/

/** Checked in this order; the first that appears in the sentence wins. */
const KIND_WORDS: [RegExp, string][] = [
  [/\b(?:coffee|lunch|breakfast|dinner|meal)\b/i, "coffee"],
  [/\b(?:call|called|phoned)\b/i, "call"],
  [/\b(?:text|texted)\b/i, "text"],
  [/\b(?:visit|visited)\b/i, "visit"],
  [/\b(?:email|emailed)\b/i, "email"],
  [/\b(?:met|meeting)\b/i, "meeting"],
]

const FOLLOW_UP_WORDS = /\b(?:follow up|call back|check in)\b/i
/** A sentence that is only a plan ("Plan to call [PERSON_1] tomorrow"). */
const PLAN_START = /^(?:plan to|planning to|going to|need to)\s+(\w+)/i
const NUMBER = "(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)"
const FOLLOW_UP_WHEN = new RegExp(
  `\\b(?:in ${NUMBER} (?:weeks?|days?)|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b`,
  "i",
)

const REMEMBER_AFTER = /\bremember\b\s*(?:that\b)?\s*[:,]?\s*([^,;]*)/i
const REMEMBER_FAMILY =
  /\b(?:her|his|their)\s+(?:dog|cat|son|daughter|husband|wife|mother|father)\b[^,;]*/i

function notePart(prompt: string): string {
  const start = prompt.indexOf("<<<")
  const end = prompt.lastIndexOf(">>>")
  if (start < 0 || end < start) return ""
  return prompt.slice(start + 3, end)
}

function rememberIn(sentence: string): string | null {
  const after = REMEMBER_AFTER.exec(sentence)
  if (after && after[1].trim()) return after[1].trim()
  const family = REMEMBER_FAMILY.exec(sentence)
  if (family && family[0].trim()) return family[0].trim()
  return null
}

function followUpIn(sentence: string): ModelTouchpoint["followUp"] {
  if (!FOLLOW_UP_WORDS.test(sentence)) return null
  const when = FOLLOW_UP_WHEN.exec(sentence)
  if (!when) return null
  return { what: "Follow up", phrase: when[0], date: null }
}

/** Deterministic rules standing in for the model in local browser tests. Never calls anything. */
export function fixedReader(): Reader {
  return async ({ prompt }) => {
    const note = notePart(prompt)
    const sentences = note
      .split(/[.!?\n]/)
      .map((s) => s.trim())
      .filter(Boolean)

    const touchpoints: ModelTouchpoint[] = []
    for (const sentence of sentences) {
      let people = [...new Set(sentence.match(PERSON_TOKEN) ?? [])]
      // Someone not in the list, as the model would report them: the capitalised word after a contact verb.
      if (people.length === 0) {
        const stranger = UNKNOWN_PERSON.exec(sentence)?.[1]
        if (!stranger) continue
        people = [stranger]
      }
      const plan = PLAN_START.exec(sentence)
      const planWhen = plan ? FOLLOW_UP_WHEN.exec(sentence) : null
      if (plan && planWhen) {
        const verb = plan[1].charAt(0).toUpperCase() + plan[1].slice(1).toLowerCase()
        touchpoints.push({
          people,
          kind: "note",
          happened: { phrase: null, date: null },
          words: sentence,
          remember: null,
          planOnly: true,
          followUp: { what: verb, phrase: planWhen[0], date: null },
        })
        continue
      }
      const kind = KIND_WORDS.find(([re]) => re.test(sentence))?.[1] ?? "note"
      touchpoints.push({
        people,
        kind,
        happened: { phrase: null, date: null },
        words: sentence,
        remember: rememberIn(sentence),
        planOnly: false,
        followUp: followUpIn(sentence),
      })
    }

    return {
      heardNothing: touchpoints.length === 0,
      giftMentioned: sentences.some((s) => s.includes("$")),
      touchpoints,
    }
  }
}
