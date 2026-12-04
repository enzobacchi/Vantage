"use client"

import * as React from "react"

import { addAskV2, deleteAskV2, updateAskV2 } from "@/app/actions/major-gifts"
import type { SearchDonorResult } from "@/app/actions/search"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_PRIMARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { useReturnFocus } from "@/components/v2/return-focus"
import { STAGE_LABEL, STAGE_ORDER, stageOf } from "@/lib/major-gifts/asks"
import { MAX_AMOUNT } from "@/lib/major-gifts/rules"
import type { AskRow, AskStage, AskStatus } from "@/lib/major-gifts/types"

/** What the window was opened for. */
export type AskTarget =
  | { mode: "add"; donor: { id: string; name: string } | null }
  | { mode: "edit"; ask: AskRow }

/** What happened, handed back so the screen can toast, reload and offer the record-ask window. */
export type AskDone =
  | { kind: "saved"; donorId: string; donorName: string; id: string; title: string; amount: number; from: AskStatus | null; to: AskStatus }
  | { kind: "deleted" }
  /** The ask was already gone (someone else deleted it). */
  | { kind: "gone" }

interface AskDialogProps {
  target: AskTarget | null
  onOpenChange: (open: boolean) => void
  onDone: (done: AskDone) => void
}

const BTN_DELETE =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none inline-flex h-11 items-center justify-center gap-2 rounded-xl px-2 font-semibold text-red hover:opacity-80"
const BTN_DELETE_CONFIRM =
  "cursor-pointer transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none inline-flex h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-red bg-background px-5 font-semibold text-red hover:bg-surface-2"

const FAILED = "Couldn't save that. Try again."

/** "$25,000", "25000" and "25,000.50" all read; anything else is null. */
export function parseMoney(text: string): number | null {
  const cleaned = text.trim().replace(/^\$/, "").replace(/,/g, "")
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : null
}

