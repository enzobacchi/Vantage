"use client"

import * as React from "react"

import { useBilling, type UseBilling } from "@/components/billing/use-billing"
import { BillingSkeleton } from "@/components/v2/billing/billing-skeleton"
import { PlanList } from "@/components/v2/billing/plan-list"
import { BTN_DANGER, BTN_TEXT_RED, H2, ROW, SECTION } from "@/components/v2/billing/shared"
import { Chip } from "@/components/v2/chip"
import { ExportSection } from "@/components/v2/connections/export-section"
import { ProgressBar } from "@/components/v2/grants/progress-bar"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { SectionError } from "@/components/v2/home/section-error"
import { ScoutLine } from "@/components/v2/scout-line"
import { billingModel, type BillingModel, type Usage } from "@/lib/billing/model"
import type { BillingDetails } from "@/lib/billing/service"
import {
  CARD_NOTE,
  MANAGED_BY_ADMINS,
  SUPPORT_EMAIL,
  cancelQuestion,
  cardLine,
  formatCents,
  formatDay,
  invoiceStatusWord,
  creditLine,
  usageLabel,
  usageNote,
} from "@/lib/billing/words"
import { cn } from "@/lib/utils"

const WRAP = "mx-auto flex w-full max-w-[1208px] flex-col gap-10 px-4 py-6 text-ink sm:px-6 md:px-10 md:py-10"

function UsageBar({ kind, usage }: { kind: "people" | "scout"; usage: Usage }) {
  const label = usageLabel(kind, usage.used, usage.cap)
  const note = usageNote(kind, usage.level, usage.cap)
  return (
    <div className="flex max-w-[520px] flex-col gap-2" data-testid={`billing-usage-${kind}`}>
      <p className="m-0 tabular-nums">{label}</p>
      {usage.level !== "unlimited" && <ProgressBar label={label} percent={usage.percent} />}
      {note && <p className="m-0 text-ink-2">{note}</p>}
    </div>
  )
}

