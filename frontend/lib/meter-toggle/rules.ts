/**
 * Who has a touchpoint meter, as pure rules (v2 slice 17).
 *
 * An organisation chooses between "everyone" (every donor has a meter, the
 * default and what a missing setting means) and "chosen" (only donors whose
 * meter is switched on). A donor's switch is `donor_meters.tracked`:
 * `true` on, `false` off, `null` never chosen (off in "chosen" mode).
 * Switching off never resets anything: the fill is worked out the same way
 * whether or not the meter was off for a while.
 *
 * The database applies the same rule in `donor_meter_fills`
 * (supabase/migrations/20261215000000_meter_choice.sql); keep them in step.
 */

export type MeterMode = "everyone" | "chosen"

export const METER_MODES: readonly MeterMode[] = ["everyone", "chosen"]

export function isMeterMode(value: unknown): value is MeterMode {
  return value === "everyone" || value === "chosen"
}

/** A stored or missing mode as a mode; anything unknown is "everyone". */
export function parseMeterMode(value: unknown): MeterMode {
  return value === "chosen" ? "chosen" : "everyone"
}

/** Whether a donor has a meter under the organisation's mode. */
export function hasMeter(mode: MeterMode, tracked: boolean | null | undefined): boolean {
  return mode === "everyone" || tracked === true
}

/** Per-donor switches appear only when the organisation chooses who has one. */
export function showsSwitches(mode: MeterMode): boolean {
  return mode === "chosen"
}

export const MAX_BULK = 50

// ── Words ───────────────────────────────────────────────────────────────────

/** "1 person", "38 people". */
export function people(n: number): string {
  return n === 1 ? "1 person" : `${n.toLocaleString("en-US")} people`
}

export const MODE_LABEL: Record<MeterMode, string> = {
  everyone: "Everyone",
  chosen: "Only people we switch on",
}

export const MODE_HELP: Record<MeterMode, string> = {
  everyone: "Every person in Vantage has a meter.",
  chosen:
    "Switch people on from their profile or the donors list. Good when most givers get group mail rather than personal touchpoints.",
}

/** The line under the choices when the choice differs from what is saved. */
export function changeLine(to: MeterMode, count: number | null): string {
  if (to === "everyone") return "Everyone will have a meter again. Who you switched on or off is remembered."
  if (count === null) return "Working out who keeps a meter…"
  if (count === 0) return "No one is being worked yet, so no one will have a meter until you switch people on."
  return `${people(count)} already being worked will keep a meter.`
}

/** What a member (who cannot change it) reads. */
export function currentSentence(mode: MeterMode, count: number | null): string {
  if (mode === "everyone") return "Everyone has a meter."
  return count === null
    ? "Only people someone switches on have a meter."
    : `Only people someone switches on have a meter (${count.toLocaleString("en-US")} now).`
}

export function savedToast(mode: MeterMode): string {
  return mode === "everyone" ? "Saved. Everyone has a meter." : "Saved. Only people you switch on have a meter."
}

/** "Meter on for Vanessa." / "Meter off for 12 people." */
export function switchedToast(on: boolean, who: string | number): string {
  const name = typeof who === "number" ? people(who) : who
  return `Meter ${on ? "on" : "off"} for ${name}.`
}

/** The quiet line on a profile whose meter is off. */
export function noMeterLine(firstName: string): string {
  return `No meter for ${firstName}. Touchpoints are still kept.`
}

/** "Switched on by Dana on Dec 5" (the day in the viewer's time zone); null when who or when is unknown. */
export function switchedByLine(
  on: boolean,
  byName: string | null,
  at: string | null,
  timeZone: string = "UTC"
): string | null {
  if (!byName || !at) return null
  const time = Date.parse(at)
  if (!Number.isFinite(time)) return null
  let day: string
  try {
    day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone }).format(new Date(time))
  } catch {
    day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(time))
  }
  return `Switched ${on ? "on" : "off"} by ${byName} on ${day}`
}

/** Bulk window title and confirm button. */
export function bulkTitle(count: number): string {
  return `Meter for ${people(count)}`
}

export function bulkConfirm(on: boolean): string {
  return on ? "Turn on" : "Turn off"
}

export const NO_METER = "No meter"
