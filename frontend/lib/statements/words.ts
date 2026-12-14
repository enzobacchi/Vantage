/**
 * Year-end statements on Mailings: every sentence, on the screen and in the
 * email. Pure.
 */

import type { MailingLimits } from "@/lib/mailings/caps"
import { mailingDate } from "@/lib/mailings/format"

import type { StatementPerson } from "./rules"

export const STATEMENTS_HREF = "/dashboard/mailings?tab=statements"

const grouped = (n: number): string => n.toLocaleString("en-US")
const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim()

export const STATEMENT_WORDS = {
  tab: "Year-end statements",
  about: "Every giver gets one statement of last year's giving for their tax records.",
  membersLine: "Only owners and admins can send statements. You can look, and send yourself a test.",
  notSetUp: "Year-end statements are still being set up.",
  loadFailed: "Couldn't load this.",
  tryAgain: "Try again",

  yearTitle: "Which year",
  yearLabel: "Year",

  whoTitle: "Who gets one",
  everyoneReady: "Everyone ready",
  clear: "Clear",
  nobody: "Nobody to send a statement to for this year.",
  unsubscribed: "Unsubscribed from group email",
  showMore: "Show more",
  find: "Find someone",

  secondCopyTitle: "Send a second copy?",
  secondCopyYes: "Send a second copy",
  cancel: "Cancel",

  saysTitle: "What it says",
  saysAbout:
    "The statement is built from your records, not typed: your logo and name, the person's name and address, every gift, the total, your tax ID and tax wording.",
  noteLabel: "A note from you (optional)",
  noteHint: "Shown above the gifts on every statement.",
  subjectLabel: "Subject",
  missingTaxId: "Your statements won't show a tax ID. Add it in Settings → Organisation.",
  taxLink: "Settings → Organisation",

  sendTitle: "Check and send",
  show: "Show",
  showNone: "Tick someone to see their statement.",
  previewFailed: "Couldn't build this statement.",
  previewTitle: "Preview of the statement",
  test: "Send me a test",
  testing: "Sending a test…",
  testAbout: "Goes only to you, marked [Test].",
  testSent: "Test sent to",
  beforeSend: "Before you can send",
  noRecall: "They cannot be called back once they have gone.",
  goBack: "Go back",
  sendNow: "Send now",
  backToList: "Back to year-end statements",
  sentTitle: "Sent",
  activeTitle: "Still sending",
  continue: "Continue",
  open: "Open",
  senderNeeded: "Fill in the sending details first.",
  senderLink: "Go to Group emails",
  notConfigured: "Group email is not set up here yet, so statements can't be sent.",

  // In the email.
  total: "Total",
  dateCol: "Date",
  fundCol: "Fund",
  amountCol: "Amount",
  dafHeading: "Through a donor-advised fund",
  dafWhy: "These gifts came through a donor-advised fund, and the fund's sponsor provides their tax receipt.",
  dafNotInTotal: "They are not included in the total above.",
  dafOnly: "Your gifts this year came through a donor-advised fund.",
  taxIdLabel: "Tax ID",
  noGoods: "No goods or services were provided in exchange for these gifts.",
} as const

// ── Money and dates ─────────────────────────────────────────────────────────

