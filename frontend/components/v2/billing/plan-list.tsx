"use client"

import * as React from "react"

import type { UseBilling } from "@/components/billing/use-billing"
import { Chip } from "@/components/v2/chip"
import { BTN_PRIMARY, BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { H2, ROW, SECTION } from "@/components/v2/billing/shared"
import type { BillingModel, PlanRow } from "@/lib/billing/model"
import type { ChangePreview } from "@/lib/billing/service"
import { PLANS, type BillingInterval } from "@/lib/subscription"
import { changeButtonLabel, overLimitWarning, perInterval, previewSentence } from "@/lib/billing/words"
import { cn } from "@/lib/utils"

const INTERVALS: { id: BillingInterval; label: string }[] = [
  { id: "monthly", label: "Monthly" },
  { id: "annual", label: "Yearly" },
]

/** Monthly / Yearly, as two radio buttons in the v2 segmented style. */
function IntervalToggle({ value, onChange }: { value: BillingInterval; onChange: (v: BillingInterval) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div
        role="radiogroup"
        aria-label="Billing period"
        data-testid="billing-interval"
        className="inline-flex h-11 items-center rounded-xl bg-surface-2 p-[3px]"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault()
            onChange(value === "monthly" ? "annual" : "monthly")
          }
        }}
      >
        {INTERVALS.map(({ id, label }) => {
          const on = value === id
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              data-testid={`billing-interval-${id}`}
              onClick={() => onChange(id)}
              className={cn(
                "inline-flex h-[38px] cursor-pointer items-center rounded-[10px] px-4 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none",
                on ? "bg-background text-ink" : "text-ink-2 hover:text-ink"
              )}
            >
              {label}
            </button>
          )
        })}
      </div>
      <span className="text-ink-2">Yearly is two months free.</span>
    </div>
  )
}

type Panel =
  | { phase: "loading" }
  | { phase: "ready"; preview: ChangePreview }
  | { phase: "error"; message: string }

