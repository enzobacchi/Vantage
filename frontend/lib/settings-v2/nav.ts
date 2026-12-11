/**
 * v2 Settings: which rows the side list shows to whom, and which page an address opens
 * (`design-system/vantage/pages/settings.md` → Release 3a). Pure; the screen is
 * `components/v2/settings/settings-v2.tsx`.
 */

import { FIELDS_HREF } from "@/lib/donor-setup/rules"
import { FUNDS_HREF } from "@/lib/giving/options"

export type SettingsRole = "owner" | "admin" | "member"

export type SettingsTab =
  | "profile"
  | "notifications"
  | "organization"
  | "team"
  | "billing"
  | "api-keys"
  | "audit-log"
  | "email-templates"
  | "year-end"

export type SettingsRow = { tab: SettingsTab; label: string }
export type SettingsGroup = { id: string; label: string; rows: readonly SettingsRow[] }

/** Today's pages that are moving to the screen where that work happens (3c). */
export const MOVING_TO: Partial<Record<SettingsTab, string>> = {
  "email-templates": "Mailings",
  "year-end": "Mailings",
}

const GROUPS: readonly SettingsGroup[] = [
  {
    id: "you",
    label: "You",
    rows: [
      { tab: "profile", label: "Profile" },
      { tab: "notifications", label: "Notifications" },
    ],
  },
  {
    id: "organisation",
    label: "Organisation",
    rows: [
      { tab: "organization", label: "Organisation" },
      { tab: "team", label: "Team" },
      { tab: "billing", label: "Billing" },
    ],
  },
  {
    id: "advanced",
    label: "Advanced",
    rows: [
      { tab: "api-keys", label: "API keys" },
      { tab: "audit-log", label: "Activity log" },
    ],
  },
  {
    id: "moving",
    label: "Moving soon",
    rows: [
      { tab: "email-templates", label: "Email templates" },
      { tab: "year-end", label: "Year-end statements" },
    ],
  },
]

/** A role as stored; anything unknown is the least a person may do. */
export function roleOf(raw: string | null | undefined): SettingsRole {
  return raw === "owner" || raw === "admin" ? raw : "member"
}

export function isManager(role: SettingsRole): boolean {
  return role === "owner" || role === "admin"
}

/** Whether a person with `role` may open `tab` at all (API keys are for owners and admins). */
export function mayOpen(tab: SettingsTab, role: SettingsRole): boolean {
  return tab !== "api-keys" || isManager(role)
}

/** The side list for `role`, groups with no rows left out. */
export function settingsGroups(role: SettingsRole): SettingsGroup[] {
  return GROUPS.map((group) => ({ ...group, rows: group.rows.filter((row) => mayOpen(row.tab, role)) })).filter(
    (group) => group.rows.length > 0
  )
}

const ALL_TABS = new Set<string>(GROUPS.flatMap((group) => group.rows.map((row) => row.tab)))

export function rowLabel(tab: SettingsTab): string {
  for (const group of GROUPS) for (const row of group.rows) if (row.tab === tab) return row.label
  return tab
}

/** Pages that have moved out of Settings (3b): the old address opens the sheet where the work is. */
export const MOVED: Readonly<Record<string, string>> = {
  "donation-options": FUNDS_HREF,
  "custom-fields": FIELDS_HREF,
}

/**
 * What `/settings?tab=` opens. A page that has moved answers with where it went. `integrations` is Connections, a page of its own with no list.
 * No tab is the list on a phone and Profile from 1024px (`implicit`: the screen shows both and
 * lets the width decide). An unknown tab, or one this person may not open, is Profile.
 */
export type SettingsView =
  | { kind: "connections" }
  | { kind: "moved"; href: string }
  | { kind: "page"; tab: SettingsTab; implicit: boolean }

export function settingsView(rawTab: string | null, role: SettingsRole): SettingsView {
  if (rawTab === "integrations") return { kind: "connections" }
  if (rawTab !== null && Object.hasOwn(MOVED, rawTab)) return { kind: "moved", href: MOVED[rawTab] }
  if (rawTab === null || rawTab === "") return { kind: "page", tab: "profile", implicit: true }
  if (ALL_TABS.has(rawTab) && mayOpen(rawTab as SettingsTab, role)) {
    return { kind: "page", tab: rawTab as SettingsTab, implicit: false }
  }
  return { kind: "page", tab: "profile", implicit: false }
}

/** The address of a Settings page. */
export function settingsHref(tab: SettingsTab): string {
  return `/settings?tab=${tab}`
}
