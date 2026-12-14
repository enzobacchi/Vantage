"use client"

import * as React from "react"
import { useRouter } from "next/navigation"
import { Check } from "lucide-react"
import { toast } from "sonner"

import { createMailingV2, getMailingRecipientsV2 } from "@/app/actions/mailings"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { EmailPreview, PreviewFrame } from "@/components/v2/mailings/email-preview"
import { BackLink, PAGE_TITLE, SECTION_TITLE, browserTimeZone, stoppedLine } from "@/components/v2/mailings/shared"
import { leftOutSentence } from "@/lib/mailings/audience"
import { recipientStatusWord, sentLine } from "@/lib/mailings/format"
import type { MailingEditorData, RecipientRow } from "@/lib/mailings/types"
import { STATEMENT_WORDS, STATEMENTS_HREF, sentPreviewNote } from "@/lib/statements/words"

const PAGE = 200

type RowsState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; rows: RecipientRow[] }

/** A sent or stopped email: how it went, who it was for, the email as sent, and the people it went to. */
export function SentView({ data }: { data: MailingEditorData }) {
  const router = useRouter()
  const { mailing, statement } = data
  const [rows, setRows] = React.useState<RowsState>({ kind: "loading" })
  const [shown, setShown] = React.useState(PAGE)
  const [creating, setCreating] = React.useState(false)
  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    try {
      const result = await getMailingRecipientsV2({ id: mailing.id })
      if (id !== requestId.current) return
      setRows(result.ok ? { kind: "ready", rows: result.rows } : { kind: "error" })
    } catch {
      if (id === requestId.current) setRows({ kind: "error" })
    }
  }, [mailing.id])

  React.useEffect(() => {
    void Promise.resolve().then(load)
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load])

  async function startAgain() {
    setCreating(true)
    try {
      const result = await createMailingV2({ fromId: mailing.id })
      if (result.ok) {
        router.push(`/dashboard/mailings/${result.id}`)
        return
      }
      toast.error(result.message ?? "Couldn't start a new email from this one. Try again.")
    } catch {
      toast.error("Couldn't start a new email from this one. Try again.")
    }
    setCreating(false)
  }

  const stopped = mailing.status === "stopped"
  const line = stopped
    ? `${stoppedLine(mailing.counts)}.`
    : sentLine({
        counts: mailing.counts,
        finishedAt: mailing.finishedAt,
        sentByName: mailing.sentByName,
        todayIso: new Date().toISOString(),
        timeZone: browserTimeZone(),
      })
  const left = mailing.leftOut ? leftOutSentence(mailing.leftOut) : null
  // As it was sent: the details frozen when sending started, not today's.
  const sentOrg = mailing.sentOrg ?? {
    name: data.sender?.senderName ?? data.org.name,
    logoUrl: data.org.logoUrl,
    postalAddress: data.sender?.postalAddress ?? null,
  }

  return (
    <div
      data-testid="mailing-editor"
      className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10 xl:max-w-[1208px]"
    >
      <header className="flex flex-col items-start gap-2">
        {statement ? <BackLink href={STATEMENTS_HREF} label={STATEMENT_WORDS.tab} /> : <BackLink />}
        <h1 className={`${PAGE_TITLE} break-words`}>{statement?.title ?? (mailing.subject.trim() || "Group email")}</h1>
      </header>

      <div className="flex flex-col gap-10 xl:grid xl:grid-cols-[minmax(0,560px)_minmax(0,672px)] xl:grid-rows-[auto_1fr] xl:gap-x-10">
        <div className="flex min-w-0 flex-col gap-6">
          <p
            className={`m-0 flex items-center gap-2 text-lg font-semibold tabular-nums ${stopped ? "text-ink" : "text-green"}`}
            data-testid="sent-line"
          >
            {!stopped && <Check aria-hidden="true" className="size-[18px] shrink-0" strokeWidth={1.75} />}
            {line}
          </p>
          {statement ? (
            // A statement is built from each person's gifts: there is nothing to use again.
            <div className="flex flex-col gap-1">
              <h2 className="m-0 text-sm leading-5 font-semibold text-ink-2">{STATEMENT_WORDS.subjectLabel}</h2>
              <p className="m-0 break-words">{mailing.subject}</p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <h2 className="m-0 text-sm leading-5 font-semibold text-ink-2">Who it was for</h2>
                <p className="m-0">{mailing.audienceLabel || "People whose addresses were added by hand"}</p>
                {left && <p className="m-0 text-ink-2 tabular-nums">{left}</p>}
              </div>
              <div>
                <button type="button" className={BTN_SECONDARY} onClick={() => void startAgain()} disabled={creating}>
                  {creating ? "Starting…" : "Use again"}
                </button>
              </div>
            </>
          )}
        </div>

        <div className="xl:sticky xl:top-6 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:self-start">
          {statement ? (
            statement.previewHtml !== null ? (
              <PreviewFrame
                html={statement.previewHtml}
                title={STATEMENT_WORDS.previewTitle}
                note={sentPreviewNote(statement.previewName ?? "")}
                frameClassName="h-[560px] xl:h-[calc(100dvh-15rem)] xl:min-h-[420px]"
              />
            ) : (
              <p className="m-0 rounded-[20px] border border-border bg-surface p-6 text-ink-2">{STATEMENT_WORDS.previewFailed}</p>
            )
          ) : (
            <EmailPreview
              subject={mailing.subject}
              look={mailing.look}
              blocks={mailing.blocks}
              orgName={sentOrg.name}
              logoUrl={sentOrg.logoUrl}
              postalAddress={sentOrg.postalAddress}
              frameClassName="h-[560px] xl:h-[calc(100dvh-15rem)] xl:min-h-[420px]"
            />
          )}
        </div>

        <section aria-labelledby="people-heading" className="flex min-w-0 flex-col gap-3">
          <h2 id="people-heading" className={SECTION_TITLE}>
            Who it went to
          </h2>
          {rows.kind === "loading" && <p className="m-0 text-ink-2">Loading…</p>}
          {rows.kind === "error" && <SectionError onRetry={() => void load()} />}
          {rows.kind === "ready" && (
            <>
              <ul className="m-0 flex list-none flex-col border-b border-border p-0" data-testid="sent-people">
                {rows.rows.slice(0, shown).map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border py-3">
                    <div className="flex min-w-0 flex-col">
                      <span className="font-semibold break-words">{r.name}</span>
                      <span className="text-sm leading-5 break-all text-ink-2">{r.email}</span>
                    </div>
                    <span className="text-ink-2">{recipientStatusWord(r.status)}</span>
                  </li>
                ))}
              </ul>
              {rows.rows.length > shown && (
                <div>
                  <button type="button" className={BTN_SECONDARY} onClick={() => setShown((n) => n + PAGE)}>
                    Show more
                  </button>
                  <p className="m-0 pt-2 text-sm leading-5 text-ink-2 tabular-nums">
                    Showing {shown.toLocaleString("en-US")} of {rows.rows.length.toLocaleString("en-US")}.
                  </p>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}
