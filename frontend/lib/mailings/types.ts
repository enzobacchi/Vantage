/**
 * Experience v2 Mailings ("Email a group"): the shapes shared by the pure
 * rules, the database reads, the server actions and the screens. The rules
 * these describe are in `design-system/vantage/pages/mailings.md`.
 *
 * Nothing in this file touches the database or the network, so the browser can
 * import it freely.
 */

import type { MailingLimits } from "./caps"

// ── What an email is made of ────────────────────────────────────────────────

/** "branded" has the organisation's logo at the top; "plain" reads like a typed email. */
export const LOOKS = ["branded", "plain"] as const
export type Look = (typeof LOOKS)[number]

/** Who the email says it is from: the signed-in person and the organisation, or the organisation alone. */
export const FROM_STYLES = ["person", "org"] as const
export type FromStyle = (typeof FROM_STYLES)[number]

export const SALUTATIONS = ["Hi", "Hello", "Dear"] as const
export type Salutation = (typeof SALUTATIONS)[number]

export const BLOCK_TYPES = ["greeting", "heading", "text", "image", "video", "button", "divider"] as const
export type BlockType = (typeof BLOCK_TYPES)[number]

interface BlockBase {
  /** Stable within one email; made in the browser (a UUID). */
  id: string
}

/** "Hi Maria," — the person's first name, or `fallback` when there is none. */
export interface GreetingBlock extends BlockBase {
  type: "greeting"
  salutation: Salutation
  fallback: string
}

export interface HeadingBlock extends BlockBase {
  type: "heading"
  text: string
}

/** Plain paragraphs: a blank line starts a new one; typed web addresses become links. */
export interface TextBlock extends BlockBase {
  type: "text"
  text: string
}

/** A picture held in the organisation's own folder of the `mailing-images` bucket. */
export interface ImageBlock extends BlockBase {
  type: "image"
  url: string
  /** Required: what the picture shows, for people who cannot see it. */
  alt: string
  /** Optional link the picture opens. */
  href: string | null
  /** The uploaded picture's own size in pixels, when known. */
  width: number | null
  height: number | null
}

/** A YouTube link, shown as the video's cover picture and a button. */
export interface VideoBlock extends BlockBase {
  type: "video"
  url: string
  /** The button's words, e.g. "Watch the video". */
  label: string
}

export interface ButtonBlock extends BlockBase {
  type: "button"
  label: string
  href: string
}

export interface DividerBlock extends BlockBase {
  type: "divider"
}

export type Block = GreetingBlock | HeadingBlock | TextBlock | ImageBlock | VideoBlock | ButtonBlock | DividerBlock

// ── Who it goes to ──────────────────────────────────────────────────────────

/** One choice at a time. Dates are "YYYY-MM-DD", both ends included. */
export type AudienceGroup =
  | { kind: "everyone" }
  | { kind: "gave_between"; from: string; to: string }
  | { kind: "tag"; tagId: string }
  | { kind: "owner"; userId: string }
  /** The last gift on record falls in the previous calendar year (the donors list's rule). */
  | { kind: "gave_last_year_not_this" }
  | { kind: "major_gifts" }
  | { kind: "report"; reportId: string }

export type AudienceKind = AudienceGroup["kind"]

export interface Audience {
  group: AudienceGroup | null
  /** Donors unticked in "See who they are". */
  excludedDonorIds: string[]
  /** Up to 20 typed addresses that are not tied to a donor record. */
  extraEmails: string[]
}

export const EMPTY_AUDIENCE: Audience = { group: null, excludedDonorIds: [], extraEmails: [] }

/** A donor a group returned, before anyone is left out. From the database, by organisation. */
export interface Candidate {
  donorId: string
  /** Display name, never empty. */
  name: string
  firstName: string | null
  email: string | null
}

/** One email that will be sent: one per address. */
export interface Recipient {
  /** As it will be sent to (trimmed). */
  email: string
  /** Lower-cased `email`: the key used for de-duplication and the do-not-email list. */
  key: string
  /** The name shown in lists. For a typed address, the address itself. */
  name: string
  firstName: string | null
  /** Every donor record carrying this address; empty for a typed address. */
  donorIds: string[]
}

/** Why people in the group will not get the email. Counts are donors, except `extraInvalid`. */
export interface LeftOut {
  noEmail: number
  invalidEmail: number
  optedOut: number
  /** Unticked by the person writing. */
  excluded: number
  /** Donors sharing an address with someone already counted (they still get one email between them). */
  sharedAddress: number
  /** Typed addresses that are not valid addresses. */
  extraInvalid: number
}

export interface ResolvedAudience {
  recipients: Recipient[]
  leftOut: LeftOut
  /** More than the per-email cap. `recipients` is still the full list. */
  overCap: boolean
}

// ── Who it comes from ───────────────────────────────────────────────────────

/** The organisation's sending details, as stored. */
export interface SenderSettings {
  /** The organisation's name as donors see it. */
  senderName: string
  postalAddress: string
  givingUrl: string | null
  /** The local part of the organisation's Vantage mail address. */
  slug: string
  /** The organisation's own mail domain, once it is verified with the mail service; else null. */
  ownDomain: string | null
}

/** The three header values of one email. */
export interface SenderIdentity {
  fromName: string
  fromEmail: string
  replyTo: string
}

// ── Stored states ───────────────────────────────────────────────────────────

/**
 * `draft` → `sending` (recipients written; sending in batches while the page is
 * open) → `sent`, or `stopped` when someone pressed Stop. "Paused" is not
 * stored: it is a `sending` email nobody is sending right now.
 */
