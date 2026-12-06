/**
 * Does the capture window send this text to "Ask Scout" or to "Log this"?
 * A sentence that ends with "?" or starts with a question word is a question.
 * "will" is left out on purpose: "Will call Dan" is a note.
 */

import { fold } from "./name-words"

const FIRST_WORDS = new Set([
  "who", "what", "when", "where", "which", "why", "how", "show", "list", "find",
  "is", "are", "did", "does", "do", "can", "could", "should", "would", "whose",
])
const FIRST_PAIRS = new Set(["give me", "tell me"])

export function isQuestion(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (t.endsWith("?")) return true
  const words = fold(t)
    .replace(/^[^\p{L}\p{N}]+/u, "")
    .split(/[^\p{L}\p{N}]+/u)
  const first = words[0] ?? ""
  if (FIRST_WORDS.has(first)) return true
  return FIRST_PAIRS.has(`${first} ${words[1] ?? ""}`)
}
