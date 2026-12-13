"use client"

import * as React from "react"
import { Check } from "lucide-react"

import { sendMailingTestV2 } from "@/app/actions/mailings"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { BTN_DANGER, BTN_DANGER_TEXT, SECTION_TITLE, stoppedLine } from "@/components/v2/mailings/shared"
import { HOLD_SECONDS, type SendHook, type SendState } from "@/components/v2/mailings/use-send"
import type { BlockIssue } from "@/lib/mailings/blocks"
import { people, progressLine, recipientStatusWord, resultLine } from "@/lib/mailings/format"
import type { RecipientCounts } from "@/lib/mailings/types"
import { cn } from "@/lib/utils"

type TestState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "sent"; to: string }
  | { kind: "failed"; message: string }

interface SendControlsProps {
  mailingId: string
  send: SendHook
  canSend: boolean
  /** Null while the count loads or could not load. */
  count: number | null
  /** Why the send button is disabled, each in words. */
  problems: string[]
  fromName: string
  viewerEmail: string
  flush: () => Promise<boolean>
  onPressSend: () => void
  onInvalid: (issues: BlockIssue[]) => void
}

/** Section 3: the test, the send button (or the line that replaces it), and the 10 second hold. */
export function SendControls(props: SendControlsProps) {
  const { send, canSend, count, problems, viewerEmail } = props
  const [test, setTest] = React.useState<TestState>({ kind: "idle" })
  const state = send.state

  async function sendTest() {
    setTest({ kind: "sending" })
    const saved = await props.flush()
    if (!saved) {
      setTest({ kind: "failed", message: "Couldn't save your changes, so no test was sent. Try again." })
      return
    }
    try {
      const result = await sendMailingTestV2({ id: props.mailingId })
      if (result.ok) {
        setTest({ kind: "sent", to: result.to })
        return
      }
      if (result.reason === "invalid" && result.issues) props.onInvalid(result.issues)
      const message =
        result.reason === "no_sender"
          ? "Fill in the sending details first."
          : result.reason === "rate_limited"
            ? (result.message ?? "You have sent a lot of tests. Try again in a few minutes.")
            : result.reason === "invalid"
              ? "Something in the email needs fixing before a test can go."
              : (result.message ?? "Couldn't send the test. Try again.")
      setTest({ kind: "failed", message })
    } catch {
      setTest({ kind: "failed", message: "Couldn't send the test. Try again." })
    }
  }

  return (
    <div className="flex flex-col gap-5" data-testid="send-controls">
      {problems.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="m-0 font-semibold">Before you can send</p>
          <ul className="m-0 list-disc pl-5 text-ink-2" data-testid="send-problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {state.kind !== "hold" && (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            className={BTN_SECONDARY}
            onClick={() => void sendTest()}
            disabled={test.kind === "sending"}
            data-testid="send-test"
          >
            {test.kind === "sending" ? "Sending a test…" : "Send a test to myself"}
          </button>
          <p className="m-0 text-sm leading-5 text-ink-2">Goes only to {viewerEmail}</p>
          <div role="status" aria-live="polite" className="text-base">
            {test.kind === "sent" && <p className="m-0 text-green">Test sent to {test.to}.</p>}
            {test.kind === "failed" && <p className="m-0 text-red">{test.message}</p>}
          </div>
        </div>
      )}

      {!canSend ? (
        <p className="m-0 text-ink-2">
          An owner or admin sends group emails. Ask one of them to open this draft and send it.
        </p>
      ) : state.kind === "hold" ? (
        <HoldLine send={send} />
      ) : (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            className={cn(BTN_PRIMARY, "h-12")}
            disabled={problems.length > 0 || count === null || test.kind === "sending"}
            onClick={props.onPressSend}
            data-testid="send-button"
          >
            {count === null ? "Send" : `Send to ${people(count)}`}
          </button>
          {send.notice && (
            <p role="alert" className="m-0 text-base text-red" data-testid="send-notice">
              {send.notice}
            </p>
          )}
        </div>
      )}

      {/* Always on the page, so a screen reader hears the countdown at 10 and at 5 only. */}
      <p className="sr-only" role="status" aria-live="polite">
        {state.kind === "hold" ? (state.secondsLeft > 5 ? `Sending in ${HOLD_SECONDS} seconds.` : "Sending in 5 seconds.") : ""}
      </p>

      <ConfirmSendDialog send={send} fromName={props.fromName} />
    </div>
  )
}

