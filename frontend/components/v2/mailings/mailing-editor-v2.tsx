"use client"

import * as React from "react"

import { getAudienceV2, getMailingV2 } from "@/app/actions/mailings"
import { SectionError } from "@/components/v2/home/section-error"
import { BTN_TEXT } from "@/components/v2/home/home-utils"
import { AudiencePicker, PROBLEM_TEXT, type AudienceState } from "@/components/v2/mailings/audience-picker"
import { fieldId } from "@/components/v2/mailings/block-editor"
import { ContentEditor, SUBJECT_ID } from "@/components/v2/mailings/content-editor"
import { EditorSkeleton } from "@/components/v2/mailings/editor-skeleton"
import { EmailPreview } from "@/components/v2/mailings/email-preview"
import { SendControls, SendProgress } from "@/components/v2/mailings/send-panel"
import { SentView } from "@/components/v2/mailings/sent-view"
import {
  BackLink,
  NOT_SET_UP,
  NotFound,
  PAGE_TITLE,
  SECTION_TITLE,
  browserTimeZone,
  forgetContinue,
  useBeforeUnload,
  wantsContinue,
} from "@/components/v2/mailings/shared"
import { useAutosave, type SaveStatus } from "@/components/v2/mailings/use-autosave"
import { isRunning, useSend } from "@/components/v2/mailings/use-send"
import { parseContent, sendProblems, type BlockIssue } from "@/lib/mailings/blocks"
import { STATEMENT_WORDS, STATEMENTS_HREF } from "@/lib/statements/words"
import { capSentence, monthSentence } from "@/lib/mailings/caps"
import type { Audience, MailingContent, MailingEditorData } from "@/lib/mailings/types"

type Failure = "not_found" | "not_set_up" | "error"