export function AskDialog({ target, onOpenChange, onDone }: AskDialogProps) {
  const returnFocus = useReturnFocus()
  // While a save or delete is on its way, Escape and a click outside do nothing: closing then would
  // hide the result, and adding the same ask again in that moment would save it twice.
  const busy = React.useRef(false)
  const editing = target?.mode === "edit"
  return (
    <Dialog open={target !== null} onOpenChange={(open) => (open || !busy.current) && onOpenChange(open)}>
      <DialogContent {...returnFocus} data-testid="mg-ask-dialog" className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">{editing ? "Edit this ask" : "Add an ask"}</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            {editing ? "Changes show on the page as soon as you save." : "An ask you are planning, or one already made."}
          </DialogDescription>
        </DialogHeader>
        {target && (
          <AskForm
            target={target}
            onOpenChange={onOpenChange}
            onDone={onDone}
            onBusy={(value) => {
              busy.current = value
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

type Errors = { person?: string; title?: string; amount?: string; form?: string }

function AskForm({
  target,
  onOpenChange,
  onDone,
  onBusy,
}: {
  target: AskTarget
  onOpenChange: (open: boolean) => void
  onDone: (done: AskDone) => void
  onBusy: (busy: boolean) => void
}) {
  const existing = target.mode === "edit" ? target.ask : null
  const [donor, setDonor] = React.useState<{ id: string; name: string } | null>(
    existing ? { id: existing.donorId, name: existing.donorName } : target.mode === "add" ? target.donor : null
  )
  const searchable = target.mode === "add" && target.donor === null
  const [query, setQuery] = React.useState("")
  const [results, setResults] = React.useState<SearchDonorResult[]>([])
  /** The words the last finished search was for, so "no one" is only said once it is known. */
  const [searched, setSearched] = React.useState("")
  const [title, setTitle] = React.useState(existing?.title ?? "")
  const [amount, setAmount] = React.useState(existing ? String(existing.amount) : "")
  const [stage, setStage] = React.useState<AskStage>(existing ? stageOf(existing.status) : "planning")
  const [expected, setExpected] = React.useState(existing?.expectedDate ?? "")
  const [errors, setErrors] = React.useState<Errors>({})
  const [saving, setSaving] = React.useState(false)
  const [confirmDelete, setConfirmDelete] = React.useState(false)
  const personRef = React.useRef<HTMLInputElement>(null)
  const titleRef = React.useRef<HTMLInputElement>(null)
  const amountRef = React.useRef<HTMLInputElement>(null)
  const errorRef = React.useRef<HTMLParagraphElement>(null)

  // Debounced donor search, the same request the v1 board makes.
  React.useEffect(() => {
    const q = query.trim()
    if (!searchable || donor !== null || q === "") {
      void Promise.resolve().then(() => setResults([]))
      return
    }
    let stale = false
    const timer = setTimeout(() => {
      fetch(`/api/donors/search?q=${encodeURIComponent(q)}`)
        .then((res) => (res.ok ? res.json() : []))
        .then((arr: SearchDonorResult[]) => {
          if (stale) return
          setResults(Array.isArray(arr) ? arr.slice(0, 6) : [])
          setSearched(q)
        })
        .catch(() => {
          if (!stale) setResults([])
        })
    }, 200)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query, searchable, donor])

  function fail(next: Errors) {
    setErrors(next)
    requestAnimationFrame(() => {
      // With a fixed person there is no box to focus; the message is announced as an alert.
      if (next.person && personRef.current) personRef.current.focus()
      else if (next.person) return
      else if (next.title) titleRef.current?.focus()
      else if (next.amount) amountRef.current?.focus()
      else errorRef.current?.focus()
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = title.trim()
    const value = parseMoney(amount)
    const next: Errors = {}
    if (!donor) next.person = "Choose a person."
    if (!trimmed) next.title = "Say what the ask is for."
    if (value === null || value <= 0) next.amount = "Enter an amount more than zero."
    else if (value > MAX_AMOUNT) next.amount = "That amount is too large."
    if (next.person || next.title || next.amount || !donor || value === null) return fail(next)

    setErrors({})
    setSaving(true)
    onBusy(true)
    try {
      const expectedDate = expected === "" ? null : expected
      if (existing) {
        const res = await updateAskV2({ id: existing.id, title: trimmed, amount: value, stage, expectedDate })
        if (res.ok) {
          onDone({ kind: "saved", donorId: res.donorId, donorName: donor.name, id: existing.id, title: trimmed, amount: value, from: res.from, to: res.to })
          onOpenChange(false)
        } else if (res.reason === "not_found") {
          onDone({ kind: "gone" })
          onOpenChange(false)
        } else {
          fail({ form: FAILED })
        }
      } else {
        const res = await addAskV2({ donorId: donor.id, title: trimmed, amount: value, stage, expectedDate })
        if (res.ok) {
          onDone({ kind: "saved", donorId: res.donorId, donorName: donor.name, id: res.id, title: trimmed, amount: value, from: null, to: res.status })
          onOpenChange(false)
        } else if (res.reason === "not_found") {
          // Back to the search when there is one, so another person can be chosen.
          if (searchable) setDonor(null)
          fail({ person: "That person isn't in your list any more." })
        } else {
          fail({ form: FAILED })
        }
      }
    } catch {
      fail({ form: FAILED })
    } finally {
      onBusy(false)
      setSaving(false)
    }
  }

  async function remove() {
    if (!existing) return
    setErrors({})
    setSaving(true)
    onBusy(true)
    try {
      const res = await deleteAskV2({ id: existing.id })
      if (res.ok) {
        onDone({ kind: "deleted" })
        onOpenChange(false)
      } else if (res.reason === "not_found") {
        onDone({ kind: "gone" })
        onOpenChange(false)
      } else {
        setConfirmDelete(false)
        fail({ form: "Couldn't delete that. Try again." })
      }
    } catch {
      setConfirmDelete(false)
      fail({ form: "Couldn't delete that. Try again." })
    } finally {
      onBusy(false)
      setSaving(false)
    }
  }

  const err = (id: string, message: string | undefined) =>
    message ? (
      <p id={id} role="alert" className="m-0 text-base text-red">
        {message}
      </p>
    ) : null

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {errors.form && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {errors.form}
        </p>
      )}

      {searchable && donor === null ? (
        <Field id="mg-ask-person" label="Person">
          <input
            ref={personRef}
            id="mg-ask-person"
            type="text"
            autoComplete="off"
            placeholder="Search by name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-invalid={errors.person ? true : undefined}
            aria-describedby={errors.person ? "mg-ask-person-error" : undefined}
            className={INPUT}
          />
          {err("mg-ask-person-error", errors.person)}
          {results.length === 0 && query.trim() !== "" && searched === query.trim() && (
            <p role="status" className="m-0 text-base text-ink-2">
              No one by that name.
            </p>
          )}
          {results.length > 0 && (
            <ul className="m-0 flex list-none flex-col overflow-hidden rounded-xl border border-border p-0">
              {results.map((r, i) => (
                <li key={r.id} className={i > 0 ? "border-t border-border" : undefined}>
                  <button
                    type="button"
                    onClick={() => {
                      setDonor({ id: r.id, name: r.display_name?.trim() || "Unknown" })
                      setQuery("")
                      setResults([])
                    }}
                    className="flex min-h-11 w-full cursor-pointer items-center px-3 py-2 text-left text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo"
                  >
                    {r.display_name?.trim() || "Unknown"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Field>
      ) : (
        <div className="flex flex-col gap-1">
          <span className="font-semibold text-ink">Person</span>
          <div className="flex items-center justify-between gap-3">
            <span data-testid="mg-ask-person" className="min-w-0 break-words text-ink">
              {donor?.name}
            </span>
            {searchable && (
              <button type="button" onClick={() => setDonor(null)} className={BTN_TEXT}>
                Change
              </button>
            )}
          </div>
          {err("mg-ask-person-error", errors.person)}
        </div>
      )}

      <Field id="mg-ask-title" label="What for">
        <input
          ref={titleRef}
          id="mg-ask-title"
          type="text"
          placeholder="Year-end gift"
          maxLength={200}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={errors.title ? true : undefined}
          aria-describedby={errors.title ? "mg-ask-title-error" : undefined}
          className={INPUT}
        />
        {err("mg-ask-title-error", errors.title)}
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="mg-ask-amount" label="Amount">
          <input
            ref={amountRef}
            id="mg-ask-amount"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder="25,000"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={errors.amount ? true : undefined}
            aria-describedby={errors.amount ? "mg-ask-amount-error" : undefined}
            className={`${INPUT} tabular-nums`}
          />
          {err("mg-ask-amount-error", errors.amount)}
        </Field>
        <Field id="mg-ask-stage" label="Stage">
          <select id="mg-ask-stage" value={stage} onChange={(e) => setStage(e.target.value as AskStage)} className={INPUT}>
            {STAGE_ORDER.map((s) => (
              <option key={s} value={s}>
                {STAGE_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field id="mg-ask-expected" label="Expected (optional)">
        <input
          id="mg-ask-expected"
          type="date"
          value={expected}
          onChange={(e) => setExpected(e.target.value)}
          className={`${INPUT} tabular-nums`}
        />
      </Field>

      {confirmDelete ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border p-3">
          <p className="m-0 font-semibold text-ink">Delete this ask?</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirmDelete(false)} disabled={saving} className={BTN_TEXT}>
              Keep it
            </button>
            <button type="button" data-testid="mg-ask-delete-confirm" onClick={() => void remove()} disabled={saving} className={BTN_DELETE_CONFIRM}>
              {saving ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {existing && (
              <button type="button" data-testid="mg-ask-delete" onClick={() => setConfirmDelete(true)} disabled={saving} className={BTN_DELETE}>
                Delete
              </button>
            )}
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </button>
            <button type="submit" data-testid="mg-ask-save" className={BTN_PRIMARY} disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      )}
    </form>
  )
}
