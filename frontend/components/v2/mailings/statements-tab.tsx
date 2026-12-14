"use client"

import * as React from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"

import { getStatementPreviewV2, getStatementsV2, queueStatementsV2, sendStatementTestV2 } from "@/app/actions/statements"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { PreviewFrame } from "@/components/v2/mailings/email-preview"
import { HoldLine, SendProgress } from "@/components/v2/mailings/send-panel"
import {
  INPUT,
  NotFound,
  SECTION_TITLE,
  Skel,
  TEXTAREA,
  browserTimeZone,
  rememberContinue,
} from "@/components/v2/mailings/shared"
import { HOLD_SECONDS, isRunning, useSend, type QueueStepResult } from "@/components/v2/mailings/use-send"
import { listStatus, mailingDate } from "@/lib/mailings/format"
import {
  STATEMENT_NOTE_MAX,
  canTick,
  needsSecondCopy,
  selectionOf,
  yearCounts,
  type StatementPerson,
} from "@/lib/statements/rules"
import type { StatementsData, StatementSend } from "@/lib/statements/types"
import {
  STATEMENT_WORDS as W,
  confirmBody,
  confirmTitle,
  dafLine,
  giftCountWord,
  money,
  noEmailLine,
  noteCount,
  previewNote,
  refusalSentence,
  secondCopyBody,
  sendLabel,
  sendTitle,
  stateWord,
  statementCapSentence,
  statementMonthSentence,
  tickedLine,
  yearLine,
} from "@/lib/statements/words"
import { cn } from "@/lib/utils"

/** Rows shown at first, and added by "Show more". */
const PAGE = 50
/** A box to find someone appears once the list is longer than this. */
const FIND_FROM = 12
/** People at one address that a preview puts together (the server's own limit). */
const TOGETHER_MAX = 20
const FRAME = "h-[560px] xl:h-[calc(100dvh-17rem)] xl:min-h-[420px]"

type Failure = "not_found" | "error"

/**
 * The Year-end statements tab of Mailings: choose the year, tick who gets one,
 * add an optional note, look at anyone's real statement, send yourself a test,
 * then send. Every figure comes from the server; this screen holds only the
 * ticks and the note.
 */
export function StatementsTab({ onOpenEmails }: { onOpenEmails: () => void }) {
  // A finished send starts the tab afresh: a new list, no ticks.
  const [round, setRound] = React.useState(0)
  return <Statements key={round} onOpenEmails={onOpenEmails} onStartOver={() => setRound((n) => n + 1)} />
}

function Statements({ onOpenEmails, onStartOver }: { onOpenEmails: () => void; onStartOver: () => void }) {
  const [data, setData] = React.useState<StatementsData | null>(null)
  const [failure, setFailure] = React.useState<Failure | null>(null)
  /** The year being loaded, while it differs from the one on screen. */
  const [pendingYear, setPendingYear] = React.useState<number | null>(null)
  const [note, setNote] = React.useState("")
  const requestId = React.useRef(0)

  const load = React.useCallback(async (year?: number) => {
    const id = ++requestId.current
    try {
      const result = await getStatementsV2({ year, timeZone: browserTimeZone() })
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailure(null)
      } else {
        setFailure(result.reason === "unauthorized" || result.reason === "disabled" ? "not_found" : "error")
      }
    } catch {
      if (id === requestId.current) setFailure("error")
    }
    if (id === requestId.current) setPendingYear(null)
  }, [])

  React.useEffect(() => {
    void Promise.resolve().then(() => load())
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  const chooseYear = React.useCallback(
    (year: number) => {
      setPendingYear(year)
      setFailure(null)
      void load(year)
    },
    [load]
  )

  if (failure === "not_found") return <NotFound message="We couldn't find this page." backLabel="Go to Home" />
  if (!data) {
    if (failure === "error") {
      return (
        <SectionError
          onRetry={() => {
            setFailure(null)
            void load()
          }}
        />
      )
    }
    return <StatementsSkeleton />
  }
  if (!data.setUp) return <p className="m-0 text-lg">{W.notSetUp}</p>

  return (
    <StatementsForm
      // A different year is a different list: its ticks start empty.
      key={data.year}
      data={data}
      pendingYear={pendingYear}
      failed={failure === "error"}
      note={note}
      onNote={setNote}
      onYear={chooseYear}
      onReload={() => load(data.year)}
      onOpenEmails={onOpenEmails}
      onStartOver={onStartOver}
    />
  )
}

function StatementsSkeleton() {
  return (
    <div aria-busy="true" className="flex max-w-[560px] flex-col gap-10">
      <span className="sr-only">Loading year-end statements</span>
      <div className="flex flex-col gap-3">
        <Skel className="h-7 w-32" />
        <Skel className="h-11 w-40" />
        <Skel className="h-5 w-72 max-w-full" />
      </div>
      <ListSkeleton />
    </div>
  )
}

function ListSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <Skel className="h-7 w-36" />
      {[0, 1, 2, 3].map((row) => (
        <Skel key={row} className="h-14 w-full" />
      ))}
    </div>
  )
}

