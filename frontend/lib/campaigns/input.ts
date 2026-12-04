/**
 * Checking what the campaign window sends. Pure. Messages are the page spec's.
 */

import type { Campaign, CampaignField, CampaignInput, CampaignValues } from "./types"

export const NAME_MAX = 80
const GOAL_LIMIT = 1_000_000_000_000

/** The window's messages; the save action reuses them for a database refusal. */
export const MESSAGES = {
  nameMissing: "Give the campaign a name.",
  nameLong: "Keep the name under 80 characters.",
  goalInvalid: "Enter the goal as an amount above zero, like 25000.",
  goalLarge: "That goal is too large.",
  dateInvalid: "Enter a real date.",
  endBeforeStart: "The end date is before the start date.",
} as const

type Errors = Partial<Record<CampaignField, string>>

/** The field's text, or null when it was not a string at all. */
function text(raw: unknown, field: CampaignField): string | null {
  if (typeof raw !== "object" || raw === null) return null
  const value = (raw as Record<string, unknown>)[field]
  return typeof value === "string" ? value.trim() : null
}

function parseName(value: string | null): { value: string } | { error: string } {
  if (!value) return { error: MESSAGES.nameMissing }
  if (Array.from(value).length > NAME_MAX) return { error: MESSAGES.nameLong }
  return { value }
}

function parseGoal(value: string | null): { value: number | null } | { error: string } {
  if (value === null) return { error: MESSAGES.goalInvalid }
  if (value === "") return { value: null }
  const amount = value.replace(/^\$\s*/, "")
  const validAmount = /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,3}(?: \d{3})+)(?:\.\d{1,2})?$/
  if (!validAmount.test(amount)) return { error: MESSAGES.goalInvalid }
  const n = Number(amount.replace(/[, ]/g, ""))
  if (!(n > 0)) return { error: MESSAGES.goalInvalid }
  if (n >= GOAL_LIMIT) return { error: MESSAGES.goalLarge }
  return { value: Math.round(n * 100) / 100 }
}

function parseDate(value: string | null): { value: string | null } | { error: string } {
  if (value === null) return { error: MESSAGES.dateInvalid }
  if (value === "") return { value: null }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return { error: MESSAGES.dateInvalid }
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])]
  if (y < 1900 || y > 2200) return { error: MESSAGES.dateInvalid }
  const check = new Date(Date.UTC(y, m - 1, d, 12))
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return { error: MESSAGES.dateInvalid }
  }
  return { value }
}

export function parseCampaignInput(
  raw: CampaignInput
): { ok: true; values: CampaignValues } | { ok: false; errors: Errors } {
  const errors: Errors = {}
  const name = parseName(text(raw, "name"))
  const goal = parseGoal(text(raw, "goal"))
  const startsOn = parseDate(text(raw, "startsOn"))
  const endsOn = parseDate(text(raw, "endsOn"))

  if ("error" in name) errors.name = name.error
  if ("error" in goal) errors.goal = goal.error
  if ("error" in startsOn) errors.startsOn = startsOn.error
  if ("error" in endsOn) errors.endsOn = endsOn.error

  if ("value" in startsOn && "value" in endsOn && startsOn.value && endsOn.value && endsOn.value < startsOn.value) {
    errors.endsOn = MESSAGES.endBeforeStart
  }

  if ("error" in name || "error" in goal || "error" in startsOn || "error" in endsOn || errors.endsOn) {
    return { ok: false, errors }
  }
  return { ok: true, values: { name: name.value, goal: goal.value, startsOn: startsOn.value, endsOn: endsOn.value } }
}

/** The window's starting text: the goal as plain digits ("25000", "25000.50"), empty strings for what is not set. */
export function toCampaignInput(c: Campaign | null): CampaignInput {
  if (!c) return { name: "", goal: "", startsOn: "", endsOn: "" }
  const goal = c.goal === null ? "" : Number.isInteger(c.goal) ? String(c.goal) : c.goal.toFixed(2)
  return { name: c.name, goal, startsOn: c.startsOn ?? "", endsOn: c.endsOn ?? "" }
}
