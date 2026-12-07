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
  planOnly: z.boolean().default(false),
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
    "- A touchpoint is a contact that happened: a call, coffee, visit, text, email, letter, meeting or event. Make one touchpoint per contact.",
    "- A sentence that adds detail about a contact already described (what was said, asked or promised during it) belongs to that contact's touchpoint, not a new one: its words and any follow-up go there. `words` may then cover several sentences in a row. Example: \"Had dinner with [PERSON_1]. [PERSON_1] asked about the matching gift. Send the brochure Friday.\" is one touchpoint whose words are all three sentences and whose followUp is the brochure. Never make a touchpoint of kind \"note\" just for what someone said or asked.",
    "- A plan for later with no contact that happened (\"Will call [PERSON_1] tomorrow about the pledge\") is an item with `planOnly: true`, `kind: \"note\"`, `happened` with nulls, `remember: null` and a `followUp` saying what and when. When a plan is part of a contact that happened, it is that touchpoint's `followUp` and `planOnly` is false. A plan is not \"nothing\": never answer `heardNothing` for a note that names a plan with someone.",
    "- The word \"Will\" at the start of a sentence may itself be hidden. \"[PERSON_1] call [PERSON_2] tomorrow about the pledge\", with [PERSON_1] listed as maybe an everyday word, reads \"Will call [PERSON_2] tomorrow about the pledge\": a plan for [PERSON_2] only, `people: [\"[PERSON_2]\"]`.",
    "- If one contact involved two placeholders, list both in `people` of that one touchpoint.",
    "- Some placeholders may stand for an everyday word that is also someone's name (will, may, grace, day). They are listed after the note. Read each as the everyday word unless the sentence needs a person there; only then put it in `people`.",
    "- `kind` must be one of the keys below. Choose the closest. Use \"note\" if nothing fits.",
    "- `words` must be an exact excerpt of the note that covers this contact. Do not rewrite it.",
    "- `remember` is a short personal detail worth keeping (family, health, interests, plans): at most 12 words, in plain words. Use null when there is none.",
    "- `followUp` only when the note says to do something later. `what` is short (\"Call about the pledge\"). `phrase` is the exact words used for when (\"in two weeks\"). `date` is your best YYYY-MM-DD, or null.",
    "- `happened.phrase` is the exact words for when the contact happened, or null. `happened.date` is your best YYYY-MM-DD, or null.",
    "- Money given or promised is not a touchpoint. Set `giftMentioned` to true only when the note says money was actually given (a gift, donation or check) or promised (they pledged or committed an amount), and leave that part out. Talking about a pledge, a matching gift, a campaign or giving in general is not a gift: `giftMentioned` stays false and the contact is still a touchpoint.",
    "- Set `heardNothing` to true when the note describes no contact and no plan.",
    "- Never include anything that is not in the note.",
    "",
    "Kinds (key: label):",
    kindLines,
    "",
    "Answer with JSON: { heardNothing, giftMentioned, touchpoints: [{ people, kind, happened: { phrase, date }, words, remember, planOnly, followUp: { what, phrase, date } | null }] }.",
  ].join("\n")
}

export function buildUserPrompt(args: { redactedNote: string; today: string; weekday: string; maybeWords?: readonly string[] }): string {
  const base = `Today is ${args.weekday}, ${args.today}.\n\nNote:\n<<<\n${args.redactedNote}\n>>>`
  const maybe = (args.maybeWords ?? []).filter((t) => /^\[PERSON_\d+\]$/.test(t))
  return maybe.length > 0 ? `${base}\n\nMay be an everyday word, not a person: ${maybe.join(", ")}` : base
}
