/**
 * Shapes shared by the v2 Campaigns screen (`design-system/vantage/pages/campaigns.md`).
 * Dates are local "YYYY-MM-DD" days. Money is dollars as a number.
 */

export type IsoDate = string

/** The largest gift inside a campaign's dates. */
export type LargestGift = {
  amount: number
  date: IsoDate | null
  /** Null when the gift has no donor, or the donor is gone. */
  donorId: string | null
  /** Null when there is no donor or the gift is marked anonymous. */
  donorName: string | null
  anonymous: boolean
}

/** A campaign label with its totals inside its own dates. */
export type Campaign = {
  id: string
  name: string
  goal: number | null
  startsOn: IsoDate | null
  endsOn: IsoDate | null
  /** Sum of the tagged gifts inside the dates; equals the Giving list's sum. */
  raised: number
  /** Number of those gifts (rows, as the Giving list counts them). */
  gifts: number
  /** Different donors among them. */
  people: number
  largest: LargestGift | null
  firstGiftOn: IsoDate | null
  lastGiftOn: IsoDate | null
}

/** One day's gifts to a campaign, inside its dates. Days with no gift are absent. */
export type DayTotal = {
  day: IsoDate
  amount: number
  gifts: number
}

export type Phase = "upcoming" | "running" | "finished"

/** One person who gave in the same dates last year and not since the campaign started. */
export type PriorYearPerson = {
  donorId: string
  name: string
  /** What they gave in last year's dates. */
  total: number
  gifts: number
  largestAmount: number
  largestDate: IsoDate
  /** Meter full. Always false when the touchpoint meter is off. */
  ready: boolean
}

export type PriorYearList = {
  /** Everyone on the list, not only the rows loaded. */
  people: number
  /** What all of them gave in last year's dates. */
  total: number
  /** Last year's dates. */
  from: IsoDate
  to: IsoDate
  rows: PriorYearPerson[]
}

export type Section<T> = { ok: true; data: T } | { ok: false }

export type CampaignsData = {
  today: IsoDate
  /** Every campaign label of the organisation. */
  campaigns: Campaign[]
  /** The campaign opened in full, or null when none has a goal or a date. */
  leadId: string | null
  /** The lead's days; null when the lead has no goal or lacks a date. */
  days: Section<DayTotal[]> | null
  /** The last-year list; null when it does not apply to the lead. */
  priorYear: Section<PriorYearList> | null
  features: { meter: boolean; quickLog: boolean }
}

export type CampaignsResult =
  | { ok: true; data: CampaignsData }
  | { ok: false; reason: "unauthorized" | "disabled" | "setup" | "error" }

export type PriorYearPageResult =
  | { ok: true; rows: PriorYearPerson[] }
  | { ok: false; reason: "unauthorized" | "disabled" | "setup" | "error" }

/** What the campaign window sends: raw text, exactly as typed. */
export type CampaignInput = {
  name: string
  goal: string
  startsOn: string
  endsOn: string
}

export type CampaignField = keyof CampaignInput

/** Checked values, ready to save. */
export type CampaignValues = {
  name: string
  goal: number | null
  startsOn: IsoDate | null
  endsOn: IsoDate | null
}

export type SaveCampaignResult =
  | { ok: true; id: string; name: string; created: boolean }
  | { ok: false; reason: "invalid"; errors: Partial<Record<CampaignField, string>> }
  | { ok: false; reason: "unauthorized" | "disabled" | "duplicate" | "not_found" | "setup" | "error" }

/** How many people one page of the last-year list holds. */
export const PRIOR_YEAR_PAGE = 50
