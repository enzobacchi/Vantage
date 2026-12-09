"use client"

import * as React from "react"

import {
  getMailingRecipientsV2,
  queueMailingV2,
  retryFailedV2,
  sendMailingBatchV2,
  stopMailingV2,
} from "@/app/actions/mailings"
import { useBeforeUnload, browserTimeZone } from "@/components/v2/mailings/shared"
import type { BlockIssue } from "@/lib/mailings/blocks"
import { capSentence, monthSentence, type MailingLimits } from "@/lib/mailings/caps"
import type { BatchProgress, RecipientCounts, RecipientRow } from "@/lib/mailings/types"
import { ZERO_COUNTS } from "@/lib/mailings/types"

export const HOLD_SECONDS = 10
const BATCH_GAP_MS = 200
const CONFIG_MESSAGE = "Group email cannot be sent right now. Nothing more has gone. Try Continue in a little while."
const GENERIC_ERROR = "Something went wrong while sending. Press Continue to carry on from where it stopped."
const TROUBLE_WAITS = [2000, 4000, 8000, 16000]
const TROUBLE_MAX = 30000
/** Waits between calls that sent nothing new (the rest is being sent from another tab, or is waiting to be retried). */
const IDLE_WAITS = [1000, 2000, 4000, 8000]
const IDLE_MAX = 15000

const settled = (c: RecipientCounts): number => c.sent + c.failed + c.unconfirmed + c.cancelled

export type SendState =
  | { kind: "idle" }
  | { kind: "confirm"; count: number; changed: boolean }
  | { kind: "hold"; secondsLeft: number }
  | { kind: "starting" }
  | { kind: "sending"; counts: RecipientCounts; trouble: boolean }
  | { kind: "stopping"; counts: RecipientCounts }
  | { kind: "paused"; counts: RecipientCounts }
  | { kind: "halted"; counts: RecipientCounts; message: string }
  | { kind: "done"; counts: RecipientCounts; stopped: boolean }

/** True once nothing but the progress view should show. */
export function isRunning(state: SendState): boolean {
  return state.kind !== "idle" && state.kind !== "confirm" && state.kind !== "hold"
}

export interface FailedList {
  rows: RecipientRow[] | null
  loading: boolean
  error: boolean
}

