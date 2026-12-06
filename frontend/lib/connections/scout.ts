import { typedIn } from "./arrivals"
import { ago, count, day, gifts } from "./format"
import type { Arrivals, GroupEmailState, Lane, Picture, QuickBooksState } from "./types"

const WINDOW = "in the last 7 days"

/** Scout's one sentence pair. First matching rule wins; no model is called. */
export function scoutSummary(input: {
  qb: QuickBooksState
  arrivals: Arrivals | null
  now: Date
  timeZone: string
}): string {
  const { qb, arrivals, now, timeZone } = input

  if (qb.kind === "reconnect") {
    const last = arrivals?.bySource.quickbooks.lastAddedAt ?? null
    const first = "QuickBooks needs reconnecting."
    return last ? `${first} Nothing has arrived from it since ${day(last, now, timeZone)}.` : first
  }
  if (qb.kind === "stale") {
    return `QuickBooks has not been checked for ${qb.days} days. Press Manage, then Check for new gifts now.`
  }
  if (qb.kind === "on") {
    if (!arrivals) return "QuickBooks is on."
    const n = arrivals.bySource.quickbooks.count
    if (n > 0) {
      const base = `Everything is flowing. ${gifts(n)} arrived from QuickBooks ${WINDOW}`
      return typedIn(arrivals) === 0 ? `${base}, and nobody typed one in.` : `${base}.`
    }
    return `QuickBooks is on. Nothing new has arrived from it ${WINDOW}.`
  }
  // off
  if (!arrivals) return "Nothing is plugged in yet."
  // Only what the sentence names: a gift left over from an earlier QuickBooks connection is not "by hand".
  const n = typedIn(arrivals) + arrivals.bySource.csv_import.count
  if (n > 0) {
    return `Nothing is plugged in yet. ${gifts(n)} ${n === 1 ? "was" : "were"} added by hand or from a spreadsheet ${WINDOW}.`
  }
  return "Nothing is plugged in yet. Gifts reach Vantage when someone enters them or brings in a spreadsheet."
}

/** "Checked 8 minutes ago" · "Last gift arrived December 2"; null when nothing is known. */
export function quickBooksActivity(input: {
  state: QuickBooksState
  lastSyncedAt: string | null
  lastGiftAt: string | null
  now: Date
  timeZone: string
}): string | null {
  const { state, lastSyncedAt, lastGiftAt, now, timeZone } = input
  if (state.kind === "off") return null
  const parts: string[] = []
  // A connection that needs reconnecting is not being checked, so only the last gift is shown.
  if (state.kind !== "reconnect") {
    const when = ago(lastSyncedAt, now, timeZone)
    if (when) parts.push(`Checked ${when}`)
  }
  if (lastGiftAt) parts.push(`Last gift arrived ${day(lastGiftAt, now, timeZone)}`)
  return parts.length > 0 ? parts.join(" · ") : null
}

export function groupEmailLine(state: GroupEmailState): string {
  if (state.kind === "not_set_up") return "Fill in the sending details in Mailings to start."
  return state.from.kind === "platform"
    ? `From ${state.from.address}. Replies go to the person who sends.`
    : `From people's own @${state.from.domain} addresses.`
}

function laneSentence(lane: Lane, now: Date, timeZone: string): string {
  switch (lane.kind) {
    case "quickbooks": {
      const { state } = lane
      if (state.kind === "off") return "QuickBooks is not connected. Gifts would arrive on their own."
      let head: string
      if (state.kind === "reconnect") head = "QuickBooks needs reconnecting."
      else if (state.kind === "stale") head = `QuickBooks is on, but has not been checked for ${state.days} days.`
      else {
        const when = ago(lane.lastSyncedAt, now, timeZone)
        head = when ? `QuickBooks is on, checked ${when}.` : "QuickBooks is on."
      }
      return lane.count === null ? head : `${head} ${gifts(lane.count)} arrived ${WINDOW}.`
    }
    case "hand":
    case "spreadsheet": {
      const label = lane.kind === "hand" ? "Entered by hand" : "From a spreadsheet"
      if (lane.count > 0) return `${label}: ${count(lane.count)} ${WINDOW}.`
      return lane.lastAddedAt ? `${label}: last one on ${day(lane.lastAddedAt, now, timeZone)}.` : `${label}.`
    }
    case "other":
      return `Other: ${count(lane.count)} ${WINDOW}.`
  }
}

/** The visually hidden paragraph under the picture: one plain sentence per lane. */
export function pictureSummary(picture: Picture, now: Date, timeZone: string): string {
  const sentences = picture.lanes.map((l) => laneSentence(l, now, timeZone))
  if (picture.empty) sentences.push("No gifts in Vantage yet.")
  return sentences.join(" ")
}
