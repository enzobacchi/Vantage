/**
 * Browser side. The signed-in frame asks for QuickBooks status from two places as it
 * loads (the reconnect banner and the once-a-session auto sync). They share one request:
 * a caller that arrives while one is already on its way gets that request's answer.
 * Nothing is remembered once it has answered, so a later check always asks again.
 */

export type QuickBooksStatusSnapshot = {
  connected?: boolean
  needsReconnect?: boolean
  canManage?: boolean
}

let pending: Promise<QuickBooksStatusSnapshot | null> | null = null

/** The status, or null when the server did not answer with one. Rejects on a network error. */
export function fetchQuickBooksStatus(): Promise<QuickBooksStatusSnapshot | null> {
  if (!pending) {
    pending = fetch("/api/quickbooks/status")
      .then(async (res) => (res.ok ? ((await res.json()) as QuickBooksStatusSnapshot) : null))
      .finally(() => {
        pending = null
      })
  }
  return pending
}