/** "Your plan": the plan's name and state in words, what it costs, and how full it is. */
function YourPlan({ model, billing }: { model: BillingModel; billing: UseBilling }) {
  const [resumeError, setResumeError] = React.useState<string | null>(null)
  return (
    <section aria-labelledby="billing-your-plan" className={SECTION}>
      <h2 id="billing-your-plan" className={H2}>
        Your plan
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-lg leading-7 font-bold" data-testid="billing-plan-name">
          {model.planName}
        </p>
        {model.owesPayment ? (
          <span className="inline-flex h-7 items-center rounded-full border border-red px-3 text-sm font-semibold text-red">
            {model.statusLabel}
          </span>
        ) : (
          <Chip variant="neutral">{model.statusLabel}</Chip>
        )}
      </div>
      <div className="flex flex-col gap-6">
        <UsageBar kind="people" usage={model.people} />
        <UsageBar kind="scout" usage={model.scout} />
      </div>
      {model.note && (
        <div className="flex flex-wrap items-center gap-x-2">
          <p className="m-0 text-ink-2">{model.note}</p>
          <a className={BTN_TEXT} href={`mailto:${SUPPORT_EMAIL}?subject=Vantage%20billing`}>
            {SUPPORT_EMAIL}
          </a>
        </div>
      )}
      {model.cancelScheduled && model.view === "subscribed" && model.canManage && (
        <div className="flex flex-col gap-2">
          <div>
            <button
              type="button"
              data-testid="billing-resume"
              className={BTN_SECONDARY}
              disabled={!!billing.busy}
              onClick={async () => setResumeError(await billing.setCancel(false))}
            >
              {billing.busy === "resume" ? "Keeping…" : "Keep my plan"}
            </button>
          </div>
          {resumeError && (
            <p className="m-0 text-red" role="alert">
              {resumeError}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

function Payment({
  model,
  billing,
  details,
}: {
  model: BillingModel
  billing: UseBilling
  details: BillingDetails | null
}) {
  const card = details?.card ?? null
  return (
    <section aria-labelledby="billing-payment" className={SECTION}>
      <h2 id="billing-payment" className={H2}>
        Payment
      </h2>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="m-0" data-testid="billing-card">
            {card ? cardLine(card) : "No card on file."}
          </p>
          {creditLine(details?.creditCents) && (
            <p className="m-0 text-ink-2">
              {creditLine(details?.creditCents)}
            </p>
          )}
          {model.canManage && <p className="m-0 text-ink-2">{CARD_NOTE}</p>}
        </div>
        {model.canManage && (
          <button
            type="button"
            data-testid="billing-update-card"
            // A failed payment makes the card the one thing to fix, so it gets the filled button.
            className={model.owesPayment ? BTN_PRIMARY : BTN_SECONDARY}
            disabled={!!billing.busy}
            onClick={() => void billing.updateCard()}
          >
            {billing.busy === "card" ? "Opening…" : "Update card"}
          </button>
        )}
      </div>
    </section>
  )
}

function Invoices({ details, now }: { details: BillingDetails; now: Date }) {
  return (
    <section aria-labelledby="billing-invoices" className={SECTION}>
      <h2 id="billing-invoices" className={H2}>
        Invoices
      </h2>
      {details.invoices.length === 0 ? (
        <p className="m-0 text-ink-2">No invoices yet.</p>
      ) : (
        <ul className="m-0 list-none p-0" data-testid="billing-invoice-list">
          {details.invoices.map((inv) => {
            const word = invoiceStatusWord(inv.status, inv.amountCents)
            const unpaid = inv.status === "open" || inv.status === "uncollectible"
            return (
              <li key={inv.id} className={cn(ROW, "flex flex-wrap items-center justify-between gap-x-6 gap-y-2")}>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
                  <span className="min-w-36">{formatDay(inv.createdAt, now)}</span>
                  <span className="min-w-20 tabular-nums font-semibold">{formatCents(Math.abs(inv.amountCents))}</span>
                  {unpaid ? <span className="font-semibold text-red">{word}</span> : <Chip variant="neutral">{word}</Chip>}
                </div>
                <div className="flex gap-2">
                  {inv.hostedUrl && (
                    <a className={cn(BTN_TEXT, LINK_FOCUS)} href={inv.hostedUrl} target="_blank" rel="noopener noreferrer">
                      View<span className="sr-only"> invoice from {formatDay(inv.createdAt, now)}</span>
                    </a>
                  )}
                  {inv.pdfUrl && (
                    <a className={cn(BTN_TEXT, LINK_FOCUS)} href={inv.pdfUrl} target="_blank" rel="noopener noreferrer">
                      PDF<span className="sr-only"> of invoice from {formatDay(inv.createdAt, now)}</span>
                    </a>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** "Cancel plan", asked in place. Focus starts on Keep, so a stray Enter never cancels. */
function CancelPlan({ model, billing }: { model: BillingModel; billing: UseBilling }) {
  const [asking, setAsking] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const keepRef = React.useRef<HTMLButtonElement>(null)
  const questionId = React.useId()
  React.useEffect(() => {
    if (asking) keepRef.current?.focus()
  }, [asking])

  if (!asking) {
    return (
      <div>
        <button type="button" data-testid="billing-cancel" className={BTN_TEXT_RED} onClick={() => setAsking(true)}>
          Cancel plan
        </button>
      </div>
    )
  }
  const busy = billing.busy === "cancel"
  return (
    <div
      className="flex flex-col gap-3 border-t border-border pt-4"
      data-testid="billing-cancel-confirm"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) setAsking(false)
      }}
    >
      <p id={questionId} className="m-0 max-w-[62ch]">
        {cancelQuestion(model.currentPeriodEnd, new Date())}
      </p>
      {error && (
        <p className="m-0 text-red" role="alert">
          {error}
        </p>
      )}
      <div role="group" aria-describedby={questionId} className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="billing-cancel-yes"
          className={BTN_DANGER}
          disabled={busy}
          onClick={async () => {
            const e = await billing.setCancel(true)
            if (e) setError(e)
            else setAsking(false)
          }}
        >
          {busy ? "Cancelling…" : "Cancel plan"}
        </button>
        <button ref={keepRef} type="button" className={BTN_SECONDARY} disabled={busy} onClick={() => setAsking(false)}>
          Keep my plan
        </button>
      </div>
    </div>
  )
}

/** The v2 Billing screen: what am I paying, what do I get, how do I change it. */
export default function BillingV2() {
  const billing = useBilling()
  const { status, details } = billing
  const timeZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])

  if (status.phase === "error") {
    return (
      <div data-testid="billing-v2" className="mx-auto flex w-full max-w-[1208px] flex-col items-center gap-4 px-4 py-16 text-center md:px-10">
        <p className="m-0 text-lg">Couldn&apos;t load this.</p>
        <button type="button" onClick={billing.retryStatus} className={BTN_SECONDARY}>
          Try again
        </button>
      </div>
    )
  }
  if (status.phase === "loading") return <BillingSkeleton />

  const now = new Date()
  const stripeDetails = details.phase === "ready" ? details.value : null
  const model = billingModel({
    status: status.value,
    stripe: stripeDetails?.subscription ?? null,
    interval: billing.interval,
    now,
    timeZone,
  })

  return (
    <div data-testid="billing-v2" className={WRAP}>
      <header className="flex flex-col gap-4">
        <h1 className="m-0 text-[28px] leading-9 font-bold sm:text-4xl sm:leading-[44px]">Billing</h1>
        <ScoutLine dot size="summary" data-testid="billing-summary">
          {model.summary}
        </ScoutLine>
        {!model.canManage && model.view !== "managed" && <p className="m-0 text-ink-2">{MANAGED_BY_ADMINS}</p>}
      </header>

      {model.view === "locked" && (
        <div className="rounded-[20px] border border-border-strong p-5 sm:p-6" data-testid="billing-locked">
          <p className="m-0 max-w-[62ch] font-semibold">
            Vantage opens only to this page until a plan is running again. Your people, gifts and notes are all still here.
          </p>
          {model.canManage ? (
            <a href="#billing-plans-section" className={cn(BTN_TEXT, "mt-2 px-0")}>
              See the plans
            </a>
          ) : (
            <p className="m-0 mt-2 text-ink-2">Ask an owner or admin on your team to pick a plan.</p>
          )}
        </div>
      )}

      <YourPlan model={model} billing={billing} />

      {model.shows.plans && <PlanList model={model} billing={billing} />}

      {model.shows.payment &&
        (details.phase === "error" ? (
          <section className={SECTION} aria-labelledby="billing-payment-error">
            <h2 id="billing-payment-error" className={H2}>
              Payment
            </h2>
            <SectionError onRetry={billing.retryDetails} />
          </section>
        ) : (
          <Payment model={model} billing={billing} details={stripeDetails} />
        ))}

      {model.shows.invoices && details.phase === "ready" && (details.value.invoices.length > 0 || model.view === "subscribed") && (
        <Invoices details={details.value} now={now} />
      )}
      {model.shows.invoices && details.phase === "error" && !model.shows.payment && (
        <section className={SECTION} aria-labelledby="billing-invoices-error">
          <h2 id="billing-invoices-error" className={H2}>
            Invoices
          </h2>
          <SectionError onRetry={billing.retryDetails} />
        </section>
      )}

      {model.view === "locked" && <ExportSection userEmail={null} />}

      {model.shows.cancel && <CancelPlan model={model} billing={billing} />}
    </div>
  )
}
