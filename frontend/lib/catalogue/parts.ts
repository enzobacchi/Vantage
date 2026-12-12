/** The parts a donors list can show as columns. Pure: no React, no server code, no I/O. */

import type { ConditionKind } from "@/lib/reports-v2/types"

export type PartId =
  | "given_this_year"
  | "last_gift"
  | "lifetime"
  | "first_gift"
  | "meter"
  | "stand"
  | "owner"
  | "tags"
  | "email"
  | "phone"

export type PartKind = "money" | "gift" | "meter" | "label" | "person" | "tags" | "text"

export interface Part {
  id: PartId
  label: string
  kind: PartKind
  group: "giving" | "relationship" | "contact"
  /** "page" = fetched for the rows on screen. */
  source: "index" | "standing" | "page"
  width: number
  align: "left" | "right"
  needs?: "touchpoint_meter"
  /** null: the Donors CSV already has it. */
  csvHeader: string | null
  conditions: readonly ConditionKind[]
}

export const PARTS: readonly Part[] = [
  { id: "given_this_year", label: "Given this year", kind: "money", group: "giving", source: "page", width: 108, align: "right", csvHeader: "Given This Year", conditions: ["gave", "no_gift"] },
  { id: "last_gift", label: "Last gift", kind: "gift", group: "giving", source: "index", width: 152, align: "left", csvHeader: null, conditions: ["last_gift_amount", "last_gift_date"] },
  { id: "lifetime", label: "Lifetime giving", kind: "money", group: "giving", source: "page", width: 124, align: "right", csvHeader: null, conditions: ["lifetime"] },
  { id: "first_gift", label: "First gift", kind: "gift", group: "giving", source: "page", width: 132, align: "left", csvHeader: "First Gift", conditions: ["first_gift"] },
  { id: "meter", label: "Meter", kind: "meter", group: "relationship", source: "standing", width: 148, align: "left", needs: "touchpoint_meter", csvHeader: "Meter", conditions: [] },
  { id: "stand", label: "Where they stand", kind: "label", group: "relationship", source: "standing", width: 148, align: "left", csvHeader: "Where They Stand", conditions: [] },
  { id: "owner", label: "Owner", kind: "person", group: "relationship", source: "index", width: 124, align: "left", csvHeader: "Owner", conditions: ["owner"] },
  { id: "tags", label: "Tags", kind: "tags", group: "relationship", source: "page", width: 200, align: "left", csvHeader: "Tags", conditions: ["tagged"] },
  { id: "email", label: "Email", kind: "text", group: "contact", source: "page", width: 220, align: "left", csvHeader: null, conditions: [] },
  { id: "phone", label: "Phone", kind: "text", group: "contact", source: "page", width: 148, align: "left", csvHeader: "Phone", conditions: [] },
]

export const DEFAULT_COLUMNS: readonly PartId[] = ["given_this_year", "last_gift", "meter", "stand", "owner"]

export const MAX_COLUMNS = 8
export const PERSON_MIN_WIDTH = 208
export const TICK_WIDTH = 52

export function partOf(id: string): Part | null {
  return PARTS.find((p) => p.id === id) ?? null
}

export function availableParts(features: { meter: boolean }): Part[] {
  return PARTS.filter((p) => p.needs !== "touchpoint_meter" || features.meter)
}
