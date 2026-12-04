/**
 * The decisions of the group-email send pipeline, kept apart so each can be
 * pinned by a test. Pure: no database, no network.
 *
 * The one promise these rules keep: nobody is emailed twice. The mail service
 * remembers each retry key for 24 hours after its first use and answers a
 * repeated key with the first answer, so:
 *
 *   - the same emails always go under the same key. A handed-out batch is sent
 *     as ONE call under `batchKey`; rows are sorted by `email_key` first and
 *     nobody is added to or taken out of a batch between tries, so a retried
 *     batch is identical to the first try;
 *   - a batch moves to one by one (each row under its own `singleKey`) only
 *     after the service refused the whole batch outright, and it never moves
 *     back: the database marks the batch (`singles`) before the first single
 *     goes, and `batchMode` honours the mark on every later try;
 *   - rows are handed back to the queue (and so to a NEW key) only when it is
 *     certain that nothing was sent under the old one;
 *   - a refusal that may hide an earlier call that went through is recorded
 *     `unconfirmed` and never re-sent, by anyone.
 *
 * The database keeps the two rules these cannot: a batch first handed out more
 * than 23 hours ago is given up on rather than retried (the key would be
 * forgotten), and only the caller that holds a batch now may hand its rows
 * back or record them as refused (`claim_mailing_batch`, `mark_mailing_batch`).
 */

import type { SendFailureKind } from "./transport"

export type BatchMode = "batch" | "singles"

/**
 * How to send a handed-out batch. `rows` are what the claim returned;
 * `batchTotal` is how many rows carry that claim_batch in any state.
 * One by one when the batch is marked so, and also, as a second lock, when
 * part of it has already been recorded (which only happens one by one).
 */
export function batchMode(rows: readonly { singles: boolean }[], batchTotal: number): BatchMode {
  if (rows.some((r) => r.singles)) return "singles"
  return rows.length === batchTotal ? "batch" : "singles"
}

/** Whether this is the first time this batch was handed out (nothing was ever sent under its keys). */
export function isFirstAttempt(rows: readonly { attempts: number }[]): boolean {
  return rows.every((r) => r.attempts === 1)
}

/**
 * The service's refusal of a key it has seen with different content
 * (`invalid_idempotent_request`), recognised by its wording. `transport.ts`
 * also flags it by name (`keyReuse`); callers use either.
 */
export function isKeyReuse(message: string): boolean {
  return /idempot/i.test(String(message ?? ""))
}

export type AfterBatchFailure = "singles" | "unconfirmed" | "release" | "leave"

/**
 * What to do with every row of a batch whose one batch call failed.
 *   singles      the service refused the batch outright, so nothing was sent:
 *                mark the batch one-by-one and send each on its own, to find
 *                which address is refused;
 *   unconfirmed  the service has seen this key with other content: an earlier
 *                call under it may have gone. Record all as not confirmed;
 *   release      nothing was sent and nothing can be right now: hand the rows
 *                back to the queue (their next batch gets a new key);
 *   leave        it is not known whether anything was sent: keep the rows
 *                handed out; a later claim retries under the same key.
 *
 * Key reuse is looked at first and whatever the try: the caller's count of
 * tries says nothing about what the service has already seen under the key.
 * "config" and "busy" hand back only on a first try. On a later try an earlier
 * call under this key may have gone through (it ended in "retry"), and a new
 * key would send it again.
 */
export function afterBatchFailure(
  kind: SendFailureKind,
  keyReuse: boolean,
  firstAttempt: boolean,
): AfterBatchFailure {
  if (keyReuse) return "unconfirmed"
  if (kind === "retry") return "leave"
  if (kind === "validation") return "singles"
  // config, busy
  return firstAttempt ? "release" : "leave"
}

export type AfterSingleFailure = "failed" | "unconfirmed" | "release" | "leave"

/**
 * What to do with one row sent on its own that failed. `firstSingleTry` is
 * whether this call is the one that moved the batch to one by one, so nothing
 * was ever sent under this row's own key before.
 *   failed       the service refused this address or email: nothing was sent.
 *                Only these may be tried again later ("Try those again");
 *   unconfirmed  key reuse: an earlier call under this row's key may have gone;
 *   release      nothing was sent and nothing can be right now: back to the queue;
 *   leave        not known: stays handed out, retried later under the same key.
 */
export function afterSingleFailure(
  kind: SendFailureKind,
  keyReuse: boolean,
  firstSingleTry: boolean,
): AfterSingleFailure {
  if (keyReuse) return "unconfirmed"
  if (kind === "retry") return "leave"
  if (kind === "validation") return "failed"
  // config, busy
  return firstSingleTry ? "release" : "leave"
}

/** What the browser is told when a call could not finish its batch: fix the server, or just try again. */
export function outcomeFor(kind: SendFailureKind): "retry" | "config" {
  return kind === "config" ? "config" : "retry"
}

export function batchKey(mailingId: string, claimBatch: string): string {
  return `mailing/${mailingId}/b/${claimBatch}`
}

export function singleKey(mailingId: string, claimBatch: string, recipientId: string): string {
  return `mailing/${mailingId}/b/${claimBatch}/r/${recipientId}`
}

/** Rows in the order a batch is built: by `email_key`, then id, so a retry is identical. */
export function sortForBatch<T extends { email_key: string; id: string }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) =>
    a.email_key < b.email_key ? -1 : a.email_key > b.email_key ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  )
}
