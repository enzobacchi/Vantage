"use server"

import { NoObjectGeneratedError } from "ai"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { z } from "zod"

import { getCurrentUserOrg } from "@/lib/auth"
import { buildNameIndex } from "@/lib/capture/names"
import { answerSchema, buildSystemPrompt, buildUserPrompt } from "@/lib/capture/prompt"
import { FIXED_READER_HEADER, allowsTestStandIn, pickReader } from "@/lib/capture/reader"
import { redactNote } from "@/lib/capture/redact"
import { exceedsCardLimit, idsToLoad, resolveCards } from "@/lib/capture/resolve"
import { loadLastTouches } from "@/lib/major-gifts/service"
import { parseSaveInput, parseUndoInput } from "@/lib/capture/save"
import {
  CaptureCardError,
  confirmDonorsInOrg,
  loadCapturePeople,
  loadDonorNames,
  loadDueCheckIns,
  loadIndexPeople,
  loadMeters,
  undoWritten,
  writeCard,
} from "@/lib/capture/service"
import {
  MAX_NOTE_CHARS,
  type CapturePerson,
  type CaptureRead,
  type CardWritten,
  type DueCheckIn,
  type IndexPerson,
  type MeterBefore,
  type ModelAnswer,
  type SaveResult,
  MAX_CANDIDATES,
} from "@/lib/capture/types"
import { countCaptureRead } from "@/lib/capture/usage"
import { localDate, safeTimeZone, weekdayName } from "@/lib/home/week"
import { loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { quickLogKinds } from "@/lib/meter/quick-log"
import { listMeterFills } from "@/lib/meter/service"
import { getOrgFeatures, type ResolvedFeatures } from "@/lib/org-features"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 Capture: one note in, cards to review, Save all, Undo.
 *
 * The organisation and user always come from the session, never from the
 * browser. Every action refuses unless `experience_v2` is on, never throws to
 * the browser, and logs with no note text and no names. Every read and write
 * in lib/capture/service.ts filters by the session's organisation, and every
 * id from the browser is confirmed in that organisation before it is used.
 *
 * The model receives only `redactNote`'s output, today and the kinds. If the
 * organisation's people cannot be read in full, names cannot be hidden, so
 * the model is not called.
 */

const LOG = "[capture-v2]"

type Admin = ReturnType<typeof createAdminClient>

type Refusal = "unauthorized" | "disabled"

const READS_PER_MINUTE = 10
/** How long a save id is remembered, so a repeated Save never writes twice. */
const SAVE_ID_WINDOW_MS = 15 * 60_000

async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; admin: Admin; features: ResolvedFeatures } | { ok: false; reason: Refusal }
> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin, features }
}

const timeZoneSchema = z.string().max(100).optional()

function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "unknown"
}

export type CaptureKindOption = { key: string; label: string; points: number }

// ── Voice ───────────────────────────────────────────────────────────────────

/**
 * Whether the microphone shows: the organisation has `capture_voice` (and
 * `experience_v2`), and the server can transcribe. The browser still checks
 * that it can record. The recording itself goes to `/api/capture/transcribe`.
 */
export async function getCaptureVoiceV2(): Promise<{ enabled: boolean }> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return { enabled: false }
    if (!ctx.features.capture_voice) return { enabled: false }
    if (process.env.OPENAI_API_KEY) return { enabled: true }
    // Local browser tests transcribe with the stand-in, which needs no key.
    return { enabled: allowsTestStandIn((await headers()).get(FIXED_READER_HEADER)) }
  } catch (e) {
    console.error(`${LOG} voice check failed:`, errorMessage(e))
    return { enabled: false }
  }
}

// ── Read a note ─────────────────────────────────────────────────────────────

export type ReadCaptureResult =
  | {
      ok: true
      data: CaptureRead & {
        kinds: CaptureKindOption[]
        /** Only with the local test reader: exactly what the reader was given. */
        readerInput?: string
      }
    }
  | { ok: false; reason: Refusal | "invalid" | "unavailable" | "unreadable" }
  | { ok: false; reason: "rate_limited"; retryAfterSeconds: number }

const PERSON_TOKEN = /\[PERSON_\d+\]/g

