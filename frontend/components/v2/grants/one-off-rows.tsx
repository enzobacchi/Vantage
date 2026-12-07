"use client"

import * as React from "react"

import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_DANGER, FieldError } from "@/components/v2/grants/shared"
import { BTN_SECONDARY } from "@/components/v2/home/home-utils"
import { MAX_ONE_OFFS } from "@/lib/grants/validate"

export interface OneOffRow {
  /** Only for the screen's list keys. */
  key: string
  /** The saved deadline's id, when changing one that exists. */
  id?: string
  title: string
  dueOn: string
  paymentFollowsAmount: string
}

type RowField = "title" | "dueOn" | "paymentFollowsAmount"

interface OneOffRowsProps {
  rows: OneOffRow[]
  errors: Record<string, string | undefined>
  onChange: (rows: OneOffRow[]) => void
  onAdd: () => void
  disabled: boolean
}

/** The one-off deadlines: a name, a day and, optionally, the payment that follows. */
export function OneOffRows({ rows, errors, onChange, onAdd, disabled }: OneOffRowsProps) {
  const update = (index: number, patch: Partial<OneOffRow>) =>
    onChange(rows.map((r, i) => (i === index ? { ...r, ...patch } : r)))
  const name = (i: number, f: RowField) => `oneOffs.${i}.${f}`

  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
      <legend className="mb-1 p-0 font-semibold text-ink">One-off deadlines</legend>
      {rows.map((row, i) => (
        <div key={row.key} className="flex flex-col gap-3 border-b border-border pb-4" data-testid="one-off-row">
          <Field id={`grant-${name(i, "title")}`} label="Name">
            <input
              id={`grant-${name(i, "title")}`}
              type="text"
              autoComplete="off"
              value={row.title}
              onChange={(e) => update(i, { title: e.target.value })}
              aria-invalid={errors[name(i, "title")] ? true : undefined}
              aria-describedby={errors[name(i, "title")] ? `${name(i, "title")}-error` : undefined}
              className={INPUT}
            />
            <FieldError field={name(i, "title")} message={errors[name(i, "title")]} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id={`grant-${name(i, "dueOn")}`} label="Due on">
              <input
                id={`grant-${name(i, "dueOn")}`}
                type="date"
                value={row.dueOn}
                onChange={(e) => update(i, { dueOn: e.target.value })}
                aria-invalid={errors[name(i, "dueOn")] ? true : undefined}
                aria-describedby={errors[name(i, "dueOn")] ? `${name(i, "dueOn")}-error` : undefined}
                className={`${INPUT} tabular-nums`}
              />
              <FieldError field={name(i, "dueOn")} message={errors[name(i, "dueOn")]} />
            </Field>
            <Field id={`grant-${name(i, "paymentFollowsAmount")}`} label="A payment follows (optional)">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-2"
                >
                  $
                </span>
                <input
                  id={`grant-${name(i, "paymentFollowsAmount")}`}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={row.paymentFollowsAmount}
                  onChange={(e) => update(i, { paymentFollowsAmount: e.target.value })}
                  aria-invalid={errors[name(i, "paymentFollowsAmount")] ? true : undefined}
                  aria-describedby={
                    errors[name(i, "paymentFollowsAmount")] ? `${name(i, "paymentFollowsAmount")}-error` : undefined
                  }
                  className={`${INPUT} pl-7 tabular-nums`}
                />
              </div>
              <FieldError field={name(i, "paymentFollowsAmount")} message={errors[name(i, "paymentFollowsAmount")]} />
            </Field>
          </div>
          <div>
            <button
              type="button"
              className={BTN_DANGER}
              onClick={() => onChange(rows.filter((_, n) => n !== i))}
              disabled={disabled}
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      <FieldError field="oneOffs" message={errors.oneOffs} />
      <div>
        <button type="button" className={BTN_SECONDARY} onClick={onAdd} disabled={disabled || rows.length >= MAX_ONE_OFFS}>
          Add a deadline
        </button>
      </div>
    </fieldset>
  )
}
