"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronRight, Mail, Plus } from "lucide-react"

import { getDonorPreviewV2 } from "@/app/actions/donors-list"
import { EmailComposeDialog } from "@/components/email/email-compose-dialog"
import { useQuickLog } from "@/components/touchpoints/quick-log"
import { BTN_PRIMARY, BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ScoutLine } from "@/components/v2/scout-line"
import { emailEnabled } from "@/lib/features"
import { TEMPLATES_HREF } from "@/lib/templates/rules"
import { cn } from "@/lib/utils"
import { initialsOf, mailtoHref, meterPercent, meterText, townOf } from "@/lib/donors-list/format"
import type { DonorPreview as DonorPreviewData, IndexRow } from "@/lib/donors-list/types"
import { NO_METER } from "@/lib/meter-toggle/rules"

interface DonorPreviewProps {
  donorId: string
  /** The person's row in the list, for the header while the rest loads. */
  row: IndexRow | null
  standLabel: string | null
  meterOn: boolean
  /** This person has no meter (the organisation chooses who has one). */
  noMeter?: boolean
  canLog: boolean
  /** False inside the sheet, which is already its own surface: no second border around the preview. */
  framed?: boolean
  /** Bumped when the list reloads or a touchpoint is logged: the preview reads again, quietly. */
  reloadKey: number
}

type Failure = { donorId: string; kind: "not_found" | "error" }

/** Side by side where both fit on one line each (the sheet); one above the other beside the list. */
const HALF = cn(BTN_SECONDARY, "flex-1 whitespace-nowrap")
const H3 = "m-0 text-sm/5 font-semibold text-ink-2"