const USD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** "$1,234.50"; a refund is "-$10.00". */
export function money(amount: number): string {
  return USD.format(Object.is(amount, -0) ? 0 : amount)
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

/** A gift's day as stored ("2026-01-01" → "Jan 1, 2026"), never moved by a time zone. */
export function giftDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return iso
  const month = Number(m[2])
  const day = Number(m[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return iso
  return `${MONTHS[month - 1]} ${day}, ${m[1]}`
}

export function giftCountWord(n: number): string {
  if (n === 0) return "No gifts"
  return n === 1 ? "1 gift" : `${grouped(n)} gifts`
}

/** The quiet second line of a row for gifts through a donor-advised fund. */
export function dafLine(dafTotal: number, dafCount: number): string | null {
  return dafCount > 0 ? `+ ${money(dafTotal)} through a donor-advised fund` : null
}

// ── Subject, timeline, titles ───────────────────────────────────────────────

export function statementSubject(year: number, orgName: string): string {
  return `Your ${year} giving statement from ${oneLine(orgName)}`.slice(0, 150)
}

/** The 0-point entry on each person's timeline. */
export const timelineSubject = (year: number): string => `Year-end statement for ${year}`

/** A send's name in lists ("2026 year-end statements"). */
export const sendTitle = (year: number): string => `${year} year-end statements`

export const givingHeading = (year: number): string => `Your giving in ${year}`

/** Why the email arrived, in its footer. It has no Unsubscribe link. */
export function becauseLine(orgName: string, year: number): string {
  return `You're receiving this because you gave to ${oneLine(orgName)} in ${year}. It's a record for your taxes, so it is sent even if you've unsubscribed from group email.`
}

// ── The page ────────────────────────────────────────────────────────────────

export function yearLine(gave: number, withEmail: number, year: number): string {
  if (gave === 0) return `Nobody gave in ${year}.`
  const first = gave === 1 ? `1 person gave in ${year}.` : `${grouped(gave)} people gave in ${year}.`
  const second = withEmail === 0 ? "None has an email address." : withEmail === 1 ? "1 has an email address." : `${grouped(withEmail)} have an email address.`
  return `${first} ${second}`
}

export function noEmailLine(noEmail: number): string | null {
  if (noEmail <= 0) return null
  const who = noEmail === 1 ? "1 person has" : `${grouped(noEmail)} people have`
  return `${who} no email address. Printing statements comes later.`
}

export function stateWord(person: Pick<StatementPerson, "state" | "sentAt">, todayIso: string, timeZone: string): string {
  switch (person.state) {
    case "ready":
      return "Ready"
    case "no_email":
      return "No email address"
    case "held":
      return "Can't be emailed"
    case "unconfirmed":
      return "Not confirmed"
    case "sent": {
      const when = person.sentAt ? mailingDate(person.sentAt, todayIso, timeZone) : ""
      return when ? `Sent ${when}` : "Sent"
    }
  }
}

/** Under the list: how many are ticked, and how many emails that makes when people share an address. */
export function tickedLine(people: number, emails: number): string {
  if (people <= 0) return "Nobody ticked yet."
  const first = people === 1 ? "1 person ticked." : `${grouped(people)} people ticked.`
  return emails < people ? `${first} ${grouped(emails)} ${emails === 1 ? "email" : "emails"}, because some share an address.` : first
}

export const noteCount = (length: number, max: number): string => `${grouped(length)} of ${grouped(max)}`

/** Under the preview: whose statement it is. */
export const previewNote = (name: string): string => `This is the real statement for ${oneLine(name)}, built from your records.`

/** On a sent statement's own page: whose copy is shown. */
export const sentPreviewNote = (name: string): string => `The statement as it was sent to ${oneLine(name)}.`

export function sendLabel(people: number): string {
  if (people <= 0) return "Send statements"
  return people === 1 ? "Send 1 statement" : `Send ${grouped(people)} statements`
}

export const confirmTitle = (people: number): string => `${sendLabel(people)}?`

export function confirmBody(args: { year: number; fromName: string; people: number; emails: number; secondCopies: number }): string {
  const parts = [
    `Each person gets their own ${args.year} giving statement from ${oneLine(args.fromName)}.`,
    "People who unsubscribed from group email get theirs too.",
  ]
  if (args.emails < args.people) {
    parts.push(`People who share an address get one email between them (${grouped(args.emails)} ${args.emails === 1 ? "email" : "emails"} in all).`)
  }
  if (args.secondCopies > 0) {
    parts.push(args.people === 1 ? "It is a second copy." : `${grouped(args.secondCopies)} of them ${args.secondCopies === 1 ? "is a second copy" : "are second copies"}.`)
  }
  return parts.join(" ")
}

export function secondCopyBody(person: Pick<StatementPerson, "name" | "state" | "sentAt">, year: number, todayIso: string, timeZone: string): string {
  if (person.state === "sent") {
    const when = person.sentAt ? mailingDate(person.sentAt, todayIso, timeZone) : ""
    return when ? `${person.name} was sent their ${year} statement on ${when}.` : `${person.name} was already sent their ${year} statement.`
  }
  return `A ${year} statement for ${person.name} may already have arrived. We couldn't confirm it.`
}

// ── Limits ──────────────────────────────────────────────────────────────────

const LIFT = "Choose a plan to lift the limit."

/** Too many addresses for one send, or null. Statements go through group email, so its limits apply. */
export function statementCapSentence(emails: number, limits: MailingLimits): string | null {
  if (emails <= limits.perEmail) return null
  if (limits.trial) {
    return `On the free trial, statements can go to ${grouped(limits.perEmail)} addresses at a time. You've ticked ${grouped(emails)}. ${LIFT}`
  }
  return `Statements can go to ${grouped(limits.perEmail)} addresses at a time. You've ticked ${grouped(emails)}. Send them in two goes.`
}

/** Over the organisation's month, or null. */
export function statementMonthSentence(sentThisMonth: number, emails: number, limits: MailingLimits): string | null {
  const remaining = Math.max(0, limits.perMonth - sentThisMonth)
  if (emails <= remaining) return null
  if (limits.trial) {
    if (remaining === 0) return `Your free trial has used all ${grouped(limits.perMonth)} emails for this month. ${LIFT}`
    return `Your free trial has ${grouped(remaining)} of ${grouped(limits.perMonth)} emails left this month, and these statements need ${grouped(emails)}. ${LIFT}`
  }
  return `Your organisation has sent ${grouped(sentThisMonth)} of ${grouped(limits.perMonth)} emails this month, so only ${grouped(remaining)} more can go until next month. These statements need ${grouped(emails)}.`
}

// ── Refusals ────────────────────────────────────────────────────────────────

export type StatementRefusal =
  | "unauthorized"
  | "disabled"
  | "forbidden"
  | "invalid"
  | "no_sender"
  | "not_set_up"
  | "count_changed"
  | "over_cap"
  | "over_month"
  | "empty"
  | "running"
  | "already_sent"
  | "changed"
  | "rate_limited"
  | "send_failed"
  | "not_found"
  | "error"

/** What to tell the person when the server says no. (Limits carry their own sentence.) */
export function refusalSentence(reason: StatementRefusal, year: number): string {
  switch (reason) {
    case "forbidden":
      return "Only owners and admins can send statements."
    case "no_sender":
      return "Add your sending details on Group emails first."
    case "not_set_up":
      return "Year-end statements are still being set up."
    case "count_changed":
    case "changed":
      return "Someone's gifts or address changed since this page loaded. Nothing was sent. The list is up to date now."
    case "empty":
      return "There is nobody to send to. Tick at least one person."
    case "running":
      return `A send of ${year} statements is still going. Let it finish, or stop it, before starting another.`
    case "already_sent":
      return `Someone you ticked has been sent their ${year} statement since this page loaded. Nothing was sent. The list is up to date now.`
    case "over_cap":
      return "That is too many for one send. Send them in two goes."
    case "over_month":
      return "That would take your organisation over its emails for this month."
    case "rate_limited":
      return "That's a lot of tests. Try again in a little while."
    case "send_failed":
      return "The test couldn't be sent. Try again in a moment."
    case "not_found":
      return "We couldn't find that person. The list is up to date now."
    case "invalid":
      return "Something about this send wasn't right. Reload the page and try again."
    case "unauthorized":
    case "disabled":
    case "error":
      return "Something went wrong. Nothing was sent. Try again."
  }
}
