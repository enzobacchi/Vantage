/** Splits the rows of a file into requests small enough to send. Pure. */

const encoder = new TextEncoder()

/**
 * Batches of at most `maxRows` rows and about `maxBytes` of JSON, in order, nothing dropped.
 * A single row larger than `maxBytes` goes on its own. Next.js refuses a server action
 * request over 1 MB, which is why a whole file is never sent at once.
 */
export function splitIntoBatches<T>(rows: readonly T[], maxRows: number, maxBytes: number): T[][] {
  const batches: T[][] = []
  let batch: T[] = []
  let bytes = 0
  for (const row of rows) {
    const size = encoder.encode(JSON.stringify(row)).length + 1
    if (batch.length > 0 && (batch.length >= maxRows || bytes + size > maxBytes)) {
      batches.push(batch)
      batch = []
      bytes = 0
    }
    batch.push(row)
    bytes += size
  }
  if (batch.length > 0) batches.push(batch)
  return batches
}

/**
 * How long a request is given to finish on the server once the browser has lost touch with it.
 * The same as `maxDuration` in `app/(app)/settings/layout.tsx`: after this long it is over either way.
 */
export const SETTLE_MS = 60_000

/**
 * How long to wait before sending a batch again. A request the browser gave up on may still be
 * saving its rows; sent again too soon, both would find the same people and gifts missing and
 * both would add them. `lostAt` is when the lost request was sent (null when none was lost).
 */
export function msUntilSafeToResend(lostAt: number | null, now: number): number {
  if (lostAt === null) return 0
  return Math.max(0, Math.min(SETTLE_MS, lostAt + SETTLE_MS - now))
}
