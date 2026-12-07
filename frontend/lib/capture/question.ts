/**
 * Does the capture window send this text to "Ask Scout" or to "Log this"?
 * Text that ends with "?" is a question. Without one, only a word that can only
 * start a question or a request (who, what, show, give me...) makes it a question.
 * Words that often start a note are left out on purpose: "Did coffee with Ruth",
 * "Is giving in March", "Can't make Friday", "When I saw Dan", "Will call Sue".
 * Both rows are always offered, so a question typed without "?" is one press away.
 */

import { fold } from "./name-words"

const FIRST_WORDS = new Set([
  "who", "what", "where", "which", "why", "how", "whose", "show", "list", "find",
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
