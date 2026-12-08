"use client"

import * as React from "react"
import Link from "next/link"
import { ChevronDown } from "lucide-react"

import { ComingUpRowItem, HistoryRowItem } from "@/components/v2/grants/grant-rows"
import { ProgressBar } from "@/components/v2/grants/progress-bar"
import { BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { longDate } from "@/lib/donor-profile/format"
import { dueWords } from "@/lib/grants/due"
import { HISTORY_CAP, historyOf } from "@/lib/grants/history"
import { historyTitle, periodLine, progressLabel, progressOf, progressWords, stillToComeAfter } from "@/lib/grants/progress"
import { thenLine } from "@/lib/grants/schedule"
import type { DueItem, GrantView, Payment } from "@/lib/grants/types"

export interface GrantCardProps {
  view: GrantView
  today: string
  onChange: (view: GrantView) => void
  onRecordPayment: (view: GrantView) => void
  onChangeDate: (view: GrantView, item: DueItem) => void
  onChangeSent: (view: GrantView, item: DueItem) => void
  onChangePayment: (view: GrantView, payment: Payment) => void
  onChanged: () => void
}

const CHEVRON_BUTTON =
  "cursor-pointer inline-flex min-h-11 items-center gap-2 rounded-xl px-2 font-semibold text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"

/** One grant: what was awarded, how far along it is, what is next, and what has gone out and come in. */
export function GrantCard({ view, today, ...cb }: GrantCardProps) {
  const { grant, items, payments, totals } = view
  const [historyAll, setHistoryAll] = React.useState(false)
  const [comingOpen, setComingOpen] = React.useState(false)

  const words = progressWords(grant.kind, grant.awardedAmount, totals.received)
  const progress = progressOf(grant.awardedAmount, totals.received)

  const unsent = items.filter((i) => i.sentAt === null).sort((a, b) => a.dueOn.localeCompare(b.dueOn) || a.title.localeCompare(b.title))
  const next = unsent[0] ?? null
  const unsentRepeats = unsent.filter((i) => i.fromRepeat)
  const lastRepeat = items
    .filter((i) => i.fromRepeat)
    .map((i) => i.dueOn)
    .sort()
    .at(-1)
  const then = grant.repeat && unsentRepeats.length > 0
    ? thenLine(grant.repeat, lastRepeat ?? null, today)
    : stillToComeAfter(items, progress.stillToCome, today)

  const history = historyOf(items, payments, today)
  const shownHistory = historyAll ? history : history.slice(0, HISTORY_CAP)

  const callbacks = {
    today,
    onChangeDate: (item: DueItem) => cb.onChangeDate(view, item),
    onChangeSent: (item: DueItem) => cb.onChangeSent(view, item),
    onChangePayment: (payment: Payment) => cb.onChangePayment(view, payment),
    onChanged: cb.onChanged,
  }

  return (
    <article
      data-testid="grant-card"
      data-grant-id={grant.id}
      className="flex min-w-0 flex-col gap-5 rounded-[20px] border border-border p-5 sm:p-6"
    >
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-4">
          <h3 className="m-0 min-w-0 text-xl leading-7 font-bold break-words">{grant.funderName}</h3>
          {grant.donorId && (
            <Link
              href={`/dashboard/donors/${grant.donorId}`}
              prefetch={false}
              data-testid="grant-open-donor"
              className={`${LINK_FOCUS} inline-flex min-h-11 items-center font-semibold text-indigo-text underline-offset-2 hover:underline`}
            >
              Open in Donors
            </Link>
          )}
        </div>
        <p data-testid="grant-period" className="m-0 text-ink-2">
          {periodLine(grant, today)}
        </p>
        {grant.purpose && <p className="m-0 text-sm leading-5 break-words text-ink-2">{grant.purpose}</p>}
      </header>

      <div className="flex flex-col gap-3">
        <p data-testid="grant-progress" className="m-0 flex flex-wrap items-baseline gap-x-3 text-ink-2">
          <span className="text-[32px] leading-10 font-bold text-ink tabular-nums">{words.figure}</span>
          <span className="tabular-nums">{words.rest}</span>
        </p>
        <ProgressBar
          label={progressLabel(grant.funderName, grant.kind, grant.awardedAmount, totals.received)}
          percent={progress.bar}
        />
        <p data-testid="grant-to-come" className="m-0 text-ink-2 tabular-nums">
          {words.toCome}
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <p data-testid="grant-next-due" className="m-0 text-ink">
          <span className="font-semibold">Next due</span>{" "}
          {next ? (
            <>
              {next.title} · <span className="tabular-nums">{next.dueOn < today ? dueWords(next.dueOn, today) : longDate(next.dueOn, today)}</span>
            </>
          ) : (
            "Nothing left to send."
          )}
        </p>
        {then && (
          <p data-testid="grant-then" className="m-0 text-ink-2">
            <span className="font-semibold text-ink">Then</span> {then}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" data-testid="grant-record-payment" className={BTN_SECONDARY} onClick={() => cb.onRecordPayment(view)}>
          Record a payment
        </button>
        <button type="button" data-testid="grant-change" className={BTN_TEXT} onClick={() => cb.onChange(view)}>
          Change
        </button>
      </div>

      {history.length > 0 && (
        <section data-testid="grant-history" className="flex flex-col">
          <h4 className="m-0 mb-1 text-lg leading-6 font-bold">{historyTitle(grant.kind)}</h4>
          <ul className="m-0 flex list-none flex-col p-0">
            {shownHistory.map((row) => (
              <HistoryRowItem key={row.key} row={row} items={items} payments={payments} {...callbacks} />
            ))}
          </ul>
          {history.length > HISTORY_CAP && !historyAll && (
            <div>
              <button type="button" data-testid="grant-history-show-all" className={BTN_TEXT} onClick={() => setHistoryAll(true)}>
                Show all {history.length}
              </button>
            </div>
          )}
        </section>
      )}

      {unsent.length > 0 && (
        <section className="flex flex-col">
          <h4 className="m-0">
            <button
              type="button"
              data-testid="grant-coming-up-toggle"
              aria-expanded={comingOpen}
              onClick={() => setComingOpen((o) => !o)}
              className={CHEVRON_BUTTON}
            >
              <ChevronDown
                aria-hidden="true"
                className={`size-[18px] transition-transform duration-150 motion-reduce:transition-none ${comingOpen ? "" : "-rotate-90"}`}
                strokeWidth={1.75}
              />
              All deadlines ({unsent.length} to come)
            </button>
          </h4>
          {comingOpen && (
            <ul className="m-0 flex list-none flex-col p-0">
              {unsent.map((item) => (
                <ComingUpRowItem key={item.id} item={item} {...callbacks} />
              ))}
            </ul>
          )}
        </section>
      )}
    </article>
  )
}
