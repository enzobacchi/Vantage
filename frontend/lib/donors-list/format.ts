/** Words for the donors list's cells and lines. Pure; `today` is always passed in. */

import { money, shortDate } from "@/lib/donor-profile/format"
import { getInitials } from "@/lib/app-shell"

import type { MeterReading, OwnerOption, Stand } from "./types"
import type { IndexRow } from "./types"

const count = (n: number): string => n.toLocaleString("en-US")

export function peopleCount(n: number): string {
  if (n === 0) return "No one yet"
  if (n === 1) return "1 person or organisation"
  return `${count(n)} people and organisations`
}

export function showingLine(a: {
  from: number
  to: number
  total: number
  orgTotal: number
  /** The list may have more people than were read: no totals are stated. */
  incomplete?: boolean
}): string {
  if (a.total === 0) return ""
  if (a.incomplete) return `Showing ${count(a.from)}–${count(a.to)}`
  const line = `Showing ${count(a.from)}–${count(a.to)} of ${count(a.total)}`
  return a.total !== a.orgTotal ? `${line} (${count(a.orgTotal)} in all)` : line
}

export function townOf(row: Pick<IndexRow, "city" | "state">): string | null {
  const parts = [row.city, row.state].map((p) => (p ?? "").trim()).filter((p) => p !== "")
  return parts.length > 0 ? parts.join(", ") : null
}

export function lastGiftCell(amount: number | null, date: string | null, today: string): string {
  if (date === null) return "—"
  const day = shortDate(date, today)
  return amount === null ? day : `${money(amount)} · ${day}`
}

/** Null while the figure is still loading. */
export function givenCell(amount: number | undefined, stand: Stand): string | null {
  if (amount === undefined) return null
  return stand === "none" ? "—" : money(amount)
}

export function ownerLabel(
  assignedTo: string | null,
  owners: readonly OwnerOption[],
  viewerId: string
): { text: string; muted: boolean } {
  if (assignedTo === null) return { text: "No one yet", muted: true }
  if (assignedTo === viewerId) return { text: "You", muted: false }
  const owner = owners.find((o) => o.userId === assignedTo)
  const first = owner?.name.trim().split(/\s+/)[0]
  return first ? { text: first, muted: false } : { text: "No one yet", muted: true }
}

export function initialsOf(name: string): string {
  return getInitials(name, "")
}

export function meterText(m: MeterReading): string {
  const capacity = Math.round(m.capacity)
  const fill = Math.min(Math.round(m.fill), capacity)
  return m.fill >= m.capacity ? `${fill} of ${capacity} · Ready` : `${fill} of ${capacity}`
}

export function meterPercent(m: MeterReading): number {
  if (!(m.capacity > 0)) return 0
  return Math.max(0, Math.min(100, Math.round((m.fill / m.capacity) * 100)))
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True for a donor id as the database writes it. An id from the address is checked before it is used in a link. */
export function isDonorId(value: string): boolean {
  return UUID.test(value)
}

const PLAIN_EMAIL = /^[^\s@?&#,;:<>"]+@[^\s@?&#,;:<>"]+$/

/** A mail link for one plain address; null for anything that could add recipients, a subject or a body. */
export function mailtoHref(email: string): string | null {
  const address = email.trim()
  return PLAIN_EMAIL.test(address) ? `mailto:${address}` : null
}
