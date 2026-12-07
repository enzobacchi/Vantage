/**
 * One-off check of Capture's reader against the real model (slice 14).
 *
 * Sample notes about made-up people go through the same path as the app:
 * names are swapped for placeholders, the model reads the placeholdered note,
 * and the answer is resolved into cards. Prints what the model was sent and the
 * cards, and fails if any made-up name reached the model.
 *
 * Run from frontend/ with the key in the environment (never stored here):
 *   ANTHROPIC_API_KEY=... npx tsx scripts/check-capture-reader.ts
 * No database is touched.
 */

import { anthropic } from "@ai-sdk/anthropic"
import { generateObject } from "ai"

import { buildNameIndex } from "@/lib/capture/names"
import { answerSchema, buildSystemPrompt, buildUserPrompt } from "@/lib/capture/prompt"
import { readerInputContainsNames, redactNote } from "@/lib/capture/redact"
import { resolveCards } from "@/lib/capture/resolve"
import type { CapturePerson, IndexPerson } from "@/lib/capture/types"
import { quickLogKinds } from "@/lib/meter/quick-log"
import { DEFAULT_TOUCHPOINT_KINDS } from "@/lib/meter/rules"

const MODEL_ID = "claude-haiku-4-5-20251001"
const TODAY = "2026-12-06"
const WEEKDAY = "Sunday"

const PEOPLE: IndexPerson[] = [
  { id: "p-vanessa", displayName: "Vanessa Hart" },
  { id: "p-ruth-m", displayName: "Ruth Miller" },
  { id: "p-ruth-b", displayName: "Ruth Baker" },
  { id: "p-bob", displayName: "Bob and Sue Okafor" },
  { id: "p-dan", displayName: "Pastor Daniel Kowalski" },
  { id: "p-jose", displayName: "José Núñez" },
  { id: "p-oneil", displayName: "O'Neil, Patrick" },
  { id: "p-church", displayName: "First Baptist Church of Franklin" },
  { id: "p-will", displayName: "Will Turner" },
  { id: "p-family", displayName: "The Lindqvist Family" },
  { id: "p-grace", displayName: "Day, Grace", otherNames: ["Grace", "Day", "Grace Day", "Grace and Tom"] },
]

const NOTES = [
  "Coffee with Vanessa this morning, she's thinking about year-end. Her dog is sick. Call her back in two weeks.",
  "Called Ruth about the gala. Texted José a thank-you. Visited Bob and Sue on Friday, Sue just retired.",
  "Lunch with Pastor Dan and the board from First Baptist yesterday. Follow up next Thursday about the roof campaign.",
  "Patrick O'Neil emailed back, he can't make the event. His daughter Emily starts college in the fall.",
  "met the lindqvists at church, lovely chat",
  "Will call Vanessa tomorrow about the pledge.",
  "Spoke with Will Turner by phone. He gave $500 last week and wants a tour in January.",
  "Sent a handwritten note to Ruth Baker and Ruth Miller.",
  "Nothing much today, just admin and reports.",
  "Had dinner with Vanessa Hart and José. Vanessa asked about the matching gift. Remind me to send the brochure Friday. vanessa.hart@example.com, 615-555-0142",
  "coffee with grace, good day overall. Tom says they will pledge $1,000 in March.",
]

async function main() {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("ANTHROPIC_API_KEY is not set.")
    process.exit(1)
  }
  const index = buildNameIndex(PEOPLE)
  const kinds = quickLogKinds([...DEFAULT_TOUCHPOINT_KINDS])
  const system = buildSystemPrompt(kinds.map((k) => ({ key: k.key, label: k.label })))
  const people: Record<string, CapturePerson> = Object.fromEntries(
    PEOPLE.map((p) => [p.id, { id: p.id, name: p.displayName, town: null, lastGift: null, lastTouchpointAt: null }])
  )

  let leaks = 0
  for (const note of NOTES) {
    const { redacted, placeholders } = redactNote(note, index)
    const prompt = buildUserPrompt({
      redactedNote: redacted,
      today: TODAY,
      weekday: WEEKDAY,
      maybeWords: placeholders.filter((p) => p.maybeWord).map((p) => p.token),
    })
    const leaked = readerInputContainsNames(system + "\n" + prompt, PEOPLE)
    if (leaked.length) leaks++

    const started = Date.now()
    const result = await generateObject({
      model: anthropic(MODEL_ID),
      schema: answerSchema,
      system,
      prompt,
      temperature: 0,
      maxRetries: 1,
      abortSignal: AbortSignal.timeout(20_000),
      providerOptions: { anthropic: { structuredOutputMode: "jsonTool" } },
    })
    const cards = resolveCards({
      answer: result.object,
      note,
      placeholders,
      people,
      dueCheckIns: {},
      kinds,
      today: TODAY,
    })

    console.log("\n────────────────────────────────────────")
    console.log("NOTE   ", note)
    console.log("SENT   ", redacted)
    if (leaked.length) console.log("LEAKED ", leaked.join(", "))
    console.log(`MODEL   ${Date.now() - started}ms`, JSON.stringify(result.object))
    console.log(`GIFT    ${result.object.giftMentioned ? "mentioned" : "no"}`)
    for (const c of cards) {
      const who =
        c.person.status === "matched"
          ? people[c.person.personId]?.name
          : c.person.status === "choose"
            ? `choose: ${c.person.candidateIds.map((id) => people[id]?.name).join(" / ")}`
            : `missing: ${c.person.typed}`
      console.log(
        `${c.planOnly ? "PLAN   " : "CARD   "} ${who}${c.planOnly ? "" : ` · ${c.kindKey} · ${c.happenedOn}`} · “${c.words}”` +
          (c.remember ? ` · remember: ${c.remember}` : "") +
          (c.followUp ? ` · follow-up: ${c.followUp.what} on ${c.followUp.date}` : "")
      )
    }
  }
  console.log(`\n${NOTES.length} notes, ${leaks} with a name leak.`)
  process.exit(leaks ? 1 : 0)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
})
