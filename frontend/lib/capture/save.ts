/**
 * The rules a save must meet. The screen and the server both read the same
 * input through here, so nothing the server writes was not checked.
 */

import { z } from "zod"

import { daysBetween } from "@/lib/home/week"

import { isValidDate } from "./dates"
import {
  MAX_CARDS,
  MAX_FOLLOW_UP_WHAT_CHARS,
  MAX_HAPPENED_DAYS_AGO,
  MAX_REMEMBER_CHARS,
  MAX_WORDS_CHARS,
  type CaptureCard,
  type SaveCard,
  type SaveInput,
  type UndoInput,
} from "./types"

const FOLLOW_UP_MAX_DAYS_AHEAD = 730

function saveSchema(today: string) {
  const dateString = z.string().refine(isValidDate, "Not a date")
  const card = z.object({
    key: z.string().regex(/^c\d{1,2}$/),
    personId: z.string().uuid(),
    kindKey: z.string().min(1).max(60),
    happenedOn: dateString.refine((d) => d <= today && daysBetween(d, today) <= MAX_HAPPENED_DAYS_AGO, "Out of range"),
    words: z.string().trim().min(1).max(MAX_WORDS_CHARS),
    remember: z.string().trim().min(1).max(MAX_REMEMBER_CHARS).nullable(),
    followUp: z
      .object({
        what: z.string().trim().min(1).max(MAX_FOLLOW_UP_WHAT_CHARS),
        date: dateString.refine((d) => d >= today && daysBetween(today, d) <= FOLLOW_UP_MAX_DAYS_AHEAD, "Out of range"),
      })
      .nullable(),
    checkInId: z.string().uuid().nullable(),
    planOnly: z.boolean(),
  })
  return z
    .object({
      saveId: z.string().uuid(),
      timeZone: z.string().max(64),
      cards: z.array(card).min(1).max(MAX_CARDS),
    })
    .superRefine((value, ctx) => {
      const keys = new Set<string>()
      const checkIns = new Set<string>()
      for (const c of value.cards) {
        if (keys.has(c.key)) ctx.addIssue({ code: "custom", message: "Repeated card key" })
        keys.add(c.key)
        if (c.checkInId) {
          if (checkIns.has(c.checkInId)) ctx.addIssue({ code: "custom", message: "Check-in on two cards" })
          checkIns.add(c.checkInId)
        }
        // A plan writes only its follow-up: it needs one, and carries nothing else to write.
        if (c.planOnly && (!c.followUp || c.remember !== null || c.checkInId !== null)) {
          ctx.addIssue({ code: "custom", message: "A plan saves only its follow-up" })
        }
      }
    })
}

export function parseSaveInput(raw: unknown, today: string): SaveInput | null {
  const result = saveSchema(today).safeParse(raw)
  return result.success ? result.data : null
}

const undoSchema = z.object({
  saveId: z.string().uuid(),
  written: z
    .array(
      z.object({
        key: z.string().regex(/^c\d{1,2}$/),
        touchpointId: z.string().uuid().nullable(),
        touchpointCreatedAt: z.string().datetime({ offset: true }),
        noteId: z.string().uuid().nullable(),
        followUpId: z.string().uuid().nullable(),
        checkInId: z.string().uuid().nullable(),
      }),
    )
    .min(1)
    .max(MAX_CARDS)
    .superRefine((written, ctx) => {
      // A plan-only card wrote its follow-up and nothing else.
      for (const w of written) {
        if (w.touchpointId === null && (!w.followUpId || w.noteId !== null || w.checkInId !== null)) {
          ctx.addIssue({ code: "custom", message: "A plan wrote only its follow-up" })
        }
      }
    }),
})

export function parseUndoInput(raw: unknown): UndoInput | null {
  const result = undoSchema.safeParse(raw)
  return result.success ? result.data : null
}

/** The cards as the save sends them, or null while any card still has no person. */
export function toSaveCards(cards: CaptureCard[]): SaveCard[] | null {
  const out: SaveCard[] = []
  for (const card of cards) {
    if (card.person.status !== "matched") return null
    out.push({
      key: card.key,
      personId: card.person.personId,
      planOnly: card.planOnly,
      kindKey: card.kindKey,
      happenedOn: card.happenedOn,
      words: card.words,
      remember: card.planOnly ? null : card.remember,
      followUp: card.followUp,
      checkInId: !card.planOnly && card.checkInTicked && card.checkIn ? card.checkIn.interactionId : null,
    })
  }
  return out
}
