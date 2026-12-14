/**
 * Experience v2 donors list: the shapes shared by the pure rules, the database
 * reads, the server actions and the screen. The rules these describe are in
 * `design-system/vantage/pages/donors.md`. All dates are local "YYYY-MM-DD"
 * strings in the viewer's time zone unless a comment says otherwise.
 */

import type { NoteView } from "@/lib/donor-profile/types"
import type { GiftRecord, MeterReading } from "@/lib/home/types"
import type { TouchpointKind } from "@/lib/meter/rules"
import type { ColumnId } from "@/lib/catalogue/parts"
import type { Criteria } from "@/lib/reports-v2/types"

export type { MeterReading }

// ── The index ───────────────────────────────────────────────────────────────

/** One donor in the light index sent to the browser. No email, phone or street address. */
export interface IndexRow {
  id: string
  /** Display name, never empty (the unnamed fallback when the record has none). */
  name: string
  donorType: string
  city: string | null
  state: string | null
  lastGiftDate: string | null
  lastGiftAmount: number | null
  /** The stored lifetime total, the figure the Lifetime giving column and the map show. Null when there is none. */
  lifetime: number | null
  /** The team member's user id, or null when no one looks after them. */
  assignedTo: string | null
}

// ── Where they stand ────────────────────────────────────────────────────────

/** In the order the rule checks them: new, none, slipping, quiet, giving. */
export type Stand = "new" | "none" | "slipping" | "quiet" | "giving"

/** The earliest gift on record, of any amount. */
export interface FirstGift {
  date: string
  amount: number | null
}

/**
 * The organisation-wide figures the labels and suggestions need, as sent to
 * the browser (plain JSON).
 */
export interface Standing {
  /** Donors whose first gift on record falls in (today − 6 months, today]. */
  firstGifts: Record<string, FirstGift>
  /** Donors Home's rule calls a monthly giver who stopped. */
  monthlyStopped: string[]
  /** Donors with at least one point logged; null when `touchpoint_meter` is off. */
  meters: Record<string, MeterReading> | null
}

/** `Standing` prepared for the pure rules. */
export interface StandContext {
  today: string
  firstGifts: Readonly<Record<string, FirstGift>>
  monthlyStopped: ReadonlySet<string>
  meters: Readonly<Record<string, MeterReading>> | null
}

// ── Finding people ──────────────────────────────────────────────────────────

export type ChipKey = "everyone" | "biggest_givers" | "lapsed_this_year" | "first_this_month" | "ready_or_close" | "slipping"

export type SortKey =
  | "last_gift_desc"
  | "last_gift_asc"
  | "name_asc"
  | "name_desc"
  | "meter_desc"
  | "lifetime_desc"
  | "lifetime_asc"
  | "given_desc"
  | "given_asc"

/** Everyone's total for this calendar year, by donor id; someone who gave nothing is left out. */
export type GivenTotals = Readonly<Record<string, number>>

export interface TagOption {
  id: string
  name: string
}

export interface OwnerOption {
  userId: string
  name: string
}

/** The owner filter's value for "no one looks after them". */
export const NO_OWNER = "none"

/** A tag or owner the typed words point at, offered as a suggestion. */
export type FilterSuggestion =
  | { kind: "tag"; tagId: string; label: string }
  | { kind: "owner"; owner: string; label: string }

/**
 * The list chosen on Donors. `id` with both nulls: a saved list as stored. `id` with a value in
 * either field: that field has unsaved changes (null still means "as stored"). `id` null: a new
 * list that was never saved; then both fields hold values.
 */
export type ListChoice = { id: string | null; criteria: Criteria | null; columns: ColumnId[] | null }

/** Everything that decides which rows show; also what is remembered for the tab. */
export interface ListState {
  q: string
  chip: ChipKey
  tagId: string | null
  /** A user id, `NO_OWNER`, or null for anyone. */
  owner: string | null
  sort: SortKey
  /** Zero-based. */
  page: number
  /** The saved list chosen, if any. */
  list: ListChoice | null
}

export interface QueryResult {
  /** Every row that matches, in order. */
  matching: IndexRow[]
  /** The rows of the (clamped) page. */
  rows: IndexRow[]
  /** The page actually shown, after clamping. */
  page: number
  /** 1-based positions for "Showing 1–50 of 180"; both 0 when nothing matches. */
  from: number
  to: number
  total: number
}

// ── The preview ─────────────────────────────────────────────────────────────

export interface PreviewTouchpoint {
  id: string
  /** "Coffee", "Email"… */
  what: string
  /** "Nov 18", or "Nov 18, 2025" outside the current year. */
  when: string
  /** Who logged it, when the row has an author. */
  who: string | null
}

export interface DonorPreview {
  donorId: string
  name: string
  email: string | null
  /** Scout's one line, built from numbers. */
  scoutLine: string
  /** Null when `touchpoint_meter` is off or nothing has been logged. */
  meter: MeterReading | null
  /** The three newest saved notes. */
  notes: NoteView[]
  /** The three newest touchpoints. */
  touchpoints: PreviewTouchpoint[]
}

/** What `previewLine` needs: one donor's numbers, already read. */
export interface PreviewLineInput {
  donorId: string
  name: string
  today: string
  stand: Stand
  /** Null when the meter is off or nothing has been logged. */
  meter: MeterReading | null
  /** The organisation's touchpoint kinds, for "one coffee from ready". */
  kinds: readonly TouchpointKind[]
  /** Gifts of roughly the last 36 months, any order. */
  recentGifts: readonly GiftRecord[]
  /** From the donor record. */
  lastGift: { date: string; amount: number } | null
  /** Set when the stand is "new". */
  firstGift: FirstGift | null
  givenThisYear: number
  /** The newest touchpoint: its label ("Coffee") and day. */
  lastTouchpoint: { label: string; date: string } | null
}

// ── Export and email ────────────────────────────────────────────────────────

/** The fields v1's CSV export writes, plus what the email window needs. */
export interface ExportRow {
  id: string
  externalId: string | null
  name: string
  email: string | null
  state: string | null
  billingAddress: string | null
  totalLifetimeValue: number | null
  lastDonationDate: string | null
  lastDonationAmount: number | null
  notes: string | null
  customFields: Record<string, unknown>
}

// ── Add a person ────────────────────────────────────────────────────────────

export interface AddPersonInput {
  kind: "individual" | "corporate" | "school" | "church"
  firstName?: string
  lastName?: string
  /** Organisations only. */
  organisationName?: string
  email?: string
  phone?: string
  address?: string
  city?: string
  state?: string
  zip?: string
}
