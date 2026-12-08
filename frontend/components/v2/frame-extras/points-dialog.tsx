"use client"

import * as React from "react"
import { toast } from "sonner"

import { getTouchpointPointsV2, saveTouchpointPointsV2 } from "@/app/actions/frame-extras"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { BTN_PRIMARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { useReturnFocus } from "@/components/v2/return-focus"
import {
  INVALID_POINTS,
  MEMBER_LINE,
  POINTS_MAX,
  POINTS_MIN,
  SAVED_TOAST,
  parsePoints,
  type PointsRow,
} from "@/lib/frame-extras/points"

interface PointsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

const INPUT =
  "h-11 w-[88px] rounded-xl border-[1.5px] border-border-strong bg-background px-3 text-right text-base text-ink tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo disabled:opacity-60 aria-[invalid=true]:border-red"

export function PointsDialog({ open, onOpenChange }: PointsDialogProps) {
  const returnFocus = useReturnFocus()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent {...returnFocus} data-testid="points-dialog" className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-xl leading-7 font-bold">Points per touchpoint</DialogTitle>
          <DialogDescription className="text-base text-ink-2">
            How much each kind of touchpoint fills a meter. Changes count from now on; touchpoints already logged keep
            their points.
          </DialogDescription>
        </DialogHeader>
        {open && <PointsBody onOpenChange={onOpenChange} />}
      </DialogContent>
    </Dialog>
  )
}

type Loaded = { rows: PointsRow[]; canEdit: boolean }
type LoadState = { status: "loading" } | { status: "failed"; message: string } | ({ status: "ready" } & Loaded)

function PointsBody({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const [state, setState] = React.useState<LoadState>({ status: "loading" })
  const [attempt, setAttempt] = React.useState(0)

  React.useEffect(() => {
    let stale = false
    getTouchpointPointsV2()
      .then((res) => {
        if (stale) return
        if (res.ok) setState({ status: "ready", rows: res.rows, canEdit: res.canEdit })
        else
          setState({
            status: "failed",
            message: res.reason === "disabled" || res.reason === "unauthorized" ? res.error : "Couldn't load this.",
          })
      })
      .catch(() => {
        if (!stale) setState({ status: "failed", message: "Couldn't load this." })
      })
    return () => {
      stale = true
    }
  }, [attempt])

  if (state.status === "loading") {
    return (
      <ul aria-busy="true" aria-label="Loading" className="m-0 list-none divide-y divide-border p-0">
        {Array.from({ length: 9 }, (_, i) => (
          <li key={i} className="flex min-h-14 items-center justify-between gap-4">
            <div className="h-5 w-32 animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
            <div className="h-11 w-[88px] animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />
          </li>
        ))}
      </ul>
    )
  }

  if (state.status === "failed") {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="m-0 text-base text-ink">
          {state.message}
        </p>
        <button
          type="button"
          className={BTN_TEXT}
          onClick={() => {
            setState({ status: "loading" })
            setAttempt((n) => n + 1)
          }}
        >
          Try again
        </button>
      </div>
    )
  }

  if (!state.canEdit) {
    return (
      <div className="flex flex-col gap-4">
        <ul className="m-0 list-none divide-y divide-border p-0">
          {state.rows.map((row) => (
            <li key={row.key} className="flex min-h-14 items-center justify-between gap-4">
              <span className="text-base text-ink">{row.label}</span>
              <span className="text-base font-semibold text-ink tabular-nums">{row.points}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 text-base text-ink-2">{MEMBER_LINE}</p>
        <div className="flex justify-end">
          <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)}>
            Close
          </button>
        </div>
      </div>
    )
  }

  return <EditForm rows={state.rows} onOpenChange={onOpenChange} />
}

function EditForm({ rows, onOpenChange }: { rows: PointsRow[]; onOpenChange: (open: boolean) => void }) {
  const [typed, setTyped] = React.useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.key, String(r.points)]))
  )
  const [invalid, setInvalid] = React.useState<Record<string, boolean>>({})
  const [saving, setSaving] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const errorRef = React.useRef<HTMLParagraphElement>(null)
  const inputs = React.useRef<Record<string, HTMLInputElement | null>>({})

  React.useEffect(() => {
    if (error) errorRef.current?.focus()
  }, [error])

  const dirty = rows.some((r) => {
    const parsed = parsePoints(typed[r.key])
    return parsed === null || parsed !== r.points
  })

  function setValue(key: string, value: string) {
    setTyped((t) => ({ ...t, [key]: value }))
    setInvalid((i) => (i[key] && parsePoints(value) !== null ? { ...i, [key]: false } : i))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (saving) return
    const bad = rows.filter((r) => parsePoints(typed[r.key]) === null)
    if (bad.length > 0) {
      setInvalid(Object.fromEntries(bad.map((r) => [r.key, true])))
      inputs.current[bad[0].key]?.focus()
      return
    }
    const points: Record<string, number> = {}
    for (const r of rows) {
      const parsed = parsePoints(typed[r.key])
      if (parsed !== null && parsed !== r.points) points[r.key] = parsed
    }
    if (Object.keys(points).length === 0) return
    setError(null)
    setSaving(true)
    try {
      const res = await saveTouchpointPointsV2({ points })
      if (res.ok) {
        toast.success(SAVED_TOAST)
        onOpenChange(false)
      } else {
        setError(res.error)
      }
    } catch {
      setError("That didn't save. Try again.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <fieldset disabled={saving} className="m-0 min-w-0 border-0 p-0">
        <ul className="m-0 list-none divide-y divide-border p-0">
          {rows.map((row) => {
            const id = `points-input-${row.key}`
            const errId = `${id}-error`
            const parsed = parsePoints(typed[row.key])
            const changedFromDefault = row.defaultPoints !== null && parsed !== row.defaultPoints
            const showError = invalid[row.key] === true
            return (
              <li key={row.key} className="flex min-h-14 flex-col justify-center py-1">
                <div className="flex items-center justify-between gap-4">
                  <label htmlFor={id} className="text-base text-ink">
                    {row.label}
                  </label>
                  <input
                    ref={(el) => {
                      inputs.current[row.key] = el
                    }}
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min={POINTS_MIN}
                    max={POINTS_MAX}
                    step={1}
                    data-testid={id}
                    value={typed[row.key]}
                    onChange={(e) => setValue(row.key, e.target.value)}
                    onBlur={() => {
                      if (parsePoints(typed[row.key]) === null) setInvalid((i) => ({ ...i, [row.key]: true }))
                    }}
                    aria-invalid={showError ? true : undefined}
                    aria-describedby={showError ? errId : undefined}
                    className={INPUT}
                  />
                </div>
                {changedFromDefault && (
                  <div className="flex items-center gap-2 text-sm text-ink-2">
                    <span>Default {row.defaultPoints}</span>
                    <button
                      type="button"
                      data-testid={`points-default-${row.key}`}
                      className={`${BTN_TEXT} text-sm`}
                      onClick={() => setValue(row.key, String(row.defaultPoints))}
                    >
                      Use default
                    </button>
                  </div>
                )}
                {showError && (
                  <p id={errId} className="m-0 text-sm text-red">
                    {INVALID_POINTS}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      </fieldset>
      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="m-0 text-base text-red outline-none">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={BTN_TEXT} onClick={() => onOpenChange(false)} disabled={saving}>
          Cancel
        </button>
        <button type="submit" data-testid="points-save" className={BTN_PRIMARY} disabled={saving || !dirty}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  )
}