/** One email: the draft editor, the progress of one being sent, or a sent one. */
export function MailingEditorV2({ id }: { id: string }) {
  const [data, setData] = React.useState<MailingEditorData | null>(null)
  const [failure, setFailure] = React.useState<Failure | null>(null)
  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const mine = ++requestId.current
    try {
      const result = await getMailingV2({ id })
      if (mine !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailure(null)
      } else if (result.reason === "not_found" || result.reason === "unauthorized" || result.reason === "disabled") {
        setFailure("not_found")
      } else if (result.reason === "not_set_up") {
        setFailure("not_set_up")
      } else {
        setFailure("error")
      }
    } catch {
      if (mine === requestId.current) setFailure("error")
    }
  }, [id])

  React.useEffect(() => {
    void Promise.resolve().then(load)
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  const reload = React.useCallback(() => {
    setData(null)
    setFailure(null)
    void Promise.resolve().then(load)
  }, [load])

  if (failure === "not_found") return <NotFound message="We couldn't find this email." />
  if (failure === "not_set_up") return <NotFound message={NOT_SET_UP} />
  if (failure === "error" && !data) {
    return (
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-4 py-10 text-ink sm:px-6 md:px-10">
        <BackLink />
        <SectionError onRetry={reload} />
      </div>
    )
  }
  if (!data) return <EditorSkeleton />
  if (!data.configured) return <NotFound message={NOT_SET_UP} />

  switch (data.mailing.status) {
    case "draft":
      // A statement send is never a draft: there is nothing to edit.
      if (data.statement) return <NotFound message="We couldn't find this email." />
      return <DraftEditor key={data.mailing.id} data={data} onSent={reload} />
    case "sending":
      return <SendingView key={data.mailing.id} data={data} onSent={reload} />
    default:
      return <SentView data={data} />
  }
}

// ── The draft ───────────────────────────────────────────────────────────────

const FRAME = "h-[560px] xl:h-[calc(100dvh-17rem)] xl:min-h-[420px]"
const PAGE_WRAP =
  "mx-auto flex w-full max-w-[720px] flex-col gap-8 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10 xl:max-w-[1208px]"

function SaveLine({ status, onRetry }: { status: SaveStatus; onRetry: () => void }) {
  return (
    <p role="status" aria-live="polite" className="m-0 min-h-5 text-sm leading-5 text-ink-2" data-testid="save-status">
      {(status === "pending" || status === "saving") && "Saving…"}
      {status === "saved" && "Saved."}
      {status === "failed" && (
        <button type="button" className={`${BTN_TEXT} -ml-2 !h-11 text-red`} onClick={onRetry}>
          Couldn&apos;t save. Try again
        </button>
      )}
    </p>
  )
}

function DraftEditor({ data, onSent }: { data: MailingEditorData; onSent: () => void }) {
  const { mailing } = data
  const [content, setContent] = React.useState<MailingContent>(() => ({
    subject: mailing.subject,
    look: mailing.look,
    fromStyle: mailing.fromStyle,
    blocks: mailing.blocks,
    audience: mailing.audience,
  }))
  const contentRef = React.useRef(content)
  const autosave = useAutosave(mailing.id)
  const { schedule, flush } = autosave
  const [touched, setTouched] = React.useState<ReadonlySet<string>>(() => new Set())
  const [submitted, setSubmitted] = React.useState(false)

  useBeforeUnload(autosave.unsaved)

  // Once "Send now" is pressed the email is what was confirmed: nothing can be edited during the 10 seconds.
  const locked = React.useRef(false)
  const change = React.useCallback(
    (fn: (c: MailingContent) => MailingContent) => {
      if (locked.current) return
      const next = fn(contentRef.current)
      contentRef.current = next
      setContent(next)
      schedule(next)
    },
    [schedule]
  )

  const touch = React.useCallback((key: string) => {
    setTouched((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  }, [])

  // The same checks the server makes, for the messages beside the fields.
  const issues = React.useMemo<BlockIssue[]>(() => {
    const result = parseContent(content, { imageBase: data.imageBase }, { mode: "send" })
    return result.ok ? [] : result.issues
  }, [content, data.imageBase])

  // ── The count under "Who it goes to" ──
  const [audienceState, setAudienceState] = React.useState<AudienceState>({ kind: "none" })
  const [audienceTick, setAudienceTick] = React.useState(0)
  const audienceKey = JSON.stringify(content.audience)
  React.useEffect(() => {
    const audience = JSON.parse(audienceKey) as Audience
    let cancelled = false
    const hasInput = audience.group !== null || audience.extraEmails.length > 0
    void Promise.resolve().then(() => {
      if (cancelled) return
      if (!hasInput) {
        setAudienceState({ kind: "none" })
        return
      }
      setAudienceState((s) => ({
        kind: "loading",
        previous: s.kind === "ready" ? s.preview : s.kind === "loading" ? s.previous : null,
      }))
    })
    if (!hasInput) return () => void (cancelled = true)
    const timer = setTimeout(async () => {
      let next: AudienceState
      try {
        const result = await getAudienceV2({ audience, timeZone: browserTimeZone() })
        if (result.ok) next = { kind: "ready", preview: result.data }
        else if (result.reason === "report_too_large" || result.reason === "not_found" || result.reason === "invalid")
          next = { kind: "problem", reason: result.reason }
        else next = { kind: "error" }
      } catch {
        next = { kind: "error" }
      }
      // An answer to an older choice is ignored.
      if (!cancelled) setAudienceState(next)
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [audienceKey, audienceTick])

  const count = audienceState.kind === "ready" ? audienceState.preview.count : null
  const hasSender = data.sender !== null
  const problems = React.useMemo(() => {
    const list = sendProblems(content, { count, hasSender, overCap: audienceState.kind === "ready" && audienceState.preview.overCap })
    const hasInput = content.audience.group !== null || content.audience.extraEmails.length > 0
    if (hasInput && count === null) {
      list.push(
        audienceState.kind === "problem"
          ? PROBLEM_TEXT[audienceState.reason]
          : audienceState.kind === "error"
            ? "The number of people could not be loaded."
            : "Wait for the number of people to appear."
      )
    }
    if (count !== null) {
      const cap = capSentence({ count, limits: data.limits })
      const month = cap ? null : monthSentence(data.sentThisMonth, count, data.limits)
      if (cap) list.push(cap)
      if (month) list.push(month)
    }
    return list
  }, [content, count, hasSender, audienceState, data.sentThisMonth, data.limits])

  // ── Sending ──
  const focusFirstInvalid = React.useCallback((list: BlockIssue[]) => {
    for (const issue of list) {
      const target = issue.blockId ? fieldId(issue.blockId, issue.field) : issue.field === "subject" ? SUBJECT_ID : null
      const el = target ? document.getElementById(target) : null
      if (el) {
        el.focus()
        return
      }
    }
  }, [])
  const onInvalid = React.useCallback(() => {
    setSubmitted(true)
    requestAnimationFrame(() => focusFirstInvalid(issues))
  }, [focusFirstInvalid, issues])
  const onCountChanged = React.useCallback(() => setAudienceTick((t) => t + 1), [])

  const send = useSend({
    mailingId: mailing.id,
    pausedCounts: null,
    autoContinue: false,
    flush,
    sentThisMonth: data.sentThisMonth,
    limits: data.limits,
    onCountChanged,
    onInvalid,
  })

  const holding = send.state.kind === "hold"
  React.useEffect(() => {
    locked.current = holding
  }, [holding])
  const LOCKED = holding ? "opacity-60" : ""

  function pressSend() {
    if (issues.length > 0) {
      setSubmitted(true)
      focusFirstInvalid(issues)
      return
    }
    if (count !== null) send.openConfirm(count)
  }

  const title = content.subject.trim() || "New group email"
  const senderName = data.sender?.senderName ?? data.org.name
  const fromName = data.identities?.[content.fromStyle].fromName ?? data.viewer.name

  if (isRunning(send.state)) {
    return (
      <div className={PAGE_WRAP} data-testid="mailing-editor">
        <header className="flex flex-col items-start gap-2">
          <BackLink />
          <h1 className={`${PAGE_TITLE} break-words`}>{title}</h1>
        </header>
        <SendProgress send={send} canSend={data.canSend} onOpenSent={onSent} />
      </div>
    )
  }

  return (
    <div className={PAGE_WRAP} data-testid="mailing-editor">
      <header className="flex flex-col items-start gap-2">
        <BackLink />
        <h1 className={`${PAGE_TITLE} break-words`}>{title}</h1>
        <SaveLine status={autosave.status} onRetry={() => void flush()} />
      </header>

      <div className="flex flex-col gap-10 xl:grid xl:grid-cols-[minmax(0,560px)_minmax(0,672px)] xl:grid-rows-[auto_auto_1fr] xl:gap-x-10">
        <section aria-labelledby="section-who" inert={holding} className={`flex min-w-0 flex-col gap-4 ${LOCKED}`}>
          <h2 id="section-who" className={SECTION_TITLE}>
            1. Who it goes to
          </h2>
          <AudiencePicker
            audience={content.audience}
            onChange={(audience) => change((c) => ({ ...c, audience }))}
            options={data.options}
            viewerId={data.viewer.userId}
            state={audienceState}
            sentThisMonth={data.sentThisMonth}
            limits={data.limits}
            onRetry={onCountChanged}
          />
        </section>

        <section aria-labelledby="section-says" inert={holding} className={`flex min-w-0 flex-col gap-4 ${LOCKED}`}>
          <h2 id="section-says" className={SECTION_TITLE}>
            2. What it says
          </h2>
          <ContentEditor
            content={content}
            change={change}
            data={data}
            issues={issues}
            submitted={submitted}
            touched={touched}
            touch={touch}
          />
        </section>

        <div className="min-w-0 xl:sticky xl:top-6 xl:col-start-2 xl:row-span-3 xl:row-start-1 xl:self-start">
          <EmailPreview
            subject={content.subject}
            look={content.look}
            blocks={content.blocks}
            orgName={senderName}
            logoUrl={data.org.logoUrl}
            postalAddress={data.sender?.postalAddress ?? null}
            frameClassName={FRAME}
          />
        </div>

        <section aria-labelledby="section-send" className="flex min-w-0 flex-col gap-4">
          <h2 id="section-send" className={SECTION_TITLE}>
            3. Check and send
          </h2>
          <SendControls
            mailingId={mailing.id}
            send={send}
            canSend={data.canSend}
            count={count}
            problems={problems}
            fromName={fromName}
            viewerEmail={data.viewer.email}
            flush={flush}
            onPressSend={pressSend}
            onInvalid={onInvalid}
          />
        </section>
      </div>
    </div>
  )
}

// ── Opened while it is being sent ───────────────────────────────────────────

function SendingView({ data, onSent }: { data: MailingEditorData; onSent: () => void }) {
  const { mailing } = data
  // Pressing Continue on the list carries on as soon as this opens (see `rememberContinue`).
  const [autoContinue] = React.useState(() => data.canSend && typeof window !== "undefined" && wantsContinue(mailing.id))
  React.useEffect(() => {
    forgetContinue()
  }, [])

  const noop = React.useCallback(() => undefined, [])
  const flush = React.useCallback(async () => true, [])
  const send = useSend({
    mailingId: mailing.id,
    pausedCounts: mailing.counts,
    autoContinue,
    flush,
    sentThisMonth: data.sentThisMonth,
    limits: data.limits,
    onCountChanged: noop,
    onInvalid: noop,
  })

  return (
    <div className={PAGE_WRAP} data-testid="mailing-editor">
      <header className="flex flex-col items-start gap-2">
        {data.statement ? <BackLink href={STATEMENTS_HREF} label={STATEMENT_WORDS.tab} /> : <BackLink />}
        <h1 className={`${PAGE_TITLE} break-words`}>{data.statement?.title ?? (mailing.subject.trim() || "Group email")}</h1>
      </header>
      <SendProgress send={send} canSend={data.canSend} onOpenSent={onSent} noRetry={data.statement !== null} />
    </div>
  )
}
