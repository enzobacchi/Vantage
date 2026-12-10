import type { BillingInterval } from "@/lib/subscription"
import type { BillingView, UsageLevel } from "@/lib/billing/rules"

/** Every sentence on the Billing page, v1 and v2. Pure. */

/** "$1,490" for whole dollars, "$12.50" otherwise. Takes cents. */
export function formatCents(cents: number): string {
  const whole = cents % 100 === 0
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
}

/** "March 3", with the year when it is not this year. */
export function formatDay(date: Date | string, now: Date, timeZone?: string): string {
  const d = typeof date === "string" ? new Date(date) : date
  const year = (x: Date) => x.toLocaleDateString("en-US", { year: "numeric", timeZone })
  return d.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    ...(year(d) !== year(now) ? { year: "numeric" as const } : {}),
    timeZone,
  })
}

export function perInterval(interval: BillingInterval): string {
  return interval === "annual" ? "a year" : "a month"
}

export function billedWord(interval: BillingInterval): string {
  return interval === "annual" ? "yearly" : "monthly"
}

export function daysLeft(trialEndsAt: string | null, now: Date): number | null {
  if (!trialEndsAt) return null
  return Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - now.getTime()) / 86_400_000))
}

export type SummaryFacts = {
  view: BillingView
  planName: string
  /** Set when subscribed. */
  interval: BillingInterval | null
  /** Cents charged at the next renewal, when known. */
  renewalCents: number | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  owesPayment: boolean
  trialEndsAt: string | null
  /** The trial size's name ("Growth"), when one was picked. */
  trialSizeName: string | null
  /** A managed plan billed by invoice (Enterprise), not arranged some other way. */
  invoiced: boolean
  now: Date
  timeZone?: string
}

/** The one sentence at the top of the page. */
export function summarySentence(f: SummaryFacts): string {
  const day = (iso: string) => formatDay(iso, f.now, f.timeZone)
  switch (f.view) {
    case "managed":
      return f.invoiced ? `You're on ${f.planName}, billed by invoice.` : `You're on ${f.planName}, arranged directly with Vantage.`
    case "trial": {
      const left = daysLeft(f.trialEndsAt, f.now)
      const size = f.trialSizeName ? ` with ${f.trialSizeName} limits` : ""
      if (left === null) return `You're trying Vantage${size}.`
      if (left === 0) return `You're trying Vantage${size}. Your trial ends today.`
      return `You're trying Vantage${size}. ${left} day${left === 1 ? " is" : "s are"} left in your trial.`
    }
    case "locked":
      return f.planName.endsWith("Trial") || f.planName === "Free Trial"
        ? "Your free trial has ended. Pick a plan to keep going. Your people and gifts are safe."
        : "Your plan has ended. Pick a plan to keep going. Your people and gifts are safe."
    case "subscribed": {
      if (f.owesPayment) return `Your last payment for ${f.planName} didn't go through. Update your card to keep going.`
      if (f.cancelAtPeriodEnd && f.currentPeriodEnd) {
        return `You're on ${f.planName} until ${day(f.currentPeriodEnd)}. After that, your plan ends.`
      }
      const billed = f.interval ? `, billed ${billedWord(f.interval)}` : ""
      if (f.renewalCents !== null && f.currentPeriodEnd) {
        return `You're on ${f.planName}${billed}. Your next charge is ${formatCents(f.renewalCents)} on ${day(f.currentPeriodEnd)}.`
      }
      return `You're on ${f.planName}${billed}.`
    }
  }
}

/** The short status label beside the plan's name. */
export function statusLabel(f: SummaryFacts): string {
  const day = (iso: string) => formatDay(iso, f.now, f.timeZone)
  switch (f.view) {
    case "managed":
      return f.invoiced ? "Billed by invoice" : "Active"
    case "trial": {
      const left = daysLeft(f.trialEndsAt, f.now)
      if (left === null) return "Trial"
      return left === 0 ? "Trial · ends today" : `Trial · ${left} day${left === 1 ? "" : "s"} left`
    }
    case "locked":
      return f.planName.endsWith("Trial") || f.planName === "Free Trial" ? "Trial ended" : "Ended"
    case "subscribed":
      if (f.owesPayment) return "Payment failed"
      if (f.cancelAtPeriodEnd && f.currentPeriodEnd) return `Ends ${day(f.currentPeriodEnd)}`
      if (f.currentPeriodEnd) return `Renews ${day(f.currentPeriodEnd)}`
      return "Active"
  }
}

export type PreviewFacts = {
  /** Cents due today after any credit. */
  amountDueCents: number
  /** Cents of unused time that will come off later bills. */
  creditCents: number
  /** Cents of credit already on the account that pay part or all of today's charge. */
  creditUsedCents?: number
  renewalCents: number
  interval: BillingInterval
  renewsOn: Date | null
  now: Date
  timeZone?: string
}