function Block({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none ${className}`} />
}

function PreviewSkeleton() {
  return (
    <div aria-busy="true" className="flex flex-col gap-[22px]">
      <span className="sr-only">Loading preview</span>
      <Block className="h-14 w-full" />
      <Block className="h-6 w-full" />
      <Block className="h-10 w-full" />
      <Block className="h-20 w-full" />
    </div>
  )
}

export function DonorPreview({
  donorId,
  row,
  standLabel,
  meterOn,
  noMeter = false,
  canLog,
  framed = true,
  reloadKey,
}: DonorPreviewProps) {
  const quickLog = useQuickLog()
  const [data, setData] = React.useState<DonorPreviewData | null>(null)
  const [failure, setFailure] = React.useState<Failure | null>(null)
  const [composeOpen, setComposeOpen] = React.useState(false)
  const requestId = React.useRef(0)

  const load = React.useCallback(async () => {
    const id = ++requestId.current
    try {
      const result = await getDonorPreviewV2({
        donorId,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      if (id !== requestId.current) return
      if (result.ok) {
        setData(result.data)
        setFailure(null)
      } else if (result.reason === "not_found") {
        setFailure({ donorId, kind: "not_found" })
      } else {
        setFailure({ donorId, kind: "error" })
      }
    } catch {
      if (id === requestId.current) setFailure({ donorId, kind: "error" })
    }
  }, [donorId])

  // Also runs when `reloadKey` changes: the old content stays until the new answer arrives.
  React.useEffect(() => {
    void Promise.resolve().then(() => load())
    const counter = requestId
    return () => {
      counter.current++
    }
  }, [load, reloadKey])

  const retry = React.useCallback(() => {
    setFailure(null)
    void load()
  }, [load])

  // What belongs to this person; an answer for the one before is never shown.
  const current = data !== null && data.donorId === donorId ? data : null
  const failed = failure !== null && failure.donorId === donorId ? failure.kind : null
  const name = current?.name ?? row?.name ?? ""
  const headerLine = [row ? townOf(row) : null, standLabel].filter((p): p is string => !!p).join(" · ")
  const email = current?.email?.trim() ?? ""
  const mailLink = mailtoHref(email)

  let body: React.ReactNode
  if (current === null && failed === "not_found") {
    body = <p className="m-0 text-ink-2">We couldn&apos;t find this person.</p>
  } else if (current === null && failed === "error") {
    body = <SectionError onRetry={retry} />
  } else if (current === null) {
    body = <PreviewSkeleton />
  } else {
    body = (
      <>
        <ScoutLine dot size="line" data-testid="preview-scout">
          {current.scoutLine}
        </ScoutLine>
        {meterOn && noMeter && (
          <p data-testid="preview-no-meter" className="m-0 text-sm/5 text-ink-3">
            {NO_METER}
          </p>
        )}
        {meterOn && !noMeter && current.meter && (
          <div data-testid="preview-meter" className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3 text-sm/5">
              <span className="font-semibold text-ink">Meter</span>
              <span
                className={`tabular-nums ${current.meter.fill >= current.meter.capacity ? "font-semibold text-marigold-ink" : "text-ink-2"}`}
              >
                {meterText(current.meter)}
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className={`h-full rounded-full ${current.meter.fill >= current.meter.capacity ? "bg-marigold" : "bg-indigo"}`}
                style={{ width: `${meterPercent(current.meter)}%` }}
              />
            </div>
          </div>
        )}
        <div data-testid="preview-notes" className="flex flex-col gap-2">
          <h3 className={H3}>Things to remember</h3>
          {current.notes.length === 0 ? (
            <p className="m-0 text-ink-2">Nothing saved yet.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {current.notes.slice(0, 3).map((note) => (
                <li key={note.id} className="flex gap-3">
                  <span aria-hidden="true" className="mt-2.5 size-1.5 shrink-0 rounded-full bg-ink-3" />
                  <p className="m-0 line-clamp-3 min-w-0 font-medium break-words whitespace-pre-wrap text-ink">
                    {note.text}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div data-testid="preview-touchpoints" className="flex flex-col">
          <h3 className={`${H3} pb-2`}>Last touchpoints</h3>
          {current.touchpoints.length === 0 ? (
            <p className="m-0 border-t border-border pt-2.5 text-ink-2">No touchpoints yet.</p>
          ) : (
            current.touchpoints.slice(0, 3).map((t) => (
              <div key={t.id} className="flex justify-between gap-3 border-t border-border py-2.5">
                <span className="min-w-0 font-semibold break-words text-ink">{t.what}</span>
                <span className="shrink-0 text-right text-sm/6 text-ink-2">{t.who ? `${t.when} · ${t.who}` : t.when}</span>
              </div>
            ))
          )}
        </div>
      </>
    )
  }

  return (
    <section
      aria-label="Preview of the selected person"
      data-testid="donor-preview"
      className={cn("flex flex-col gap-[22px] bg-background text-ink", framed && "rounded-[20px] border border-border p-7")}
    >
      <div className="flex items-center gap-4">
        <div
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-indigo-soft text-lg font-bold text-indigo-text"
        >
          {initialsOf(name)}
        </div>
        <div className="flex min-w-0 flex-col">
          <h2 data-testid="preview-name" className="m-0 text-xl/7 font-bold break-words text-ink">
            {name}
          </h2>
          {headerLine && <p className="m-0 text-ink-2">{headerLine}</p>}
        </div>
      </div>
      {body}
      <div className="flex flex-col gap-3">
        <Link prefetch={false} data-testid="preview-open" href={`/dashboard/donors/${donorId}`} className={`${BTN_PRIMARY} w-full`}>
          Open profile
          <ChevronRight aria-hidden="true" size={18} strokeWidth={1.75} />
        </Link>
        <div className="flex flex-wrap gap-3">
          {canLog && quickLog.enabled && (
            <button
              type="button"
              data-testid="preview-log"
              onClick={() => quickLog.open({ id: donorId, name })}
              className={HALF}
            >
              <Plus aria-hidden="true" size={18} strokeWidth={1.75} />
              Log a touchpoint
            </button>
          )}
          {email &&
            (emailEnabled ? (
              <button
                type="button"
                data-testid="preview-write"
                onClick={() => setComposeOpen(true)}
                className={HALF}
              >
                <Mail aria-hidden="true" size={18} strokeWidth={1.75} />
                Write
              </button>
            ) : mailLink ? (
              <a data-testid="preview-write" href={mailLink} className={HALF}>
                <Mail aria-hidden="true" size={18} strokeWidth={1.75} />
                Write
              </a>
            ) : null)}
        </div>
      </div>
      {emailEnabled && email && current && (
        <EmailComposeDialog
          open={composeOpen}
          onOpenChange={setComposeOpen}
          mode="single"
          recipient={{ donorId, donorEmail: current.email, donorName: current.name }}
          manageTemplatesHref={TEMPLATES_HREF}
        />
      )}
    </section>
  )
}
