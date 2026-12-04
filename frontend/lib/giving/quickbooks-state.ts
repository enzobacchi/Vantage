/** The five QuickBooks states of a gift (giving.md "QuickBooks states"). Pure. */

import type { GiftRow, QuickBooksState } from "./types"

/** One state per gift: the first that applies. */
export function quickBooksState(row: Pick<GiftRow, "qbStatus" | "source">): QuickBooksState {
  if (row.qbStatus === "failed") return "failed"
  if (row.qbStatus === "pending") return "pending"
  if (row.qbStatus === "synced") return "synced"
  if (row.source === "quickbooks") return "from_quickbooks"
  return "none"
}

const WORDS: Record<QuickBooksState, string> = {
  failed: "Didn't go through",
  pending: "Waiting to go",
  synced: "Sent to QuickBooks",
  from_quickbooks: "Came from QuickBooks",
  none: "Not in QuickBooks",
}

export function quickBooksWords(state: QuickBooksState): string {
  return WORDS[state]
}
