"use client"

import * as React from "react"

import { BulkDialog } from "@/components/v2/donors/bulk-dialogs"
import { methodLabel } from "@/lib/giving/methods"
import { quickBooksWords } from "@/lib/giving/quickbooks-state"
import {
  PAYMENT_METHODS,
  type DatesFilter,
  type GiftsQuery,
  type GivingOption,
  type GivingShell,
  type OptionChoice,
  type PaymentMethod,
  type QuickBooksFilter,
  type ThankedFilter,
} from "@/lib/giving/types"

const SELECT =
  "h-11 w-full rounded-xl border-[1.5px] border-border-strong bg-background px-3 text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
const LABEL = "font-semibold text-ink"

type DatesKind = DatesFilter["kind"]

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={LABEL}>
        {label}
      </label>
      {children}
    </div>
  )
}

function OptionSelect({
  id,
  label,
  noneLabel,
  options,
  value,
  onChange,
}: {
  id: string
  label: string
  noneLabel: string
  options: GivingOption[]
  value: OptionChoice
  onChange: (value: OptionChoice) => void
}) {
  const known = value === "any" || value === "none" || options.some((o) => o.id.toLowerCase() === value.toLowerCase())
  return (
    <Field id={id} label={label}>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={SELECT}>
        <option value="any">Any</option>
        <option value="none">{noneLabel}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
        {!known && <option value={value}>No longer exists</option>}
      </select>
    </Field>
  )
}

function FilterBody({
  query,
  shell,
  onApply,
  onClose,
}: {
  query: GiftsQuery
  shell: GivingShell
  onApply: (query: GiftsQuery) => void
  onClose: () => void
}) {
  const [draft, setDraft] = React.useState<GiftsQuery>(query)
  const fiscal = shell.fiscalYearStartMonth !== 1
  const set = (patch: Partial<GiftsQuery>) => setDraft((d) => ({ ...d, ...patch }))

  function setDatesKind(kind: DatesKind) {
    if (kind === "between") {
      const prev = draft.dates
      set({ dates: { kind: "between", from: prev.kind === "between" ? prev.from : "", to: prev.kind === "between" ? prev.to : "" } })
    } else {
      set({ dates: { kind } })
    }
  }

  const dates = draft.dates
  const incomplete = dates.kind === "between" && (dates.from === "" || dates.to === "")

  async function confirm() {
    if (incomplete) throw new Error("Choose both dates")
    const d = draft.dates
    // Two dates given the wrong way round are put right, so the chip reads as the list was filtered.
    onApply(d.kind === "between" && d.from > d.to ? { ...draft, dates: { kind: "between", from: d.to, to: d.from } } : draft)
  }

  return (
    <BulkDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Filter"
      description="Narrow the list of gifts."
      confirmLabel="Show gifts"
      confirmDisabled={incomplete}
      onConfirm={confirm}
    >
      <Field id="gifts-filter-dates" label="Dates">
        <select
          id="gifts-filter-dates"
          value={dates.kind}
          onChange={(e) => setDatesKind(e.target.value as DatesKind)}
          className={SELECT}
        >
          <option value="any">Any time</option>
          <option value="this_year">{fiscal ? "This fiscal year" : "This year"}</option>
          <option value="last_year">{fiscal ? "Last fiscal year" : "Last year"}</option>
          <option value="between">Between two dates</option>
        </select>
      </Field>
      {dates.kind === "between" && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field id="gifts-filter-from" label="From">
            <input
              id="gifts-filter-from"
              type="date"
              value={dates.from}
              onChange={(e) => set({ dates: { kind: "between", from: e.target.value, to: dates.to } })}
              className={SELECT}
            />
          </Field>
          <Field id="gifts-filter-to" label="To">
            <input
              id="gifts-filter-to"
              type="date"
              value={dates.to}
              onChange={(e) => set({ dates: { kind: "between", from: dates.from, to: e.target.value } })}
              className={SELECT}
            />
          </Field>
          {incomplete && <p className="m-0 text-sm text-ink-2 sm:col-span-2">Choose both dates.</p>}
        </div>
      )}
      <OptionSelect id="gifts-filter-fund" label="Fund" noneLabel="No fund yet" options={shell.funds} value={draft.fund} onChange={(fund) => set({ fund })} />
      <OptionSelect
        id="gifts-filter-campaign"
        label="Campaign"
        noneLabel="No campaign"
        options={shell.campaigns}
        value={draft.campaign}
        onChange={(campaign) => set({ campaign })}
      />
      <OptionSelect
        id="gifts-filter-category"
        label="Category"
        noneLabel="No category"
        options={shell.categories}
        value={draft.category}
        onChange={(category) => set({ category })}
      />
      <Field id="gifts-filter-method" label="How it was given">
        <select
          id="gifts-filter-method"
          value={draft.method}
          onChange={(e) => set({ method: e.target.value as PaymentMethod | "any" })}
          className={SELECT}
        >
          <option value="any">Any</option>
          {PAYMENT_METHODS.map((m) => (
            <option key={m} value={m}>
              {methodLabel(m)}
            </option>
          ))}
        </select>
      </Field>
      <Field id="gifts-filter-thanked" label="Thanked">
        <select
          id="gifts-filter-thanked"
          value={draft.thanked}
          onChange={(e) => set({ thanked: e.target.value as ThankedFilter })}
          className={SELECT}
        >
          <option value="any">Any</option>
          <option value="yes">Thanked</option>
          <option value="no">Not yet</option>
        </select>
      </Field>
      {shell.showQuickBooks && (
        <Field id="gifts-filter-quickbooks" label="QuickBooks">
          <select
            id="gifts-filter-quickbooks"
            value={draft.quickbooks}
            onChange={(e) => set({ quickbooks: e.target.value as QuickBooksFilter })}
            className={SELECT}
          >
            <option value="any">Any</option>
            <option value="synced">{quickBooksWords("synced")}</option>
            <option value="pending">{quickBooksWords("pending")}</option>
            <option value="failed">{quickBooksWords("failed")}</option>
          </select>
        </Field>
      )}
    </BulkDialog>
  )
}

/** The Filter window: one control per line, each with a visible label. */
export function GiftsFilter({
  open,
  onOpenChange,
  query,
  shell,
  onApply,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  query: GiftsQuery
  shell: GivingShell
  onApply: (query: GiftsQuery) => void
}) {
  if (!open) return null
  return <FilterBody query={query} shell={shell} onApply={onApply} onClose={() => onOpenChange(false)} />
}