interface Options {
  mailingId: string
  /** An email already `sending` when the page opened starts paused, with these counts. */
  pausedCounts: RecipientCounts | null
  /** Open the loop straight away (the person pressed Continue on the list). */
  autoContinue: boolean
  /** Saves any waiting change; false when it could not be saved. */
  flush: () => Promise<boolean>
  sentThisMonth: number
  limits: MailingLimits
  /** The number changed since the person pressed send: read the audience again. */
  onCountChanged: () => void
  /** The server found problems the screen should mark beside the fields. */
  onInvalid: (issues: BlockIssue[]) => void
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

type QueueResult = Awaited<ReturnType<typeof queueMailingV2>>
type BatchResult = Awaited<ReturnType<typeof sendMailingBatchV2>>

/** The send flow: confirm, a 10 second hold, queueing, batches until done, stop, and the failed ones again. */
export function useSend(opts: Options) {
  const { mailingId, flush, sentThisMonth, limits, onCountChanged, onInvalid } = opts
  const [state, setState] = React.useState<SendState>(
    opts.pausedCounts ? { kind: "paused", counts: opts.pausedCounts } : { kind: "idle" }
  )
  const [notice, setNotice] = React.useState<string | null>(null)
  const [stopAsk, setStopAsk] = React.useState(false)
  const [failed, setFailed] = React.useState<FailedList>({ rows: null, loading: false, error: false })

  const run = React.useRef(0)
  const expected = React.useRef(0)
  const stateRef = React.useRef(state)
  React.useEffect(() => {
    stateRef.current = state
  })

  useBeforeUnload(state.kind === "starting" || state.kind === "sending" || state.kind === "stopping")

  const loadFailed = React.useCallback(async () => {
    setFailed({ rows: null, loading: true, error: false })
    try {
      const result = await getMailingRecipientsV2({ id: mailingId })
      if (result.ok) {
        const rows = result.rows.filter((r) => r.status === "failed" || r.status === "unconfirmed")
        setFailed({ rows, loading: false, error: false })
      } else setFailed({ rows: null, loading: false, error: true })
    } catch {
      setFailed({ rows: null, loading: false, error: true })
    }
  }, [mailingId])

  const finish = React.useCallback(
    (data: BatchProgress) => {
      setState({ kind: "done", counts: data.counts, stopped: data.status === "stopped" })
      if (data.counts.failed + data.counts.unconfirmed > 0) void loadFailed()
      else setFailed({ rows: null, loading: false, error: false })
    },
    [loadFailed]
  )

  const loop = React.useCallback(
    async (mine: number, start: RecipientCounts) => {
      let counts = start
      let trouble = 0
      let idle = 0
      setState({ kind: "sending", counts, trouble: false })
      while (run.current === mine) {
        let result: BatchResult
        try {
          result = await sendMailingBatchV2({ id: mailingId })
        } catch {
          result = { ok: false, reason: "error" }
        }
        if (run.current !== mine) return
        if (result.ok) {
          trouble = 0
          const moved = settled(result.data.counts) !== settled(counts)
          counts = result.data.counts
          if (result.data.done) return finish(result.data)
          setState({ kind: "sending", counts, trouble: false })
          if (moved) {
            idle = 0
            await sleep(BATCH_GAP_MS)
          } else {
            // Nothing new this time: do not hammer the server while waiting.
            await sleep(idle < IDLE_WAITS.length ? IDLE_WAITS[idle] : IDLE_MAX)
            idle++
          }
          continue
        }
        if (result.reason === "retry") {
          setState({ kind: "sending", counts, trouble: true })
          await sleep(trouble < TROUBLE_WAITS.length ? TROUBLE_WAITS[trouble] : TROUBLE_MAX)
          trouble++
          continue
        }
        const message =
          result.reason === "config" || result.reason === "not_set_up"
            ? CONFIG_MESSAGE
            : result.reason === "forbidden"
              ? "Only an owner or admin can send group emails. Nothing more has gone."
              : result.reason === "not_found"
                ? "We couldn't find this email. Nothing more has gone."
                : GENERIC_ERROR
        setState({ kind: "halted", counts, message })
        return
      }
    },
    [mailingId, finish]
  )

  const start = React.useCallback(async () => {
    const mine = ++run.current
    setState({ kind: "starting" })
    setNotice(null)
    const saved = await flush()
    if (run.current !== mine) return
    if (!saved) {
      setState({ kind: "idle" })
      setNotice("Couldn't save your changes, so nothing was sent. Try again.")
      return
    }
    let result: QueueResult
    try {
      result = await queueMailingV2({ id: mailingId, expectedCount: expected.current, timeZone: browserTimeZone() })
    } catch {
      result = { ok: false, reason: "error" }
    }
    if (run.current !== mine) return
    if (result.ok) {
      void loop(mine, { ...ZERO_COUNTS, total: result.total, queued: result.total })
      return
    }
    const count = result.count ?? expected.current
    switch (result.reason) {
      case "count_changed":
        expected.current = count
        onCountChanged()
        setState({ kind: "confirm", count, changed: true })
        return
      case "over_cap":
        // The server's sentence first: it was worked out from a fresh count.
        setNotice(result.message ?? capSentence({ count, limits }) ?? "This group is too big for one email.")
        break
      case "over_month":
        setNotice(result.message ?? monthSentence(sentThisMonth, count, limits) ?? "This one cannot go until next month.")
        break
      case "empty":
        setNotice("Nobody in this group can be sent to.")
        break
      case "no_sender":
        setNotice("Fill in the sending details.")
        break
      case "invalid":
        setNotice(result.message ?? "Something in the email needs fixing before it can go. Nothing was sent.")
        if (result.issues) onInvalid(result.issues)
        break
      case "not_draft":
        setNotice("This email has already been sent or is being sent.")
        break
      case "forbidden":
        setNotice("An owner or admin sends group emails. Ask one of them to open this draft and send it.")
        break
      case "report_too_large":
        setNotice("That report matches more than 5,000 people. Narrow it in Reports, then choose it again.")
        break
      default:
        setNotice(result.message ?? "Couldn't start sending. Nothing was sent. Try again.")
    }
    setState({ kind: "idle" })
  }, [flush, mailingId, loop, onCountChanged, onInvalid, sentThisMonth, limits])

  // The 10 second hold: a tick a second; unmounting cancels it, and nothing has been queued yet.
  const startRef = React.useRef(start)
  React.useEffect(() => {
    startRef.current = start
  })
  const holding = state.kind === "hold"
  React.useEffect(() => {
    if (!holding) return
    const timer = setInterval(() => {
      const s = stateRef.current
      if (s.kind !== "hold") return
      if (s.secondsLeft <= 1) {
        clearInterval(timer)
        void startRef.current()
      } else {
        setState({ kind: "hold", secondsLeft: s.secondsLeft - 1 })
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [holding])

  // Leaving the page ends any loop; the email stays `sending` and shows as paused next time.
  React.useEffect(() => {
    const counter = run
    return () => {
      counter.current++
    }
  }, [])

  const resume = React.useCallback(() => {
    const s = stateRef.current
    if (s.kind !== "paused" && s.kind !== "halted") return
    const mine = ++run.current
    void loop(mine, s.counts)
  }, [loop])

  const autoContinue = opts.autoContinue
  React.useEffect(() => {
    if (autoContinue && stateRef.current.kind === "paused") resume()
  }, [autoContinue, resume])

  return {
    state,
    notice,
    stopAsk,
    failed,
    openConfirm(count: number) {
      expected.current = count
      setNotice(null)
      setState({ kind: "confirm", count, changed: false })
    },
    cancelConfirm() {
      setState({ kind: "idle" })
    },
    sendNow() {
      setState({ kind: "hold", secondsLeft: HOLD_SECONDS })
    },
    undo() {
      setState({ kind: "idle" })
    },
    resume,
    askStop: () => setStopAsk(true),
    cancelStop: () => setStopAsk(false),
    async confirmStop() {
      setStopAsk(false)
      const s = stateRef.current
      // A paused email can be stopped too, so it never has to be continued just to end it.
      if (s.kind !== "sending" && s.kind !== "paused" && s.kind !== "halted") return
      const counts = s.counts
      run.current++
      setState({ kind: "stopping", counts })
      let result: Awaited<ReturnType<typeof stopMailingV2>>
      try {
        result = await stopMailingV2({ id: mailingId })
      } catch {
        result = { ok: false, reason: "error" }
      }
      if (result.ok) finish(result.data)
      else setState({ kind: "halted", counts, message: result.message ?? GENERIC_ERROR })
    },
    async retryFailed() {
      const s = stateRef.current
      if (s.kind !== "done") return
      const counts = s.counts
      const mine = ++run.current
      setState({ kind: "sending", counts, trouble: false })
      let result: Awaited<ReturnType<typeof retryFailedV2>>
      try {
        result = await retryFailedV2({ id: mailingId })
      } catch {
        result = { ok: false, reason: "error" }
      }
      if (run.current !== mine) return
      if (!result.ok) {
        setState({ kind: "halted", counts, message: result.message ?? GENERIC_ERROR })
        return
      }
      setFailed({ rows: null, loading: false, error: false })
      if (result.data.done) finish(result.data)
      else void loop(mine, result.data.counts)
    },
    reloadFailed: loadFailed,
  }
}

export type SendHook = ReturnType<typeof useSend>