export async function readCaptureV2(input: { text: string; timeZone?: string }): Promise<ReadCaptureResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId, features } = ctx

    const raw = input?.text
    if (typeof raw !== "string") return { ok: false, reason: "invalid" }
    const note = raw.trim()
    if (note.length < 1 || note.length > MAX_NOTE_CHARS) return { ok: false, reason: "invalid" }
    const { timeZone, today } = todayIn(input?.timeZone)

    // The speed limit guards model calls. The fixed test reader (local test runs only, see pickReader)
    // calls no model, so like the usage count it is left out, and a browser suite can read many notes.
    const { reader, fixed } = pickReader({ testHeader: (await headers()).get(FIXED_READER_HEADER) })
    if (!fixed) {
      const rl = await checkRateLimit(`capture-read:${userId}`, READS_PER_MINUTE, 60_000)
      if (rl.limited) return { ok: false, reason: "rate_limited", retryAfterSeconds: Math.max(1, Math.ceil(rl.retryAfterMs / 1000)) }
      if (!process.env.ANTHROPIC_API_KEY) return { ok: false, reason: "unavailable" }
    }

    // Fail closed: without every name, names cannot be hidden, so nothing is sent.
    let people: IndexPerson[]
    try {
      people = await loadIndexPeople(admin, orgId)
    } catch (e) {
      console.error(`${LOG} people failed`, errorMessage(e))
      return { ok: false, reason: "unavailable" }
    }

    const { redacted, placeholders } = redactNote(note, buildNameIndex(people))
    const kinds = await loadTouchpointKinds(admin, orgId)
    const offered = quickLogKinds(kinds)
    const system = buildSystemPrompt(offered.map((k) => ({ key: k.key, label: k.label })))
    const prompt = buildUserPrompt({
      redactedNote: redacted,
      today,
      weekday: weekdayName(today),
      maybeWords: placeholders.filter((p) => p.maybeWord).map((p) => p.token),
    })


    let answered = false
    let answer: ModelAnswer | null = null
    try {
      const result = await reader({ system, prompt })
      answered = true
      const checked = answerSchema.safeParse(result)
      if (checked.success) answer = checked.data
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) {
        answered = true
      } else {
        console.error(`${LOG} reader failed`, errorMessage(e))
        return { ok: false, reason: "unavailable" }
      }
    }
    // The test reader is not the model, so it is not counted.
    if (answered && !fixed) await countCaptureRead(admin, orgId)
    if (!answer) return { ok: false, reason: "unreadable" }

    // Everyone the answer names: the placeholders it used, each with every person they could be.
    const used = new Set(answer.touchpoints.flatMap((tp) => tp.people.flatMap((p) => p.match(PERSON_TOKEN) ?? [])))
    const groups = placeholders.filter((p) => p.kind === "person" && used.has(p.token)).map((p) => p.personIds)

    let loadedPeople: Record<string, CapturePerson>
    let loadedDue: Record<string, DueCheckIn[]>
    let loadedMeters: MeterBefore | null
    try {
      // A common first name can match hundreds: order them on last-touch days first (one cheap read),
      // then load gifts, check-ins and meters only for the five "Which Ruth?" will list.
      const big = [...new Set(groups.filter((g) => g.length > MAX_CANDIDATES).flat())]
      const touches = big.length > 0 ? await loadLastTouches(admin, orgId, big, kinds, timeZone) : {}
      const lastTouch: Record<string, string | null> = {}
      for (const id of big) lastTouch[id] = touches[id]?.date ?? null
      const ids = idsToLoad(groups, new Map(people.map((p) => [p.id, p.displayName])), lastTouch)
      ;[loadedPeople, loadedDue, loadedMeters] = await Promise.all([
        loadCapturePeople(admin, orgId, ids, kinds, timeZone),
        loadDueCheckIns(admin, orgId, ids, timeZone, today),
        features.touchpoint_meter ? loadMeters(admin, orgId, ids) : Promise.resolve(null),
      ])
    } catch (e) {
      console.error(`${LOG} card people failed`, errorMessage(e))
      return { ok: false, reason: "unavailable" }
    }

    const resolveArgs = {
      answer,
      note,
      placeholders,
      people: loadedPeople,
      dueCheckIns: loadedDue,
      kinds: offered.map((k) => ({ key: k.key, label: k.label, baseType: k.baseType })),
      today,
    }
    const cards = resolveCards(resolveArgs)

    // Only the people the cards name or offer.
    const onCards = new Set<string>()
    for (const card of cards) {
      if (card.person.status === "matched") onCards.add(card.person.personId)
      else if (card.person.status === "choose") for (const id of card.person.candidateIds) onCards.add(id)
    }
    const pick = <T,>(from: Record<string, T>): Record<string, T> => {
      const out: Record<string, T> = {}
      for (const id of onCards) if (from[id] !== undefined) out[id] = from[id]
      return out
    }

    return {
      ok: true,
      data: {
        cards,
        people: pick(loadedPeople),
        dueCheckIns: pick(loadedDue),
        meters: loadedMeters ? pick(loadedMeters) : null,
        heardNothing: answer.heardNothing,
        giftMentioned: answer.giftMentioned,
        tooMany: exceedsCardLimit(resolveArgs),
        kinds: offered.map((k) => ({ key: k.key, label: k.label, points: k.points })),
        ...(fixed ? { readerInput: prompt } : {}),
      },
    }
  } catch (e) {
    console.error(`${LOG} read failed`, errorMessage(e))
    return { ok: false, reason: "unavailable" }
  }
}

// ── "Someone else" ──────────────────────────────────────────────────────────

export type CapturePersonResult =
  | {
      ok: true
      data: { person: CapturePerson; dueCheckIns: DueCheckIn[]; meter: { fill: number; capacity: number } | null }
    }
  | { ok: false; reason: Refusal | "invalid" | "unavailable" }