export const MAILING_STATUSES = ["draft", "sending", "stopped", "sent"] as const
export type MailingStatus = (typeof MAILING_STATUSES)[number]

/**
 * `queued` → `sending` (handed to one caller) → `sent` | `failed`.
 * `unconfirmed`: handed out, never confirmed, and too old to retry safely; never re-sent automatically.
 * `cancelled`: still queued when the email was stopped.
 * `delivered` | `bounced` | `complained` arrive with delivery results (a later release).
 */
export const RECIPIENT_STATUSES = [
  "queued",
  "sending",
  "sent",
  "failed",
  "unconfirmed",
  "cancelled",
  "delivered",
  "bounced",
  "complained",
] as const
export type RecipientStatus = (typeof RECIPIENT_STATUSES)[number]

export const OPT_OUT_REASONS = ["unsubscribed", "bounced", "complained", "manual"] as const
export type OptOutReason = (typeof OPT_OUT_REASONS)[number]

// ── What the screens receive ────────────────────────────────────────────────

export interface RecipientCounts {
  total: number
  queued: number
  /** Handed out and not yet confirmed. */
  sending: number
  /** Sent, including any later marked delivered, bounced or complained. */
  sent: number
  failed: number
  unconfirmed: number
  cancelled: number
}

export const ZERO_COUNTS: RecipientCounts = {
  total: 0,
  queued: 0,
  sending: 0,
  sent: 0,
  failed: 0,
  unconfirmed: 0,
  cancelled: 0,
}

/** One row of the Mailings lists. Timestamps are ISO strings. */
export interface MailingSummary {
  id: string
  subject: string
  status: MailingStatus
  /** "Everyone with an email address", "People tagged Board", …; "" when no group is chosen. */
  audienceLabel: string
  counts: RecipientCounts
  updatedAt: string
  /** When sending started; null for a draft. */
  queuedAt: string | null
  finishedAt: string | null
  /** The first name of who sent it; null for a draft or when unknown. */
  sentByName: string | null
}

export interface MailingsHomeData {
  /** False when the mail domain is not configured on this server or the tables are missing. */
  configured: boolean
  /** Owner or admin. */
  canSend: boolean
  orgName: string
  /** Null until an owner or admin has filled in the sending details. */
  sender: SenderSettings | null
  drafts: MailingSummary[]
  /** `sending` emails: paused, or being sent in another tab. */
  active: MailingSummary[]
  /** `sent` and `stopped`, newest first. */
  sent: MailingSummary[]
}

export interface PickOption {
  id: string
  name: string
}

/** What the group picker can offer in this organisation. */
export interface AudienceOptions {
  tags: PickOption[]
  /** Team members; `id` is the user id. */
  owners: PickOption[]
  /** Saved reports the Reports screen can run again (never a fixed copy). */
  reports: PickOption[]
}

export interface MailingContent {
  subject: string
  look: Look
  fromStyle: FromStyle
  blocks: Block[]
  audience: Audience
}

export interface MailingDetail extends MailingContent {
  id: string
  status: MailingStatus
  audienceLabel: string
  counts: RecipientCounts
  /** Why people were left out, as frozen when sending started; null for a draft. */
  leftOut: LeftOut | null
  /** The identity it was sent as, frozen when sending started; null for a draft. */
  sentAs: SenderIdentity | null
  /**
   * The name, logo and postal address the email carries, frozen when sending
   * started; null for a draft. A sent email is shown with these, not with
   * today's sending details.
   */
  sentOrg: { name: string; logoUrl: string | null; postalAddress: string } | null
  updatedAt: string
  queuedAt: string | null
  finishedAt: string | null
  sentByName: string | null
}

/** Everything the one-email screen needs besides the email itself. */
export interface MailingEditorData {
  mailing: MailingDetail
  /**
   * Set when this email is a year-end statement send: its year, its name in
   * lists, and one statement exactly as it was frozen (the first recipient by
   * name; null when it cannot be read). Null for a group email.
   */
  statement: { year: number; title: string; previewName: string | null; previewHtml: string | null } | null
  configured: boolean
  canSend: boolean
  viewer: { userId: string; name: string; email: string }
  org: { name: string; logoUrl: string | null }
  sender: SenderSettings | null
  /** The identity each from-style would send as, for the line under the choice. */
  identities: Record<FromStyle, SenderIdentity> | null
  options: AudienceOptions
  /** Prefix every uploaded picture's address must start with (this organisation's folder). */
  imageBase: string
  /** Group emails this organisation has sent this calendar month (UTC), for the cap sentence. */
  sentThisMonth: number
  /** This organisation's limits: the free trial's small allowance, or the full ones on a chosen plan. */
  limits: MailingLimits
}

/** One person in "See who they are". */
export interface AudiencePerson {
  key: string
  email: string
  name: string
  donorIds: string[]
}

export interface AudiencePreview {
  /** How many emails would go. */
  count: number
  leftOut: LeftOut
  overCap: boolean
  /** Everyone who would get it, by name. */
  people: AudiencePerson[]
  /** People unticked by the writer, so they can be ticked again. */
  excluded: AudiencePerson[]
}

/** One row of a sent email's people list. */
export interface RecipientRow {
  id: string
  email: string
  name: string
  status: RecipientStatus
  /** Why it failed, in plain words; null otherwise. */
  error: string | null
}

/** What one call of the batch sender did. */
export interface BatchProgress {
  counts: RecipientCounts
  /** Nothing is left to send or confirm. */
  done: boolean
  status: MailingStatus
}