/** What a plan change costs, said once in the confirm step. */
export function previewSentence(p: PreviewFacts): string {
  const after = p.renewsOn
    ? `After that, ${formatCents(p.renewalCents)} ${perInterval(p.interval)}, next on ${formatDay(p.renewsOn, p.now, p.timeZone)}.`
    : `After that, ${formatCents(p.renewalCents)} ${perInterval(p.interval)}.`
  const used = p.creditUsedCents ?? 0
  const today =
    p.amountDueCents > 0
      ? used > 0
        ? `You'll pay ${formatCents(p.amountDueCents)} today, after ${formatCents(used)} of your credit.`
        : `You'll pay ${formatCents(p.amountDueCents)} today.`
      : used > 0
        ? `Nothing to pay today. Your credit covers the ${formatCents(used)}.`
        : "Nothing to pay today."
  // The unused part of the old plan pays for the new one first; what is left is credit.
  const credit = p.creditCents > 0 ? ` You'll have ${formatCents(p.creditCents)} of credit, which comes off your next bills.` : ""
  return `${today}${credit} ${after}`
}

/** Shown in the confirm step when the smaller plan holds fewer people than the org has. */
export function overLimitWarning(people: number, cap: number, planName: string): string | null {
  if (cap <= 0 || people <= cap) return null
  return `You have ${people.toLocaleString("en-US")} people and ${planName} holds ${cap.toLocaleString("en-US")}. You won't be able to add people until you're under that.`
}

export function cancelQuestion(periodEnd: string | null, now: Date, timeZone?: string): string {
  const until = periodEnd ? `until ${formatDay(periodEnd, now, timeZone)}` : "until the end of this period"
  return `Cancel your plan? You keep everything ${until}. After that, Vantage opens only to this page until you pick a plan again. Your people and gifts stay safe.`
}

export function cardLine(card: { brand: string; last4: string; expMonth: number; expYear: number }): string {
  const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : "Card"
  const month = String(card.expMonth).padStart(2, "0")
  const year = String(card.expYear).slice(-2)
  return `${brand} ending ${card.last4} · expires ${month}/${year}`
}

export function usageLabel(kind: "people" | "scout", used: number, cap: number): string {
  const n = used.toLocaleString("en-US")
  const what = kind === "people" ? "people" : "Scout messages this month"
  if (cap <= 0) return `${n} ${what}`
  return `${n} of ${cap.toLocaleString("en-US")} ${what}`
}

/** A plain sentence under a usage bar when it is close to full. */
export function usageNote(kind: "people" | "scout", level: UsageLevel, cap: number): string | null {
  const c = cap.toLocaleString("en-US")
  if (kind === "people") {
    if (level === "full") return `You've reached ${c} people. A bigger plan lets you add more.`
    if (level === "near") return `You're close to your limit of ${c} people.`
    return null
  }
  if (level === "full") return `You've used all ${c} Scout messages this month. They start again on the 1st.`
  if (level === "near") return `You're close to this month's ${c} Scout messages.`
  return null
}

/** "Paid", "Not paid yet", and so on, for an invoice's Stripe status. A negative invoice is credit. */
export function invoiceStatusWord(status: string | null, amountCents = 0): string {
  if (amountCents < 0) return "Credit"
  switch (status) {
    case "paid":
      return "Paid"
    case "open":
      return "Not paid yet"
    case "uncollectible":
      return "Not paid"
    case "void":
      return "Cancelled"
    default:
      return "Draft"
  }
}

/** Words on the button that changes to a plan. */
export function changeButtonLabel(kind: "upgrade" | "downgrade" | "to_annual" | "to_monthly", planName: string): string {
  if (kind === "to_annual") return "Switch to yearly"
  if (kind === "to_monthly") return "Switch to monthly"
  return `Switch to ${planName}`
}

export const MANAGED_BY_ADMINS = "Only owners and admins can change billing."
/** The account's credit, worth saying from a dollar up (proration leaves stray cents). */
export function creditLine(cents: number | null | undefined): string | null {
  if (!cents || cents < 100) return null
  return `You have ${formatCents(cents)} of credit. It comes off your next bills.`
}

/** The line a managed plan shows instead of prices and buttons. */
export function managedNote(invoiced: boolean): string {
  return invoiced
    ? "Your plan is billed by invoice. For questions about it, email us."
    : "Your plan was set up directly with Vantage, so there's nothing to pay here. For questions about it, email us."
}
export const SUPPORT_EMAIL = "support@vantagedonorai.com"
export const CARD_NOTE = "Opens our payment processor, Stripe, then brings you back."