export async function getCapturePersonV2(input: { personId: string; timeZone?: string }): Promise<CapturePersonResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, features } = ctx

    const id = z.string().uuid().safeParse(input?.personId)
    if (!id.success) return { ok: false, reason: "invalid" }
    const { timeZone, today } = todayIn(input?.timeZone)

    const found = await confirmDonorsInOrg(admin, orgId, [id.data])
    if (!found.has(id.data)) return { ok: false, reason: "invalid" }

    const kinds = await loadTouchpointKinds(admin, orgId)
    const [people, due, meters] = await Promise.all([
      loadCapturePeople(admin, orgId, [id.data], kinds, timeZone),
      loadDueCheckIns(admin, orgId, [id.data], timeZone, today),
      features.touchpoint_meter ? loadMeters(admin, orgId, [id.data]) : Promise.resolve(null),
    ])
    const person = people[id.data]
    if (!person) return { ok: false, reason: "invalid" }
    return {
      ok: true,
      data: { person, dueCheckIns: due[id.data] ?? [], meter: meters?.[id.data] ?? null },
    }
  } catch (e) {
    console.error(`${LOG} person failed`, errorMessage(e))
    return { ok: false, reason: "unavailable" }
  }
}

// ── Save all ────────────────────────────────────────────────────────────────

export type SaveCaptureResult =
  | { ok: true; data: SaveResult & { readyNames: string[] } }
  | { ok: false; reason: Refusal | "invalid" | "already_saved" | "unavailable" }

export async function saveCaptureV2(raw: unknown): Promise<SaveCaptureResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, userId, features } = ctx

    const rawTimeZone = raw && typeof raw === "object" ? (raw as { timeZone?: unknown }).timeZone : undefined
    const { timeZone, today } = todayIn(rawTimeZone)
    const input = parseSaveInput(raw, today)
    if (!input) return { ok: false, reason: "invalid" }

    // A save id is accepted once. A memory of save ids is not enough on serverless (each instance has
    // its own), so the rate limiter is used as the record: one use per id per 15 minutes, held in Upstash
    // in production and in memory locally. A repeated Save in that window writes nothing.
    const once = await checkRateLimit(`capture-save:${orgId}:${input.saveId}`, 1, SAVE_ID_WINDOW_MS)
    if (once.limited) return { ok: false, reason: "already_saved" }

    const personIds = [...new Set(input.cards.map((c) => c.personId))]
    const inOrg = await confirmDonorsInOrg(admin, orgId, personIds)
    if (personIds.some((id) => !inOrg.has(id))) return { ok: false, reason: "invalid" }

    const kinds = await loadTouchpointKinds(admin, orgId)
    const meterOn = features.touchpoint_meter

    let before: MeterBefore | null = null
    if (meterOn) {
      try {
        before = await loadMeters(admin, orgId, personIds)
      } catch (e) {
        console.error(`${LOG} meters before failed`, errorMessage(e))
      }
    }

    const written: CardWritten[] = []
    const failed: SaveResult["failed"] = []
    const writtenPeople = new Set<string>()
    const writeCtx = { orgId, userId, timeZone, today, kinds, writtenTaskIds: new Set<string>() }
    for (const card of input.cards) {
      try {
        written.push(await writeCard(admin, writeCtx, card))
        writtenPeople.add(card.personId)
      } catch (e) {
        if (!(e instanceof CaptureCardError)) console.error(`${LOG} card failed`, errorMessage(e))
        failed.push({ key: card.key, reason: e instanceof CaptureCardError ? e.message : "Couldn't save this one." })
      }
    }
    if (written.length > 0) revalidatePath("/dashboard")

    let readyNames: string[] = []
    if (before && writtenPeople.size > 0) {
      try {
        const candidates = [...writtenPeople].filter((id) => before[id] && before[id].fill < before[id].capacity)
        const after = candidates.length > 0 ? await listMeterFills(admin, orgId, { donorIds: candidates }) : []
        const filled = new Set(after.filter((m) => m.fill >= m.capacity).map((m) => m.donorId))
        if (filled.size > 0) {
          const names = await loadDonorNames(admin, orgId, [...filled])
          const ordered = personIds.filter((id) => filled.has(id))
          readyNames = ordered.flatMap((id) => (names.has(id) ? [names.get(id) as string] : []))
        }
      } catch (e) {
        console.error(`${LOG} meters after failed`, errorMessage(e))
        readyNames = []
      }
    }

    return { ok: true, data: { written, failed, readyNames } }
  } catch (e) {
    console.error(`${LOG} save failed`, errorMessage(e))
    return { ok: false, reason: "unavailable" }
  }
}

// ── Undo ────────────────────────────────────────────────────────────────────

export type UndoCaptureResult =
  | { ok: true }
  | { ok: false; reason: Refusal | "invalid" | "too_late" | "not_yours" | "not_found" | "unavailable" }

export async function undoCaptureV2(raw: unknown): Promise<UndoCaptureResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const input = parseUndoInput(raw)
    if (!input) return { ok: false, reason: "invalid" }

    const outcome = await undoWritten(ctx.admin, { orgId: ctx.orgId, userId: ctx.userId }, input.written, Date.now())
    if (!outcome.ok) return outcome
    revalidatePath("/dashboard")
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} undo failed`, errorMessage(e))
    return { ok: false, reason: "unavailable" }
  }
}