type PreviewState =
  | { kind: "none" }
  | { kind: "loading"; html: string | null; name: string | null }
  | { kind: "ready"; html: string; name: string }
  | { kind: "error" }

type TestState = { kind: "idle" } | { kind: "sending" } | { kind: "sent"; to: string } | { kind: "failed"; message: string }

interface FormProps {
  data: StatementsData
  pendingYear: number | null
  failed: boolean
  note: string
  onNote: (note: string) => void
  onYear: (year: number) => void
  onReload: () => Promise<void>
  onOpenEmails: () => void
  onStartOver: () => void
}

function StatementsForm({ data, pendingYear, failed, note, onNote, onYear, onReload, onOpenEmails, onStartOver }: FormProps) {
  const router = useRouter()
  const { year, people } = data
  const timeZone = browserTimeZone()

  // ── Ticks ──
  const [ticks, setTicks] = React.useState<ReadonlySet<string>>(() => new Set())
  const [secondCopies, setSecondCopies] = React.useState<ReadonlySet<string>>(() => new Set())
  /** The row asking "Send a second copy?". */
  const [asking, setAsking] = React.useState<string | null>(null)
  const [find, setFind] = React.useState("")
  const [shown, setShown] = React.useState(PAGE)
  const boxes = React.useRef(new Map<string, HTMLInputElement>())

  // What counts as ticked is worked out against the list as it is now: someone who has since been
  // sent theirs, or can no longer be emailed, is not carried along by an old tick.
  const ticked = React.useMemo(() => {
    const set = new Set<string>()
    for (const p of people) {
      if (!ticks.has(p.donorId) || !canTick(p.state)) continue
      if (needsSecondCopy(p.state) && !secondCopies.has(p.donorId)) continue
      set.add(p.donorId)
    }
    return set
  }, [people, ticks, secondCopies])
  const selection = React.useMemo(() => selectionOf(people, ticked), [people, ticked])
  const tickedPeople = React.useMemo(() => people.filter((p) => ticked.has(p.donorId)), [people, ticked])
  const counts = React.useMemo(() => yearCounts(people), [people])

  const setTick = (person: StatementPerson, on: boolean) => {
    if (!on) {
      setTicks((prev) => without(prev, person.donorId))
      setSecondCopies((prev) => without(prev, person.donorId))
      return
    }
    if (needsSecondCopy(person.state)) {
      setAsking(person.donorId)
      return
    }
    setTicks((prev) => new Set(prev).add(person.donorId))
  }
  const answerSecondCopy = (person: StatementPerson, yes: boolean) => {
    setAsking(null)
    if (yes) {
      setTicks((prev) => new Set(prev).add(person.donorId))
      setSecondCopies((prev) => new Set(prev).add(person.donorId))
    }
    requestAnimationFrame(() => boxes.current.get(person.donorId)?.focus())
  }
  const tickEveryoneReady = () => {
    setAsking(null)
    setTicks((prev) => {
      const next = new Set(prev)
      for (const p of people) if (p.state === "ready") next.add(p.donorId)
      return next
    })
  }
  const clearTicks = () => {
    setAsking(null)
    setTicks(new Set())
    setSecondCopies(new Set())
  }

  const wanted = find.trim().toLowerCase()
  const listed = React.useMemo(
    () => (wanted ? people.filter((p) => p.name.toLowerCase().includes(wanted)) : people),
    [people, wanted]
  )

  // ── Whose statement is shown ──
  const [showId, setShowId] = React.useState<string | null>(null)
  const shownPerson = tickedPeople.find((p) => p.donorId === showId) ?? tickedPeople[0] ?? null
  const shownId = shownPerson?.donorId ?? null
  /** Ticked people at the same address: they get one email between them, so the preview shows it that way. */
  const withIds = React.useMemo(() => {
    if (!shownPerson || shownPerson.addressGroup === null) return []
    return tickedPeople
      .filter((p) => p.donorId !== shownPerson.donorId && p.addressGroup === shownPerson.addressGroup)
      .slice(0, TOGETHER_MAX)
      .map((p) => p.donorId)
  }, [shownPerson, tickedPeople])
  const withKey = withIds.join(",")

  const [preview, setPreview] = React.useState<PreviewState>({ kind: "none" })
  const [previewTry, setPreviewTry] = React.useState(0)
  React.useEffect(() => {
    let cancelled = false
    if (!shownId) {
      void Promise.resolve().then(() => !cancelled && setPreview({ kind: "none" }))
      return () => void (cancelled = true)
    }
    void Promise.resolve().then(() => {
      if (cancelled) return
      setPreview((p) => ({
        kind: "loading",
        html: p.kind === "ready" || p.kind === "loading" ? p.html : null,
        name: p.kind === "ready" || p.kind === "loading" ? p.name : null,
      }))
    })
    // The note is typed: wait for a pause before asking for the statement again.
    const timer = setTimeout(async () => {
      let next: PreviewState
      try {
        const result = await getStatementPreviewV2({
          year,
          donorId: shownId,
          withIds: withKey ? withKey.split(",") : [],
          note,
          timeZone: browserTimeZone(),
        })
        next = result.ok ? { kind: "ready", html: result.html, name: result.name } : { kind: "error" }
      } catch {
        next = { kind: "error" }
      }
      if (!cancelled) setPreview(next)
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [year, shownId, withKey, note, previewTry])

  // ── The test ──
  const [test, setTest] = React.useState<TestState>({ kind: "idle" })
  async function sendTest() {
    if (!shownId) return
    setTest({ kind: "sending" })
    try {
      const result = await sendStatementTestV2({ year, donorId: shownId, withIds, note, timeZone: browserTimeZone() })
      if (result.ok) setTest({ kind: "sent", to: result.to })
      else setTest({ kind: "failed", message: result.message ?? refusalSentence(result.reason, year) })
    } catch {
      setTest({ kind: "failed", message: refusalSentence("send_failed", year) })
    }
  }

  // ── Sending ──
  const noteTooLong = note.trim().length > STATEMENT_NOTE_MAX
  const latest = React.useRef({ ids: [] as string[], secondCopies: [] as string[], note })
  React.useEffect(() => {
    latest.current = { ids: tickedPeople.map((p) => p.donorId), secondCopies: selection.secondCopies, note }
  })
  const queue = React.useCallback(
    async (expected: number): Promise<QueueStepResult> => {
      const now = latest.current
      const result = await queueStatementsV2({
        year,
        donorIds: now.ids,
        secondCopyIds: now.secondCopies,
        note: now.note,
        expectedCount: expected,
        timeZone: browserTimeZone(),
      })
      if (result.ok) return { ok: true, id: result.id, total: result.total }
      // Whatever stopped it, the list on screen may be out of date: read it again.
      void onReload()
      return { ok: false, notice: result.message ?? refusalSentence(result.reason, year) }
    },
    [year, onReload]
  )
  const noop = React.useCallback(() => undefined, [])
  const flush = React.useCallback(async () => true, [])
  const send = useSend({
    mailingId: null,
    queue,
    pausedCounts: null,
    autoContinue: false,
    flush,
    sentThisMonth: data.sentThisMonth,
    limits: data.limits,
    onCountChanged: noop,
    onInvalid: noop,
  })
  const state = send.state
  const holding = state.kind === "hold"
  const LOCKED = holding ? "opacity-60" : ""

  const problems: string[] = []
  if (!data.configured) problems.push(W.notConfigured)
  else if (data.fromName === null) problems.push(W.senderNeeded)
  if (data.active.some((s) => s.year === year)) problems.push(refusalSentence("running", year))
  if (noteTooLong) problems.push(`Shorten the note to ${STATEMENT_NOTE_MAX} characters.`)
  if (selection.people > 0) {
    const cap = statementCapSentence(selection.emails, data.limits)
    const month = cap ? null : statementMonthSentence(data.sentThisMonth, selection.emails, data.limits)
    if (cap) problems.push(cap)
    if (month) problems.push(month)
  }

  if (isRunning(state)) {
    return (
      <div className="flex flex-col gap-6" data-testid="statements-tab">
        <p className="m-0 text-lg font-semibold">{sendTitle(year)}</p>
        <SendProgress
          send={send}
          canSend={data.canSend}
          noRetry
          onOpenSent={() => send.mailingId && router.push(`/dashboard/mailings/${send.mailingId}`)}
        />
        {state.kind === "done" && (
          <div>
            <button type="button" className={BTN_TEXT} onClick={onStartOver} data-testid="statements-back">
              {W.backToList}
            </button>
          </div>
        )}
      </div>
    )
  }

  const loadingYear = pendingYear !== null && pendingYear !== year
  const noteId = "statement-note"

  return (
    <div className="flex flex-col gap-10" data-testid="statements-tab">
      <p className="m-0 max-w-[62ch] text-ink-2">{W.about}</p>

      <div className="flex flex-col gap-10 xl:grid xl:grid-cols-[minmax(0,560px)_minmax(0,672px)] xl:grid-rows-[auto_auto_auto_1fr] xl:gap-x-10">
        <section aria-labelledby="statements-year" inert={holding} className={cn("flex min-w-0 flex-col gap-3", LOCKED)}>
          <h2 id="statements-year" className={SECTION_TITLE}>
            1. {W.yearTitle}
          </h2>
          <div className="flex flex-col gap-2">
            <label htmlFor="statement-year" className="font-semibold">
              {W.yearLabel}
            </label>
            <select
              id="statement-year"
              className={cn(INPUT, "max-w-[200px]")}
              value={pendingYear ?? year}
              onChange={(e) => onYear(Number(e.target.value))}
              data-testid="statement-year"
            >
              {data.years.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          {!loadingYear && (
            <p className="m-0 tabular-nums" data-testid="statement-year-line">
              {yearLine(counts.gave, counts.withEmail, year)}
            </p>
          )}
          {failed && <SectionError onRetry={() => onYear(pendingYear ?? year)} />}
        </section>

        {loadingYear ? (
          <ListSkeleton />
        ) : (
          <>
            <section aria-labelledby="statements-who" inert={holding} className={cn("flex min-w-0 flex-col gap-3", LOCKED)}>
              <h2 id="statements-who" className={SECTION_TITLE}>
                2. {W.whoTitle}
              </h2>
              {people.length === 0 ? (
                <p className="m-0 text-ink-2">{W.nobody}</p>
              ) : (
                <>
                  <div className="-my-1 flex flex-wrap items-center gap-x-2">
                    <button type="button" className={BTN_TEXT} onClick={tickEveryoneReady} disabled={counts.ready === 0} data-testid="tick-ready">
                      {W.everyoneReady}
                    </button>
                    <button type="button" className={BTN_TEXT} onClick={clearTicks} disabled={ticks.size === 0} data-testid="tick-clear">
                      {W.clear}
                    </button>
                  </div>
                  {people.length > FIND_FROM && (
                    <div className="flex flex-col gap-2">
                      <label htmlFor="statement-find" className="font-semibold">
                        {W.find}
                      </label>
                      <input
                        id="statement-find"
                        type="search"
                        autoComplete="off"
                        className={INPUT}
                        value={find}
                        onChange={(e) => {
                          setFind(e.target.value)
                          setShown(PAGE)
                        }}
                      />
                    </div>
                  )}
                  <ul className="m-0 flex list-none flex-col border-b border-border p-0" data-testid="statement-people">
                    {listed.slice(0, shown).map((p) => (
                      <PersonRow
                        key={p.donorId}
                        person={p}
                        year={year}
                        nowIso={data.nowIso}
                        timeZone={timeZone}
                        ticked={ticked.has(p.donorId)}
                        asking={asking === p.donorId}
                        onTick={(on) => setTick(p, on)}
                        onAnswer={(yes) => answerSecondCopy(p, yes)}
                        boxRef={(el) => {
                          if (el) boxes.current.set(p.donorId, el)
                          else boxes.current.delete(p.donorId)
                        }}
                      />
                    ))}
                  </ul>
                  {wanted && listed.length === 0 && <p className="m-0 text-ink-2">Nobody by that name gave in {year}.</p>}
                  {listed.length > shown && (
                    <div>
                      <button type="button" className={BTN_SECONDARY} onClick={() => setShown((n) => n + PAGE)}>
                        {W.showMore}
                      </button>
                      <p className="m-0 pt-2 text-sm leading-5 text-ink-2 tabular-nums">
                        Showing {shown.toLocaleString("en-US")} of {listed.length.toLocaleString("en-US")}.
                      </p>
                    </div>
                  )}
                  <p className="m-0 font-semibold tabular-nums" role="status" aria-live="polite" data-testid="ticked-line">
                    {tickedLine(selection.people, selection.emails)}
                  </p>
                  {noEmailLine(counts.noEmail) && <p className="m-0 text-ink-2 tabular-nums">{noEmailLine(counts.noEmail)}</p>}
                </>
              )}
            </section>

            <section aria-labelledby="statements-says" inert={holding} className={cn("flex min-w-0 flex-col gap-4", LOCKED)}>
              <h2 id="statements-says" className={SECTION_TITLE}>
                3. {W.saysTitle}
              </h2>
              <p className="m-0 text-ink-2">{W.saysAbout}</p>
              <div className="flex flex-col gap-1">
                <span className="text-sm leading-5 font-semibold text-ink-2">{W.subjectLabel}</span>
                <span className="break-words" data-testid="statement-subject">
                  {data.subject}
                </span>
              </div>
              <div className="flex min-w-0 flex-col gap-2">
                <label htmlFor={noteId} className="font-semibold">
                  {W.noteLabel}
                </label>
                <textarea
                  id={noteId}
                  rows={4}
                  className={TEXTAREA}
                  value={note}
                  onChange={(e) => onNote(e.target.value)}
                  aria-describedby={`${noteId}-hint ${noteId}-count`}
                  aria-invalid={noteTooLong ? true : undefined}
                  data-testid="statement-note"
                />
                <div className="flex flex-wrap justify-between gap-x-4 text-sm leading-5 text-ink-2">
                  <span id={`${noteId}-hint`}>{W.noteHint}</span>
                  <span id={`${noteId}-count`} className={cn("tabular-nums", noteTooLong && "font-semibold text-red")}>
                    {noteCount(note.trim().length, STATEMENT_NOTE_MAX)}
                  </span>
                </div>
              </div>
              {data.missingTaxId && (
                <p className="m-0" data-testid="missing-tax-id">
                  {W.missingTaxId}{" "}
                  <Link prefetch={false} href="/settings?tab=organization" className={`${LINK_FOCUS} font-semibold text-indigo-text`}>
                    Open {W.taxLink}
                  </Link>
                </p>
              )}
            </section>

            <div className="min-w-0 xl:sticky xl:top-6 xl:col-start-2 xl:row-span-4 xl:row-start-1 xl:self-start">
              {shownPerson === null ? (
                <section aria-labelledby="statement-preview" className="flex min-w-0 flex-col gap-4" data-testid="email-preview">
                  <h2 id="statement-preview" className={SECTION_TITLE}>
                    Preview
                  </h2>
                  <p className="m-0 rounded-[20px] border border-border bg-surface p-6 text-ink-2">{W.showNone}</p>
                </section>
              ) : (
                <PreviewFrame
                  headingId="statement-preview"
                  frameClassName={FRAME}
                  title={W.previewTitle}
                  html={preview.kind === "ready" || preview.kind === "loading" ? (preview.html ?? "") : ""}
                  note={
                    preview.kind === "error"
                      ? W.previewFailed
                      : preview.kind === "ready"
                        ? previewNote(preview.name)
                        : "Building the statement…"
                  }
                  controls={
                    <div className="flex flex-col gap-2">
                      <label htmlFor="statement-show" className="font-semibold">
                        {W.show}
                      </label>
                      <select
                        id="statement-show"
                        className={INPUT}
                        value={shownPerson.donorId}
                        onChange={(e) => setShowId(e.target.value)}
                        data-testid="statement-show"
                      >
                        {tickedPeople.map((p) => (
                          <option key={p.donorId} value={p.donorId}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                      {preview.kind === "error" && (
                        <div>
                          <button type="button" className={BTN_TEXT} onClick={() => setPreviewTry((n) => n + 1)}>
                            {W.tryAgain}
                          </button>
                        </div>
                      )}
                    </div>
                  }
                />
              )}
            </div>

            <section aria-labelledby="statements-send" className="flex min-w-0 flex-col gap-5">
              <h2 id="statements-send" className={SECTION_TITLE}>
                4. {W.sendTitle}
              </h2>

              {problems.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className="m-0 font-semibold">{W.beforeSend}</p>
                  <ul className="m-0 list-disc pl-5 text-ink-2" data-testid="send-problems">
                    {problems.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                  {data.configured && data.fromName === null && (
                    <div>
                      <button type="button" className={BTN_TEXT} onClick={onOpenEmails}>
                        {W.senderLink}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {!holding && (
                <div className="flex flex-col items-start gap-2">
                  <button
                    type="button"
                    className={BTN_SECONDARY}
                    onClick={() => void sendTest()}
                    disabled={test.kind === "sending" || shownId === null || noteTooLong}
                    data-testid="statement-test"
                  >
                    {test.kind === "sending" ? W.testing : W.test}
                  </button>
                  <p className="m-0 text-sm leading-5 text-ink-2">{W.testAbout}</p>
                  <div role="status" aria-live="polite" className="text-base">
                    {test.kind === "sent" && (
                      <p className="m-0 text-green">
                        {W.testSent} {test.to}.
                      </p>
                    )}
                    {test.kind === "failed" && <p className="m-0 text-red">{test.message}</p>}
                  </div>
                </div>
              )}

              {!data.canSend ? (
                <p className="m-0 text-ink-2">{W.membersLine}</p>
              ) : holding ? (
                <HoldLine send={send} />
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <button
                    type="button"
                    className={cn(BTN_PRIMARY, "h-12")}
                    disabled={problems.length > 0 || selection.people === 0 || test.kind === "sending"}
                    onClick={() => send.openConfirm(selection.people)}
                    data-testid="send-button"
                  >
                    {sendLabel(selection.people)}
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
            </section>
          </>
        )}
      </div>

      {!loadingYear && <SendLists active={data.active} sent={data.sent} canSend={data.canSend} nowIso={data.nowIso} timeZone={timeZone} />}

      <ConfirmDialog
        open={state.kind === "confirm"}
        year={year}
        fromName={data.fromName ?? ""}
        people={selection.people}
        emails={selection.emails}
        secondCopies={selection.secondCopies.length}
        onCancel={send.cancelConfirm}
        onSend={send.sendNow}
      />
    </div>
  )
}

function without(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!set.has(id)) return set
  const next = new Set(set)
  next.delete(id)
  return next
}

// ── One person ──────────────────────────────────────────────────────────────

function PersonRow({
  person,
  year,
  nowIso,
  timeZone,
  ticked,
  asking,
  onTick,
  onAnswer,
  boxRef,
}: {
  person: StatementPerson
  year: number
  nowIso: string
  timeZone: string
  ticked: boolean
  asking: boolean
  onTick: (on: boolean) => void
  onAnswer: (yes: boolean) => void
  boxRef: (el: HTMLInputElement | null) => void
}) {
  const tickable = canTick(person.state)
  const daf = dafLine(person.dafTotal, person.dafCount)
  const boxId = `statement-tick-${person.donorId}`
  const word = stateWord(person, nowIso, timeZone)
  const body = (
    <>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold break-words">{person.name}</span>
        <span className="text-ink-2 tabular-nums">
          {money(person.total)} · {giftCountWord(person.giftCount)}
        </span>
        {daf && <span className="text-sm leading-5 text-ink-2 tabular-nums">{daf}</span>}
        {person.unsubscribed && <span className="text-sm leading-5 text-ink-2">{W.unsubscribed}</span>}
      </span>
      <span className={cn("shrink-0 text-right", person.state === "ready" ? "text-ink" : "text-ink-2")} data-testid="statement-state">
        {word}
      </span>
    </>
  )
  return (
    <li className="flex flex-col border-t border-border" data-testid="statement-person" data-state={person.state}>
      {tickable ? (
        <label htmlFor={boxId} className="flex min-h-11 cursor-pointer items-start gap-3 py-3">
          <input
            ref={boxRef}
            id={boxId}
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 cursor-pointer accent-indigo"
            checked={ticked}
            onChange={(e) => onTick(e.target.checked)}
          />
          {body}
        </label>
      ) : (
        // No tick: there is nowhere to send it.
        <div className="flex min-h-11 items-start gap-3 py-3">
          <span aria-hidden="true" className="size-5 shrink-0" />
          {body}
        </div>
      )}
      {asking && <SecondCopy person={person} year={year} nowIso={nowIso} timeZone={timeZone} onAnswer={onAnswer} />}
    </li>
  )
}

/** "Send a second copy?", asked in place under the row. */
function SecondCopy({
  person,
  year,
  nowIso,
  timeZone,
  onAnswer,
}: {
  person: StatementPerson
  year: number
  nowIso: string
  timeZone: string
  onAnswer: (yes: boolean) => void
}) {
  const first = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => {
    first.current?.focus()
  }, [])
  const titleId = `second-copy-${person.donorId}`
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="mb-3 ml-8 flex flex-col gap-2 rounded-xl bg-surface p-4"
      data-testid="second-copy"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation()
          onAnswer(false)
        }
      }}
    >
      <p id={titleId} className="m-0 font-semibold">
        {W.secondCopyTitle}
      </p>
      <p className="m-0 text-ink-2">{secondCopyBody(person, year, nowIso, timeZone)}</p>
      <div className="flex flex-wrap gap-2">
        <button ref={first} type="button" className={BTN_SECONDARY} onClick={() => onAnswer(true)} data-testid="second-copy-yes">
          {W.secondCopyYes}
        </button>
        <button type="button" className={BTN_TEXT} onClick={() => onAnswer(false)}>
          {W.cancel}
        </button>
      </div>
    </div>
  )
}

// ── The confirm window ──────────────────────────────────────────────────────

function ConfirmDialog(props: {
  open: boolean
  year: number
  fromName: string
  people: number
  emails: number
  secondCopies: number
  onCancel: () => void
  onSend: () => void
}) {
  // The window fades out after it closes: it keeps saying what it asked.
  const [asked, setAsked] = React.useState({ people: 0, emails: 0, secondCopies: 0 })
  if (props.open && (asked.people !== props.people || asked.emails !== props.emails || asked.secondCopies !== props.secondCopies)) {
    setAsked({ people: props.people, emails: props.emails, secondCopies: props.secondCopies })
  }
  return (
    <Dialog open={props.open} onOpenChange={(next) => !next && props.onCancel()}>
      <DialogContent className="sm:max-w-md" data-testid="confirm-send">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">{confirmTitle(asked.people)}</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {confirmBody({ year: props.year, fromName: props.fromName, ...asked })} {W.noRecall}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={BTN_TEXT} onClick={props.onCancel}>
            {W.goBack}
          </button>
          <button type="button" className={BTN_PRIMARY} onClick={props.onSend} data-testid="send-now">
            {W.sendNow}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ── Sends already started ───────────────────────────────────────────────────

const ROW = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border py-3"

const statusOf = (s: StatementSend): string =>
  listStatus({
    id: s.id,
    subject: "",
    status: s.status,
    audienceLabel: "",
    counts: s.counts,
    updatedAt: s.updatedAt,
    queuedAt: null,
    finishedAt: s.finishedAt,
    sentByName: s.sentByName,
  })

function SendLists({
  active,
  sent,
  canSend,
  nowIso,
  timeZone,
}: {
  active: StatementSend[]
  sent: StatementSend[]
  canSend: boolean
  nowIso: string
  timeZone: string
}) {
  if (active.length === 0 && sent.length === 0) return null
  return (
    <div className="flex flex-col gap-10">
      {active.length > 0 && (
        <section aria-labelledby="statements-active" className="flex flex-col gap-3">
          <h2 id="statements-active" className={SECTION_TITLE}>
            {W.activeTitle}
          </h2>
          <ul className="m-0 flex list-none flex-col border-b border-border p-0" data-testid="statements-active-list">
            {active.map((s) => (
              <li key={s.id} className={ROW}>
                <div className="flex min-w-0 flex-col">
                  <span className="font-semibold break-words">{s.title}</span>
                  <span className="text-ink-2 tabular-nums">{statusOf(s)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {canSend && (
                    <Link
                      prefetch={false}
                      href={`/dashboard/mailings/${s.id}`}
                      className={BTN_SECONDARY}
                      onClick={() => rememberContinue(s.id)}
                    >
                      {W.continue}
                    </Link>
                  )}
                  <Link prefetch={false} href={`/dashboard/mailings/${s.id}`} className={BTN_TEXT}>
                    {W.open}
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {sent.length > 0 && (
        <section aria-labelledby="statements-sent" className="flex flex-col gap-3">
          <h2 id="statements-sent" className={SECTION_TITLE}>
            {W.sentTitle}
          </h2>
          <ul className="m-0 flex list-none flex-col border-b border-border p-0" data-testid="statements-sent-list">
            {sent.map((s) => {
              const when = mailingDate(s.finishedAt ?? s.updatedAt, nowIso, timeZone)
              return (
                <li key={s.id} className="border-t border-border">
                  <Link
                    prefetch={false}
                    href={`/dashboard/mailings/${s.id}`}
                    className={`${LINK_FOCUS} flex min-h-11 flex-col justify-center py-3`}
                  >
                    <span className="font-semibold break-words">
                      {s.title} · {statusOf(s)}
                    </span>
                    <span className="text-ink-2 tabular-nums">
                      {when}
                      {s.sentByName ? ` · ${s.sentByName}` : ""}
                    </span>
                  </Link>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
