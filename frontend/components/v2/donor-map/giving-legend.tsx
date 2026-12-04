"use client"

/**
 * The legend over the v2 map's top-left corner: what the dots' colour and size mean (lifetime giving, in four
 * bands), how many of the people on the map are in each, and "Change bands" to set where the bands start.
 * Folded to its title row (with the four swatches) at every width until pressed. Changes apply as they are
 * typed, once all three amounts are valid.
 */

import * as React from "react"
import { ChevronDown } from "lucide-react"

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { BTN_SECONDARY, BTN_TEXT } from "@/components/v2/home/home-utils"
import { INPUT } from "@/components/v2/donor/edit-donor-dialog"
import {
  BAND_RADIUS,
  DEFAULT_BREAKS,
  MAX_BREAK,
  bandLabels,
  bandSummary,
  sameBreaks,
  validBreaks,
} from "@/lib/donor-map/bands"
import type { Breaks } from "@/lib/donor-map/bands"

export interface GivingLegendProps {
  breaks: Breaks
  counts: readonly [number, number, number, number]
  /** This theme's four dot colours. */
  fills: readonly [string, string, string, string]
  onChange: (next: Breaks) => void
}

const FIELD_LABELS = ["Second band starts at", "Third band starts at", "Top band starts at"] as const
const dollars = (n: number): string => `$${n.toLocaleString("en-US")}`

/** "$1,500" or "1500" → 1500; anything that is not a whole amount → NaN. */
function amountOf(text: string): number {
  const bare = text.replace(/[$,\s]/g, "")
  return /^\d+$/.test(bare) ? Number(bare) : Number.NaN
}

/**
 * One message per field, or null when the field is fine. Two amounts out of order are reported on the one
 * being typed in (`edited`), so the message is where the person is looking.
 */
function fieldErrors(drafts: readonly string[], edited: number | null): Array<string | null> {
  const values = drafts.map(amountOf)
  const ok = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_BREAK
  const errors: Array<string | null> = values.map((n) =>
    ok(n) ? null : `Enter a whole amount from $1 to ${dollars(MAX_BREAK)}.`
  )
  for (let i = 1; i < values.length; i++) {
    const [lo, hi] = [values[i - 1], values[i]]
    if (!ok(lo) || !ok(hi) || lo < hi) continue
    if (edited === i - 1) errors[i - 1] ??= `Must be less than ${dollars(hi)}.`
    else errors[i] ??= `Must be more than ${dollars(lo)}.`
  }
  return errors
}

function Swatch({ fill, radius }: { fill: string; radius: number }) {
  const size = radius * 2
  return (
    <span aria-hidden="true" className="flex size-[18px] shrink-0 items-center justify-center">
      <span className="rounded-full" style={{ width: size, height: size, backgroundColor: fill }} />
    </span>
  )
}

export function GivingLegend({ breaks, counts, fills, onChange }: GivingLegendProps) {
  // Folded at every width until pressed (owner's feedback, 2026-12-04: open, it crowds the map).
  const [open, setOpen] = React.useState(false)
  const [editing, setEditing] = React.useState(false)
  const [drafts, setDrafts] = React.useState<string[]>(() => breaks.map(String))
  const [edited, setEdited] = React.useState<number | null>(null)
  const rowsId = React.useId()
  const labels = bandLabels(breaks)
  const errors = fieldErrors(drafts, edited)

  function openEditor(next: boolean) {
    if (next) {
      setDrafts(breaks.map(String))
      setEdited(null)
    }
    setEditing(next)
  }

  function edit(i: number, text: string) {
    const next = drafts.map((d, j) => (j === i ? text : d))
    setDrafts(next)
    setEdited(i)
    const values = next.map(amountOf)
    if (validBreaks(values) && !sameBreaks(values, breaks)) onChange([values[0], values[1], values[2]])
  }

  function reset() {
    setDrafts(DEFAULT_BREAKS.map(String))
    setEdited(null)
    if (!sameBreaks(breaks, DEFAULT_BREAKS)) onChange(DEFAULT_BREAKS)
  }

  return (
    <section
      data-testid="map-legend"
      aria-label="Legend"
      className="w-[244px] max-w-full rounded-2xl border border-border bg-background text-sm text-ink"
    >
      <button
        type="button"
        data-testid="map-legend-toggle"
        aria-expanded={open}
        aria-controls={rowsId}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border-0 bg-transparent px-3 font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
      >
        <span className="flex items-center gap-2">
          {open ? null : (
            <span aria-hidden="true" className="flex items-center gap-0.5">
              {fills.map((f, i) => (
                <Swatch key={i} fill={f} radius={BAND_RADIUS[i]} />
              ))}
            </span>
          )}
          Lifetime giving
        </span>
        <ChevronDown
          aria-hidden="true"
          size={18}
          strokeWidth={1.5}
          className={`text-ink-3 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div id={rowsId} hidden={!open} className="px-3 pb-1">
        <p data-testid="map-legend-summary" className="sr-only">
          {bandSummary(breaks, counts)}
        </p>
        <ul aria-hidden="true" className="m-0 flex list-none flex-col gap-1 p-0">
          {labels.map((label, i) => (
            <li
              key={i}
              data-testid={`map-legend-band-${i}`}
              data-count={counts[i]}
              className="flex min-h-7 items-center gap-2"
            >
              <Swatch fill={fills[i]} radius={BAND_RADIUS[i]} />
              <span className="min-w-0 flex-1">{label}</span>
              <span className="text-ink-2 tabular-nums">{counts[i].toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
        <Popover open={editing} onOpenChange={openEditor}>
          <PopoverTrigger asChild>
            <button type="button" data-testid="map-legend-edit" className={`${BTN_TEXT} -ml-2`}>
              Change bands
            </button>
          </PopoverTrigger>
          <PopoverContent
            data-testid="map-bands"
            align="start"
            side="right"
            collisionPadding={12}
            className="flex w-[296px] flex-col gap-4 rounded-2xl border border-border bg-background p-5 text-ink"
          >
            <div className="flex flex-col gap-1">
              <h2 className="m-0 text-base font-semibold">Giving bands</h2>
              <p className="m-0 text-sm text-ink-2">
                Dots are coloured by lifetime giving. Each band starts at the amount you enter.
              </p>
            </div>
            {FIELD_LABELS.map((label, i) => {
              const id = `${rowsId}-band-${i}`
              const error = errors[i]
              return (
                <div key={i} className="flex flex-col gap-2">
                  <label htmlFor={id} className="font-semibold text-ink">
                    {label}
                  </label>
                  <div className="relative">
                    <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-2">
                      $
                    </span>
                    <input
                      id={id}
                      data-testid={`map-bands-field-${i}`}
                      inputMode="numeric"
                      autoComplete="off"
                      value={drafts[i]}
                      onChange={(e) => edit(i, e.target.value)}
                      aria-invalid={error !== null}
                      aria-describedby={error !== null ? `${id}-error` : undefined}
                      className={`${INPUT} pl-7 tabular-nums`}
                    />
                  </div>
                  {error !== null ? (
                    <p id={`${id}-error`} role="alert" className="m-0 text-sm text-red">
                      {error}
                    </p>
                  ) : null}
                </div>
              )
            })}
            <div className="flex items-center justify-between gap-2">
              <button type="button" data-testid="map-bands-reset" onClick={reset} className={`${BTN_TEXT} -ml-2`}>
                Reset
              </button>
              <button type="button" data-testid="map-bands-done" onClick={() => setEditing(false)} className={BTN_SECONDARY}>
                Done
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </section>
  )
}
