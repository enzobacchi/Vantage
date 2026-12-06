/**
 * What the model is told and what shape it may answer in. The model sees only
 * the placeholdered note, today's date and the organisation's touchpoint kinds.
 */

import { z } from "zod"

import type { ModelAnswer } from "./types"

const text = (max: number) => z.string().trim().max(max)

const touchpointSchema = z.object({
  people: z.array(text(200)).max(6),
  kind: text(60),
  happened: z
    .object({ phrase: text(100).nullable(), date: text(20).nullable() })
    .default({ phrase: null, date: null }),
  words: text(2000),
  remember: text(500).nullable().default(null),
  followUp: z
    .object({ what: text(300), phrase: text(100).nullable().default(null), date: text(20).nullable().default(null) })
    .nullable()
    .default(null),
})

/** The model's answer. Tolerant of missing optional parts; the caps are tightened later (MAX_CARDS and the field limits). */
export const answerSchema = z.object({
  heardNothing: z.boolean().default(false),
  giftMentioned: z.boolean().default(false),
  touchpoints: z.array(touchpointSchema).max(20).default([]),
})

// The schema's output must stay the shape the rest of Capture reads.
export type ParsedAnswer = z.infer<typeof answerSchema>
const _shapeCheck = (a: ParsedAnswer): ModelAnswer => a
void _shapeCheck

export function buildSystemPrompt(kinds: { key: string; label: string }[]): string {
  const kindLines = kinds.map((k) => `- ${k.key}: ${k.label}`).join("\n")
  return [
    "You read one note from a fundraiser about their day and split it into touchpoints with donors. You only read and propose; a person checks everything before anything is saved.",
    "",
    "Rules:",
    "- People appear in the note as placeholders such as [PERSON_1]. Copy placeholders exactly. Never guess a name, and never invent a placeholder that is not in the note. If someone is described without a placeholder, put the words used for them in `people`.",
    "- A touchpoint is a contact that happened: a call, coffee, visit, text, email, letter, meeting or event. A plan for later is not a touchpoint. Make one touchpoint per contact.",
    "- If one contact involved two placeholders, list both in `people` of that one touchpoint.",
    "- `kind` must be one of the keys below. Choose the closest. Use \"note\" if nothing fits.",
    "- `words` must be an exact excerpt of the note that covers this contact. Do not rewrite it.",
    "- `remember` is a short personal detail worth keeping (family, health, interests, plans): at most 12 words, in plain words. Use null when there is none.",
    "- `followUp` only when the note says to do something later. `what` is short (\"Call about the pledge\"). `phrase` is the exact words used for when (\"in two weeks\"). `date` is your best YYYY-MM-DD, or null.",
    "- `happened.phrase` is the exact words for when the contact happened, or null. `happened.date` is your best YYYY-MM-DD, or null.",
    "- Gifts or pledges of money are not touchpoints. When the note mentions one, set `giftMentioned` to true and leave it out.",
    "- Set `heardNothing` to true when the note describes no contact.",
    "- Never include anything that is not in the note.",
    "",
    "Kinds (key: label):",
    kindLines,
    "",
    "Answer with JSON: { heardNothing, giftMentioned, touchpoints: [{ people, kind, happened: { phrase, date }, words, remember, followUp: { what, phrase, date } | null }] }.",
  ].join("\n")
}

export function buildUserPrompt(args: { redactedNote: string; today: string; weekday: string }): string {
  return `Today is ${args.weekday}, ${args.today}.\n\nNote:\n<<<\n${args.redactedNote}\n>>>`
}
