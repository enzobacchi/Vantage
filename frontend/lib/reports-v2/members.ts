/**
 * Who is on a v2 report's list, after the engine has picked its people: the
 * one rule shared by the Reports screen, the saved-list readers and the
 * donors-list lists. Pure: no database.
 */

import { fieldConditionOk, fieldPasses, type FieldDef } from "./fields"
import { NO_OWNER, type Compiled } from "./types"

/**
 * The most people the report engine reads (`MAX_ROWS` in lib/reports/run-filter-query.ts).
 * Kept as its own number because that file loads the database client and this one is also
 * used in the browser (through results.ts); a unit test keeps the two equal.
 */
export const ENGINE_CAP = 5000

/** What the late tests need to know, loaded by the caller. */
export type LateFacts = {
  /** One map per `compiled.windows` entry: donor id to dollars given in that window. */
  windowSums: Array<Map<string, number>>
  ownerMatches(id: string): boolean
  /** Null when the monthly givers could not be loaded. */
  monthlyMissedIds: Set<string> | null
  /** The organisation's own fields by id. Empty when there is no field condition. */
  fieldDefs: ReadonlyMap<string, FieldDef>
  /**
   * Donor id to `custom_fields`. Null when not loaded (no field condition, or the read failed);
   * a donor missing from the map has no answers.
   */
  fieldAnswers: Map<string, Record<string, unknown>> | null
}

const cents = (n: number): number => Math.round(n * 100)

/** `NO_OWNER` means unassigned. */
export function ownerIs(owner: string, assignedTo: string | null): boolean {
  return owner === NO_OWNER ? assignedTo === null : assignedTo === owner
}

/**
 * The tests that run after the engine's cut: window totals, owner, monthly givers, the
 * organisation's own fields. A field condition that can no longer be checked (field gone, of
 * another kind, a named choice no longer offered) keeps no one: it is never ignored.
 */
export function passesLate(id: string, compiled: Compiled, facts: LateFacts): boolean {
  if (compiled.monthlyMissed && facts.monthlyMissedIds === null) {
    throw new Error("The monthly givers could not be loaded.")
  }
  if (compiled.fields.length > 0 && facts.fieldAnswers === null) {
    throw new Error("The field answers could not be loaded.")
  }
  for (let i = 0; i < compiled.windows.length; i++) {
    const total = compiled.windows[i].total
    if (!total) continue
    const sum = cents(facts.windowSums[i]?.get(id) ?? 0)
    const need = cents(total.amount)
    if (!(total.op === "gte" ? sum >= need : sum > need)) return false
  }
  if (compiled.owner !== null && !facts.ownerMatches(id)) return false
  if (compiled.monthlyMissed && !(facts.monthlyMissedIds as Set<string>).has(id)) return false
  for (const c of compiled.fields) {
    if (!fieldConditionOk(c, facts.fieldDefs)) return false
    const def = facts.fieldDefs.get(c.fieldId) as FieldDef
    const answers = (facts.fieldAnswers as Map<string, Record<string, unknown>>).get(id) ?? {}
    if (!fieldPasses(c.test, def, answers)) return false
  }
  return true
}

/**
 * Without engine filters nothing is cut: every donor in the index is read.
 * Otherwise a list may be short when the organisation is over the engine's cap
 * and either a late test narrowed it or the engine hit the cap.
 */
export function mayBeIncomplete(a: {
  engineNeeded: boolean
  orgCount: number
  narrowsLate: boolean
  matched: number
}): boolean {
  return a.engineNeeded && a.orgCount > ENGINE_CAP && (a.narrowsLate || a.matched >= ENGINE_CAP)
}