/** The confirm step under a row: what the switch costs, then Switch or Cancel. */
function ChangePanel({
  row,
  billing,
  people,
  onClose,
}: {
  row: PlanRow
  billing: UseBilling
  people: number
  onClose: () => void
}) {
  const [panel, setPanel] = React.useState<Panel>({ phase: "loading" })
  const [applyError, setApplyError] = React.useState<string | null>(null)
  const choice = React.useMemo(() => ({ plan: row.plan, interval: row.interval }), [row.plan, row.interval])
  const { preview } = billing
  const cancelRef = React.useRef<HTMLButtonElement>(null)

  const load = React.useCallback(async () => {
    setPanel({ phase: "loading" })
    setApplyError(null)
    const result = await preview(choice)
    setPanel(result.ok ? { phase: "ready", preview: result.value } : { phase: "error", message: result.error })
  }, [preview, choice])

  React.useEffect(() => {
    void Promise.resolve().then(load)
  }, [load])

  React.useEffect(() => {
    if (panel.phase === "ready") cancelRef.current?.focus()
  }, [panel.phase])

  const label = changeButtonLabel(row.kind ?? "upgrade", row.name)
  const busy = billing.busy === row.plan
  const warning = row.kind === "downgrade" ? overLimitWarning(people, PLANS[row.plan].maxDonors, row.name) : null

  async function confirm() {
    if (panel.phase !== "ready") return
    const error = await billing.confirmChange(
      choice,
      panel.preview.prorationDate,
      `You're on ${row.name}, billed ${row.interval === "annual" ? "yearly" : "monthly"}.`
    )
    if (!error) return onClose()
    // An old price is worked out again, then the reason is shown under the new one.
    if (error.expired) await load()
    setApplyError(error.message)
  }

  return (
    <div
      data-testid={`billing-change-${row.plan}`}
      className="mt-4 flex flex-col gap-3 rounded-xl bg-surface-2 p-4 sm:p-5"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !busy) {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      {panel.phase === "loading" && (
        <div className="h-6 w-full max-w-[480px] animate-pulse rounded-lg bg-border motion-reduce:animate-none" aria-label="Working out the price" />
      )}
      {panel.phase === "error" && (
        <div className="flex flex-wrap items-center gap-x-2">
          <p className="m-0 text-ink" role="alert">{panel.message}</p>
          <button type="button" className={BTN_TEXT} onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}
      {panel.phase === "ready" && (
        <>
          <p className="m-0 max-w-[62ch]" data-testid="billing-change-sentence">
            {previewSentence({
              amountDueCents: panel.preview.amountDueCents,
              creditCents: panel.preview.creditCents,
              creditUsedCents: panel.preview.creditUsedCents,
              renewalCents: panel.preview.renewalCents,
              interval: row.interval,
              renewsOn: panel.preview.renewsOn ? new Date(panel.preview.renewsOn) : null,
              now: new Date(),
            })}
          </p>
          {warning && <p className="m-0 max-w-[62ch] text-ink-2">{warning}</p>}
          {applyError && (
            <p className="m-0 max-w-[62ch] text-red" role="alert">
              {applyError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={() => void confirm()}>
              {busy ? "Switching…" : label}
            </button>
            <button ref={cancelRef} type="button" className={BTN_SECONDARY} disabled={busy} onClick={onClose}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function RowButton({
  row,
  billing,
  open,
  onOpen,
}: {
  row: PlanRow
  billing: UseBilling
  open: boolean
  onOpen: () => void
}) {
  if (row.action === "current") return <Chip variant="neutral">Current plan</Chip>
  if (row.action === "checkout") {
    const busy = billing.busy === row.plan
    return (
      <button
        type="button"
        data-testid={`billing-choose-${row.plan}`}
        className={row.suggested ? BTN_PRIMARY : BTN_SECONDARY}
        disabled={!!billing.busy}
        onClick={() => void billing.checkout({ plan: row.plan, interval: row.interval })}
      >
        {busy ? "Opening…" : `Choose ${row.name}`}
      </button>
    )
  }
  if (row.action === "change" && row.kind) {
    return (
      <button
        type="button"
        data-testid={`billing-switch-${row.plan}`}
        className={BTN_SECONDARY}
        aria-expanded={open}
        disabled={!!billing.busy}
        onClick={onOpen}
      >
        {changeButtonLabel(row.kind, row.name)}
      </button>
    )
  }
  return null
}

/** "Change plan" / "Choose a plan": the interval switch and one ruled row per plan. */
export function PlanList({ model, billing }: { model: BillingModel; billing: UseBilling }) {
  // Keyed by plan and period, so switching Monthly / Yearly closes any open price.
  const [open, setOpen] = React.useState<string | null>(null)
  const choosing = model.view === "trial" || model.view === "locked"
  const keyOf = (row: PlanRow) => `${row.plan}-${row.interval}`

  return (
    <section aria-labelledby="billing-plans" className={SECTION} id="billing-plans-section">
      <h2 id="billing-plans" className={H2}>
        {choosing ? "Choose a plan" : "Change plan"}
      </h2>
      <IntervalToggle value={billing.interval} onChange={billing.setInterval} />
      <ul className="m-0 list-none p-0" data-testid="billing-plan-list">
        {model.rows.map((row) => (
          <li key={row.plan} className={ROW} data-testid={`billing-plan-${row.plan}`}>
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
              <div className="flex min-w-0 max-w-[62ch] flex-1 basis-64 flex-col gap-1">
                <h3 className="m-0 text-lg leading-7 font-bold">{row.name}</h3>
                <p className="m-0">{row.description}</p>
                <p className="m-0 text-ink-2">{row.limits}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3">
                <p className="m-0 tabular-nums">
                  <span className="text-2xl leading-8 font-bold">${row.price.toLocaleString("en-US")}</span>{" "}
                  <span className="text-ink-2">{perInterval(row.interval)}</span>
                </p>
                <RowButton row={row} billing={billing} open={open === keyOf(row)} onOpen={() => setOpen(keyOf(row))} />
              </div>
            </div>
            {open === keyOf(row) && row.action === "change" && (
              <ChangePanel row={row} billing={billing} people={model.people.used} onClose={() => setOpen(null)} />
            )}
          </li>
        ))}
      </ul>
      <p className="m-0 max-w-[62ch] text-ink-2">
        Every plan has every feature. Plans differ only in how many people and Scout messages they hold.
      </p>
    </section>
  )
}