/** "Sending in 7 seconds." with Undo, which takes focus. */
export function HoldLine({ send }: { send: SendHook }) {
  const state = send.state
  const secondsLeft = state.kind === "hold" ? Math.max(0, state.secondsLeft) : 0
  const undoRef = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    undoRef.current?.focus()
  }, [])
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="send-hold">
      <p className="m-0 text-lg font-semibold tabular-nums">
        Sending in {secondsLeft} {secondsLeft === 1 ? "second" : "seconds"}.
      </p>
      <button ref={undoRef} type="button" className={BTN_SECONDARY} onClick={send.undo}>
        Undo
      </button>
    </div>
  )
}

function ConfirmSendDialog({ send, fromName }: { send: SendHook; fromName: string }) {
  const state = send.state
  const open = state.kind === "confirm"
  // The window fades out after it closes: it keeps saying what it asked, not "0 people".
  const [asked, setAsked] = React.useState({ count: 0, changed: false })
  if (state.kind === "confirm" && (asked.count !== state.count || asked.changed !== state.changed)) {
    setAsked({ count: state.count, changed: state.changed })
  }
  const { count, changed } = asked
  return (
    <Dialog open={open} onOpenChange={(next) => !next && send.cancelConfirm()}>
      <DialogContent className="sm:max-w-md" data-testid="confirm-send">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Send this to {people(count)}?</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {changed && <span className="mb-2 block font-semibold text-ink">The number changed since you pressed send.</span>}
            It comes from {fromName}. It cannot be called back once it has gone.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={BTN_TEXT} onClick={send.cancelConfirm}>
            Go back
          </button>
          <button type="button" className={BTN_PRIMARY} onClick={send.sendNow} data-testid="send-now">
            Send now
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Bar({ counts }: { counts: RecipientCounts }) {
  const done = counts.sent + counts.failed + counts.unconfirmed
  const percent = counts.total > 0 ? Math.min(100, Math.round((done / counts.total) * 100)) : 0
  return (
    <div
      role="progressbar"
      aria-label="Sending progress"
      aria-valuemin={0}
      aria-valuemax={counts.total}
      aria-valuenow={done}
      aria-valuetext={`${done.toLocaleString("en-US")} of ${counts.total.toLocaleString("en-US")}`}
      className="h-3 w-full overflow-hidden rounded-full bg-surface-2"
    >
      <div className="h-full rounded-full bg-indigo" style={{ width: `${percent}%` }} />
    </div>
  )
}

function countsOf(state: SendState): RecipientCounts | null {
  switch (state.kind) {
    case "sending":
    case "stopping":
    case "paused":
    case "halted":
    case "done":
      return state.counts
    default:
      return null
  }
}

interface SendProgressProps {
  send: SendHook
  canSend: boolean
  /** Opens the sent email (reads it again, now that it is sent). */
  onOpenSent: () => void
  /** A year-end statement send: the ones that failed are sent again from the statements tab, never from here. */
  noRetry?: boolean
}

/** Everything after the hold: starting, the progress bar, paused, trouble, stopped and the results. */
export function SendProgress({ send, canSend, onOpenSent, noRetry = false }: SendProgressProps) {
  const state = send.state
  const counts = countsOf(state)

  return (
    <section aria-labelledby="progress-heading" className="flex max-w-[560px] flex-col gap-4" data-testid="send-progress">
      <h2 id="progress-heading" className={SECTION_TITLE}>
        {state.kind === "done" ? "Done" : "Sending"}
      </h2>

      {state.kind === "starting" && (
        <p role="status" className="m-0">
          Getting ready to send…
        </p>
      )}

      {counts && state.kind !== "done" && <Bar counts={counts} />}

      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        {state.kind === "sending" && (
          <>
            <p className="m-0 text-lg font-semibold tabular-nums">{progressLine(state.counts, "sending")}</p>
            {state.trouble && (
              <p className="m-0 text-ink-2">Having trouble reaching the mail service. Trying again…</p>
            )}
          </>
        )}
        {state.kind === "stopping" && <p className="m-0 text-lg font-semibold">Stopping…</p>}
        {state.kind === "paused" && (
          <p className="m-0 text-lg font-semibold tabular-nums">{progressLine(state.counts, "paused")}</p>
        )}
        {state.kind === "halted" && (
          <>
            <p className="m-0 text-lg font-semibold tabular-nums">{progressLine(state.counts, "paused")}</p>
            <p className="m-0 text-red">{state.message}</p>
          </>
        )}
        {state.kind === "done" && (
          <p className="m-0 flex items-center gap-2 text-lg font-semibold text-green tabular-nums">
            <Check aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />
            {state.stopped ? `${stoppedLine(state.counts)}.` : resultLine(state.counts)}
          </p>
        )}
      </div>

      {state.kind === "sending" && (
        <div className="flex flex-col items-start gap-2">
          <button type="button" className={BTN_DANGER} onClick={send.askStop} data-testid="stop-sending">
            Stop sending
          </button>
          <p className="m-0 text-ink-2">Keep this page open until it finishes.</p>
        </div>
      )}

      {(state.kind === "paused" || state.kind === "halted") &&
        (canSend ? (
          <div className="flex flex-col items-start gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={BTN_SECONDARY} onClick={send.resume} data-testid="continue-sending">
                Continue
              </button>
              <button type="button" className={BTN_DANGER_TEXT} onClick={send.askStop} data-testid="stop-paused">
                Stop sending
              </button>
            </div>
            {state.kind === "paused" && (
              <p className="m-0 text-ink-2">Keep this page open until it finishes.</p>
            )}
          </div>
        ) : (
          <p className="m-0 text-ink-2">An owner or admin can continue this.</p>
        ))}

      {state.kind === "done" && (
        <>
          <FailedPeople send={send} counts={state.counts} canSend={canSend && !noRetry} />
          <div>
            <button type="button" className={BTN_SECONDARY} onClick={onOpenSent}>
              See who it went to
            </button>
          </div>
        </>
      )}

      <StopDialog send={send} counts={counts} />
    </section>
  )
}

function FailedPeople({ send, counts, canSend }: { send: SendHook; counts: RecipientCounts; canSend: boolean }) {
  const bad = counts.failed + counts.unconfirmed
  if (bad === 0) return null
  const { rows, loading, error } = send.failed
  return (
    <div className="flex flex-col gap-3" data-testid="failed-people">
      {loading && <p className="m-0 text-ink-2">Loading who it could not be sent to…</p>}
      {error && <SectionError onRetry={() => void send.reloadFailed()} />}
      {rows && (
        <ul className="m-0 flex list-none flex-col border-b border-border p-0">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-col gap-0.5 border-t border-border py-3">
              <span className="font-semibold break-words">{r.name}</span>
              <span className="break-all text-ink-2">{r.email}</span>
              <span className="text-ink-2">
                {recipientStatusWord(r.status)}
                {r.error ? `. ${r.error}` : ""}
              </span>
            </li>
          ))}
        </ul>
      )}
      {counts.failed > 0 && canSend && (
        <div>
          <button type="button" className={BTN_SECONDARY} onClick={() => void send.retryFailed()} data-testid="retry-failed">
            Try those again
          </button>
        </div>
      )}
    </div>
  )
}

function StopDialog({ send, counts }: { send: SendHook; counts: RecipientCounts | null }) {
  const gone = counts?.sent ?? 0
  const rest = counts ? Math.max(0, counts.total - counts.sent) : 0
  return (
    <Dialog open={send.stopAsk} onOpenChange={(next) => !next && send.cancelStop()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Stop here?</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {gone.toLocaleString("en-US")} have gone and cannot be called back. The other {rest.toLocaleString("en-US")}{" "}
            will not be sent.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={BTN_TEXT} onClick={send.cancelStop}>
            Go back
          </button>
          <button type="button" className={BTN_DANGER} onClick={() => void send.confirmStop()} data-testid="confirm-stop">
            Stop sending
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
