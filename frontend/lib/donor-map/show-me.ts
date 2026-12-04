/**
 * "Show me" on the v2 donor map: typed words and four filters that narrow which people are on the map. One
 * rule (`matchesShowMe`) decides who is shown, and the dots, the legend counts, the panel's count and its list
 * are all read from what it keeps, so they cannot disagree. Pure: reading and writing storage is the caller's
 * job. Rules: `design-system/vantage/pages/donor-map.md` → "Show me".
 *
 * Inside one filter the choices add together (any of them); between filters every one must match. A filter
 * with nothing chosen lets everyone through. A filter the page cannot offer (the standing reads failed, the
 * team could not be read, the meter is off) is dropped by `usableShowMe` before matching.
 */

import { NO_OWNER } from "@/lib/donors-list/types"
import { normalise, tokens } from "@/lib/donors-list/show-me"

import { BAND_COUNT, bandOf } from "./bands"
import type { Band, Breaks } from "./bands"
import type { MapPerson, Stand } from "./types"

/** In the order the chips show, with the donors list's labels. */
export const STAND_CHOICES: readonly Stand[] = ["new", "none", "giving", "slipping", "quiet"]

export const BAND_CHOICES: readonly Band[] = [0, 1, 2, 3]

export { NO_OWNER }

export interface ShowMeState {
  /** Typed words: every word must be found in the name or the town. */
  q: string
  /** Empty: anyone. */
  stands: Stand[]
  /** Empty: anyone. */
  bands: Band[]
  /** A team member's user id, `NO_OWNER`, or null for anyone. */
  owner: string | null
  /** Only people with a full meter. */
  ready: boolean
}

export type PanelTab = "show" | "trip"

/** What the panel remembers for the browser tab, restored only on the way Back from a profile. */
export interface PanelMemory {
  tab: PanelTab
  showMe: ShowMeState
}

export const EMPTY_SHOW_ME: ShowMeState = { q: "", stands: [], bands: [], owner: null, ready: false }

export const DEFAULT_PANEL: PanelMemory = { tab: "trip", showMe: EMPTY_SHOW_ME }

export const PANEL_STATE_KEY = "vantage:v2:donor-map-panel"

const MAX_Q = 100
const MAX_OWNER = 64

/** A full meter: the same test as the map's "Ready" tag. */
export const isFull = (p: Pick<MapPerson, "meter">): boolean => p.meter !== null && p.meter.fill >= p.meter.capacity

/** True when anything narrows the map (words of two letters or more count; a stray letter does not). */
export function isNarrowed(s: ShowMeState): boolean {
  return tokens(s.q).length > 0 || s.stands.length > 0 || s.bands.length > 0 || s.owner !== null || s.ready
}

/** True when something is set, even a single letter: what Clear clears. */
export function hasAnything(s: ShowMeState): boolean {
  return s.q.trim() !== "" || s.stands.length > 0 || s.bands.length > 0 || s.owner !== null || s.ready
}

/** The state with the filters this page cannot offer dropped, so they never hide anyone. */
export function usableShowMe(
  s: ShowMeState,
  can: { stand: boolean; owners: ReadonlyArray<{ userId: string }> | null; meter: boolean }
): ShowMeState {
  const ownerOk =
    s.owner !== null && can.owners !== null && (s.owner === NO_OWNER || can.owners.some((o) => o.userId === s.owner))
  return {
    q: s.q,
    stands: can.stand ? s.stands : [],
    bands: s.bands,
    owner: ownerOk ? s.owner : null,
    ready: can.meter && s.ready,
  }
}

/** Whether one person is shown. `toks` is `tokens(state.q)`, worked out once by the caller. */
export function matchesShowMe(p: MapPerson, s: ShowMeState, toks: readonly string[], breaks: Breaks): boolean {
  if (toks.length > 0) {
    const hay = normalise(`${p.name} ${p.city ?? ""} ${p.state ?? ""}`)
    if (!toks.every((t) => hay.includes(t))) return false
  }
  if (s.stands.length > 0 && (p.stand === null || !s.stands.includes(p.stand))) return false
  if (s.bands.length > 0 && !s.bands.includes(bandOf(p.lifetimeGiving, breaks))) return false
  if (s.owner !== null) {
    if (s.owner === NO_OWNER ? p.assignedTo !== null : p.assignedTo !== s.owner) return false
  }
  if (s.ready && !isFull(p)) return false
  return true
}

const byName = (a: MapPerson, b: MapPerson): number =>
  a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.id.localeCompare(b.id)

/**
 * Everyone the state keeps, by name, or null when nothing narrows the map (everyone is shown). The caller
 * passes the state through `usableShowMe` first.
 */
export function showMePeople(people: readonly MapPerson[], s: ShowMeState, breaks: Breaks): MapPerson[] | null {
  if (!isNarrowed(s)) return null
  const toks = tokens(s.q)
  return people.filter((p) => matchesShowMe(p, s, toks, breaks)).sort(byName)
}

/** Everyone, by name: the list when nothing narrows it. */
export const byNameOrder = (people: readonly MapPerson[]): MapPerson[] => [...people].sort(byName)

const n = (x: number): string => x.toLocaleString("en-US")

/** "2,950 people on the map", or narrowed "128 of 2,950 people on the map". */
export function showMeCountLine(shown: number, total: number, narrowed: boolean): string {
  if (!narrowed) return `${n(total)} ${total === 1 ? "person" : "people"} on the map`
  return `${n(shown)} of ${n(total)} ${total === 1 ? "person" : "people"} on the map`
}

/** Adds the choice when it is off, removes it when on; kept in the order of `order`. */
export function toggleIn<T>(list: readonly T[], value: T, order: readonly T[]): T[] {
  const on = list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
  return order.filter((v) => on.includes(v))
}

// ── Remembered for the tab ──────────────────────────────────────────────────

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

function parseShowMe(o: unknown): ShowMeState {
  if (!isObject(o)) return { ...EMPTY_SHOW_ME }
  const stands = Array.isArray(o.stands) ? STAND_CHOICES.filter((c) => (o.stands as unknown[]).includes(c)) : []
  const bands = Array.isArray(o.bands) ? BAND_CHOICES.filter((c) => (o.bands as unknown[]).includes(c)) : []
  const owner = typeof o.owner === "string" && o.owner.length > 0 && o.owner.length <= MAX_OWNER ? o.owner : null
  return {
    q: typeof o.q === "string" ? o.q.slice(0, MAX_Q) : "",
    stands,
    bands: bands.slice(0, BAND_COUNT),
    owner,
    ready: o.ready === true,
  }
}

export function parsePanelMemory(raw: string | null): PanelMemory {
  if (raw === null) return { tab: DEFAULT_PANEL.tab, showMe: { ...EMPTY_SHOW_ME } }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return { tab: DEFAULT_PANEL.tab, showMe: { ...EMPTY_SHOW_ME } }
  }
  if (!isObject(data)) return { tab: DEFAULT_PANEL.tab, showMe: { ...EMPTY_SHOW_ME } }
  return { tab: data.tab === "show" ? "show" : "trip", showMe: parseShowMe(data.showMe) }
}

export function serialisePanelMemory(m: PanelMemory): string {
  return JSON.stringify(m)
}
