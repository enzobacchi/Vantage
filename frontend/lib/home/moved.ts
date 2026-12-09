import type { NavView } from "@/lib/app-shell"

/**
 * "Where things moved": a panel on Home for an organisation that used the old interface and was
 * then moved to this one. Pure rules and every word; the panel is
 * `components/v2/home/moved-panel.tsx`.
 */

const DAY_MS = 24 * 60 * 60 * 1000
/** An organisation switched within a day of being made never used the old interface. */
export const MOVED_MIN_AGE_MS = DAY_MS
/** The panel is offered for this long after the move, then gone for good. */
export const MOVED_WINDOW_MS = 30 * DAY_MS

export interface MovedState {
  /** When the organisation was made (ISO), or null if unknown. */
  orgCreatedAt: string | null
  /** When `experience_v2` was switched on for it (ISO), or null when it has no switch row. */
  v2Since: string | null
}

/**
 * True for an organisation that existed for more than a day before it was moved, for 30 days
 * after the move. Anything unknown or unreadable answers false: a panel about the old menu must
 * never reach an organisation that never saw it.
 */
export function shouldShowMoved(state: MovedState, now: Date): boolean {
  if (!state.orgCreatedAt || !state.v2Since) return false
  const created = Date.parse(state.orgCreatedAt)
  const since = Date.parse(state.v2Since)
  const at = now.getTime()
  if (!Number.isFinite(created) || !Number.isFinite(since)) return false
  if (since - created <= MOVED_MIN_AGE_MS) return false
  return at >= since && at - since < MOVED_WINDOW_MS
}

export type MovedTarget =
  | { kind: "view"; view: NavView }
  | { kind: "href"; href: string }
  | { kind: "capture" }

export interface MovedItem {
  id: string
  /** What it was called in the old menu. */
  was: string
  /** What to press now. */
  now: string
  /** One short line under it. */
  hint: string
  /** Under 768px, where the menu is a bottom bar with a More sheet: other words when the place differs. */
  phone?: { now?: string; hint?: string }
  target: MovedTarget
}

export const MOVED_TITLE = "Where things moved"
export const MOVED_INTRO =
  "Vantage has a new look. Your donors, gifts, reports and connections are all here; a few things have new names."

export const MOVED_ITEMS: readonly MovedItem[] = [
  { id: "home", was: "Dashboard", now: "Home", hint: "Who needs you today, then your week.", target: { kind: "view", view: "dashboard" } },
  { id: "donors", was: "Donor CRM", now: "Donors", hint: "Tasks sits just under it in the menu.", phone: { hint: "Tasks is under More." }, target: { kind: "view", view: "donor-crm" } },
  { id: "map", was: "Donor Map", now: "Donors, then Map", hint: "Switch between List and Map at the top of Donors.", target: { kind: "view", view: "donor-map" } },
  { id: "giving", was: "Donations", now: "Giving", hint: "Log a gift sits just under it in the menu.", phone: { hint: "Log a gift is under More." }, target: { kind: "view", view: "donations" } },
  { id: "major-gifts", was: "Pipeline", now: "Major gifts", hint: "Who is ready to ask, and the asks in motion.", phone: { now: "More, then Major gifts" }, target: { kind: "href", href: "/dashboard/pipeline" } },
  { id: "reports", was: "Saved Reports", now: "Reports", hint: "Every report you saved is there.", phone: { now: "More, then Reports" }, target: { kind: "view", view: "saved-reports" } },
  { id: "connections", was: "Integrations", now: "Connections", hint: "QuickBooks, Gmail and spreadsheets.", phone: { now: "More, then Connections" }, target: { kind: "href", href: "/settings?tab=integrations" } },
  { id: "scout", was: "Search and Scout", now: "The bar at the top", hint: "Find a donor, ask Scout or log a touchpoint from any page.", phone: { now: "Capture, in the bar at the bottom" }, target: { kind: "capture" } },
]

/** localStorage key that remembers "Got it" for one organisation in this browser. */
export function movedHiddenKey(orgId: string): string {
  return `vantage-v2-moved-hidden:${orgId}`
}
