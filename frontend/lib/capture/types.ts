/**
 * Capture (v2): one note in, one card per touchpoint to review, Save all, Undo.
 * Shared types for the pure modules, the server and the screen.
 * See design-system/vantage/pages/capture.md.
 */

/** Limits. */
export const MAX_NOTE_CHARS = 2000
export const MAX_CARDS = 10
/** "Which Ruth?" lists at most this many people; the rest are reached through "Someone else". */
export const MAX_CANDIDATES = 5
export const MAX_REMEMBER_CHARS = 280
export const MAX_FOLLOW_UP_WHAT_CHARS = 200
export const MAX_WORDS_CHARS = 2000
/** How far back a touchpoint may be dated. */
export const MAX_HAPPENED_DAYS_AGO = 90

/**
 * One person of the organisation, as the name index needs it. `otherNames` are the donor's other
 * name fields (first name, last name, first and last together, household greeting): every one of
 * them is hidden from the model as well.
 */
export type IndexPerson = { id: string; displayName: string; otherNames?: string[] }

/** A person as a card shows them (and as "Which Ruth?" explains them). */
export type CapturePerson = {
  id: string
  name: string
  town: string | null
  lastGift: { amount: number; date: string } | null
  /** ISO timestamp of the last personal touchpoint, for ordering candidates. */
  lastTouchpointAt: string | null
}

/** An open follow-up (a pending `interactions` task) due on or before today. */
export type DueCheckIn = { interactionId: string; subject: string; dueDate: string }

/** A placeholder put into the note before the model sees it. */
export type Placeholder = {
  /** "[PERSON_1]", "[EMAIL_1]", "[PHONE_1]". */
  token: string
  kind: "person" | "email" | "phone"
  /** The words the person typed, first occurrence, as typed. */
  typed: string
  /** For a person placeholder: everyone the typed words could be. */
  personIds: string[]
  /**
   * A person placeholder for a name that is also an everyday word ("Will", "grace", "May") where the
   * note does not make clear it is a name. The model is told it may be the ordinary word.
   */
  maybeWord?: boolean
}

/** The model's answer, after its shape was checked (see prompt.ts). */
export type ModelTouchpoint = {
  /** Placeholders ("[PERSON_1]") or, for someone not in the list, the words. */
  people: string[]
  kind: string
  happened: { phrase: string | null; date: string | null }
  /** An exact excerpt of the (placeholdered) note. */
  words: string
  remember: string | null
  /** A plan for later with no contact that happened: only its follow-up is saved. */
  planOnly: boolean
  followUp: { what: string; phrase: string | null; date: string | null } | null
}

export type ModelAnswer = {
  heardNothing: boolean
  giftMentioned: boolean
  touchpoints: ModelTouchpoint[]
}

/** Who a card is about. */
export type CardPerson =
  | { status: "matched"; personId: string; typed: string }
  /** `candidateIds`: at most MAX_CANDIDATES, most recently in touch first. `matchCount`: everyone the words matched. */
  | { status: "choose"; typed: string; candidateIds: string[]; matchCount: number }
  | { status: "missing"; typed: string }

/** One card on the review screen. Everything it will save is here. */
export type CaptureCard = {
  /** Stable key for the screen and for save results ("c1", "c2"…). */
  key: string
  person: CardPerson
  /**
   * A plan for later, not a contact ("Will call Vanessa tomorrow"): the card shows no kind, points,
   * meter, detail or check-in, and Save writes only its follow-up task.
   */
  planOnly: boolean
  kindKey: string
  /** YYYY-MM-DD, the user's local day it happened. */
  happenedOn: string
  /** Your words for this touchpoint, real names restored as you typed them. */
  words: string
  remember: string | null
  followUp: { what: string; date: string } | null
  /** True when the follow-up date was in the past and was dropped. */
  followUpDroppedPast: boolean
  /** The person's single due check-in, when there is exactly one. Set once a person is chosen. */
  checkIn: DueCheckIn | null
  checkInTicked: boolean
}

/** Meter numbers per person, before this note. Absent person = no meter shown. */
export type MeterBefore = Record<string, { fill: number; capacity: number }>

/** What `readCaptureV2` returns to the screen. */
export type CaptureRead = {
  cards: CaptureCard[]
  /** Everyone a card names or offers as a candidate. */
  people: Record<string, CapturePerson>
  /** Due check-ins for every person in `people` (only people with exactly one are ever ticked). */
  dueCheckIns: Record<string, DueCheckIn[]>
  /** Null when the touchpoint meter is off for the organisation. */
  meters: MeterBefore | null
  heardNothing: boolean
  giftMentioned: boolean
  /** The model heard more than MAX_CARDS; only the first MAX_CARDS are cards. */
  tooMany: boolean
}

/** One card as the screen sends it to `saveCaptureV2`. */
export type SaveCard = {
  key: string
  personId: string
  /** Only `followUp` is written; `kindKey`, `happenedOn` and `words` are not saved. */
  planOnly: boolean
  kindKey: string
  happenedOn: string
  words: string
  remember: string | null
  followUp: { what: string; date: string } | null
  checkInId: string | null
}

export type SaveInput = { saveId: string; timeZone: string; cards: SaveCard[] }

/** What one card wrote. */
export type CardWritten = {
  key: string
  /** Null for a plan-only card, which writes only its follow-up. */
  touchpointId: string | null
  /** created_at of the touchpoint (of the follow-up, for a plan-only card), exactly; the note carries the same stamp. */
  touchpointCreatedAt: string
  noteId: string | null
  followUpId: string | null
  checkInId: string | null
}

export type SaveResult = {
  written: CardWritten[]
  failed: { key: string; reason: string }[]
}

export type UndoInput = { saveId: string; written: CardWritten[] }
