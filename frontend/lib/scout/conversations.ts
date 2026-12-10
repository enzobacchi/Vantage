/**
 * The rules for Scout's conversations in the app: when a chat starts fresh,
 * which earlier ones are kept, what is stored of each message and how it comes
 * back. Pure; the database work is in `service.ts`.
 */

/** A conversation carries on if its last message is younger than this. */
export const FRESH_MINUTES = 30
/** "Earlier" shows this many conversations; older ones are removed. */
export const KEEP_CONVERSATIONS = 5
/** A conversation older than this is removed. */
export const KEEP_DAYS = 30
/** Above this, a message's cards are not stored (its words still are). */
export const MAX_STORED_PARTS_BYTES = 300_000

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE

export function isFresh(lastMessageAt: number | null | undefined, now: number): boolean {
  if (typeof lastMessageAt !== "number" || !Number.isFinite(lastMessageAt)) return false
  return now - lastMessageAt < FRESH_MINUTES * MINUTE && lastMessageAt <= now + MINUTE
}

/** Ids to remove: everything past the newest five, and anything older than thirty days. */
export function conversationsToRemove(rows: { id: string; updatedAt: string }[], now: number): string[] {
  const sorted = [...rows].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  return sorted
    .filter((row, i) => i >= KEEP_CONVERSATIONS || now - Date.parse(row.updatedAt) > KEEP_DAYS * DAY)
    .map((row) => row.id)
}

/** The first question, on one line, as the conversation's name. */
export function titleOf(firstQuestion: string): string {
  const line = firstQuestion.replace(/\s+/g, " ").trim()
  if (!line) return "New conversation"
  return line.length > 120 ? `${line.slice(0, 119).trimEnd()}…` : line
}

/** "Today", "Yesterday", the weekday within a week, then the date. */
export function whenLabel(iso: string, now: Date, timeZone?: string): string {
  const day = (d: Date) => {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined }).format(d)
    } catch {
      return d.toISOString().slice(0, 10)
    }
  }
  const then = new Date(iso)
  if (Number.isNaN(then.getTime())) return ""
  const days = Math.round((Date.parse(`${day(now)}T00:00:00Z`) - Date.parse(`${day(then)}T00:00:00Z`)) / DAY)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  const zone = (() => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: timeZone || undefined })
      return timeZone || undefined
    } catch {
      return undefined
    }
  })()
  if (days < 7) return new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: zone }).format(then)
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: zone }).format(then)
}

export type StoredPart =
  | { type: "text"; text: string }
  | { type: "step-start" }
  | {
      type: string
      toolCallId: string
      state: "output-available" | "output-error"
      input: unknown
      output?: unknown
      errorText?: string
    }

type LoosePart = { type?: unknown; text?: unknown; toolCallId?: unknown; state?: unknown; input?: unknown; output?: unknown; errorText?: unknown }

/**
 * What is kept of Scout's answer: its words and every finished tool result,
 * so cards and charts come back. Steps still running and reasoning are
 * dropped; the marks between steps are kept. `cleanText` is applied to the words.
 */
export function storedPartsOf(parts: unknown, cleanText: (text: string) => string): StoredPart[] {
  if (!Array.isArray(parts)) return []
  const kept: StoredPart[] = []
  for (const raw of parts as LoosePart[]) {
    if (!raw || typeof raw.type !== "string") continue
    if (raw.type === "text") {
      if (typeof raw.text === "string" && raw.text) kept.push({ type: "text", text: cleanText(raw.text) })
      continue
    }
    // Kept so a reopened answer is replayed to the model in the steps it was given in.
    if (raw.type === "step-start") {
      kept.push({ type: "step-start" })
      continue
    }
    if (!raw.type.startsWith("tool-") || typeof raw.toolCallId !== "string") continue
    if (raw.state === "output-available") {
      kept.push({ type: raw.type, toolCallId: raw.toolCallId, state: "output-available", input: raw.input ?? {}, output: raw.output })
    } else if (raw.state === "output-error") {
      kept.push({
        type: raw.type,
        toolCallId: raw.toolCallId,
        state: "output-error",
        input: raw.input ?? {},
        errorText: typeof raw.errorText === "string" ? raw.errorText : "The step failed.",
      })
    }
  }
  return kept
}

export function textOf(parts: StoredPart[]): string {
  return parts
    .filter((p): p is { type: "text"; text: string } => p.type === "text")
    .map((p) => p.text)
    .join("")
}

/** The parts to store, or only the words when the cards are too large to keep. */
export function fitToStore(parts: StoredPart[]): StoredPart[] {
  if (JSON.stringify(parts).length <= MAX_STORED_PARTS_BYTES) return parts
  return parts.filter((p) => p.type === "text")
}

export type StoredMessageRow = { id: string; role: string; content: string; tool_calls: unknown }

export type RestoredMessage = { id: string; role: "user" | "assistant"; parts: StoredPart[] }

/** Stored rows back into the messages the panel shows. A row that does not read cleanly keeps its words. */
export function restoreMessages(rows: StoredMessageRow[]): RestoredMessage[] {
  const out: RestoredMessage[] = []
  for (const row of rows) {
    if (row.role !== "user" && row.role !== "assistant") continue
    const text: StoredPart[] = row.content ? [{ type: "text", text: row.content }] : []
    if (row.role === "user") {
      if (text.length) out.push({ id: row.id, role: "user", parts: text })
      continue
    }
    const stored = storedPartsOf(row.tool_calls, (t) => t)
    const parts = stored.some((p) => p.type !== "step-start") ? stored : text
    if (parts.length) out.push({ id: row.id, role: "assistant", parts })
  }
  return out
}
