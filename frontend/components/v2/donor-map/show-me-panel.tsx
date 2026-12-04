"use client"

/**
 * "Show me" on the v2 donor map: a name-or-town box and four filters that narrow which people are on the
 * map, then the people it keeps. The list is the map's text alternative for them: every row is a button
 * that selects the person and brings their pin into view, as the stop list does for a trip. What is shown
 * here, the dots and the legend counts all come from the one `shown` list the page works out
 * (`lib/donor-map/show-me.ts`), so they cannot disagree.
 */

import * as React from "react"
import { ChevronDown, SlidersHorizontal } from "lucide-react"

import { Field, INPUT } from "@/components/v2/donor/edit-donor-dialog"
import { BTN_TEXT, LINK_FOCUS } from "@/components/v2/home/home-utils"
import { BAND_RADIUS, bandLabels, bandOf } from "@/lib/donor-map/bands"
import type { Breaks } from "@/lib/donor-map/bands"
import { townLabel } from "@/lib/donor-map/format"
import {
  BAND_CHOICES,
  EMPTY_SHOW_ME,
  NO_OWNER,
  STAND_CHOICES,
  hasAnything,
  isFull,
  showMeCountLine,
  toggleIn,
  type ShowMeState,
} from "@/lib/donor-map/show-me"
import type { MapPerson, OwnerOption } from "@/lib/donor-map/types"
import { money } from "@/lib/donor-profile/format"
import { meterText } from "@/lib/donors-list/format"
import { STAND_LABEL } from "@/lib/donors-list/stand"
import { cn } from "@/lib/utils"

/** Rows shown at first, and added by each "Show more". */
const PAGE = 50

// The donors list's suggestion pills, at the 44px every control on this page has.
const PILL =
  "relative inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-[1.5px] px-4 text-[15px] font-semibold transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo motion-reduce:transition-none"
const OFF = "border-border-strong bg-background text-ink hover:bg-surface-2"
const ON = "border-indigo bg-indigo-soft text-indigo-text"

export interface ShowMePanelProps {
  state: ShowMeState
  onChange: (next: ShowMeState) => void
  /** The people kept, by name; every placed person when nothing narrows the map. */
  shown: readonly MapPerson[]
  /** Everyone placed on the map. */
  total: number
  narrowed: boolean
  breaks: Breaks
  /** This theme's four dot colours. */
  fills: readonly [string, string, string, string]
  standKnown: boolean
  /** Null when the team could not be read: the filter is hidden. */
  owners: readonly OwnerOption[] | null
  viewerId: string
  meterOn: boolean
  tripOn: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
  onZoomToFit: () => void
}

function Swatch({ fill, radius }: { fill: string; radius: number }) {
  return (
    <span aria-hidden="true" className="flex size-[18px] shrink-0 items-center justify-center">
      <span className="rounded-full" style={{ width: radius * 2, height: radius * 2, backgroundColor: fill }} />
    </span>
  )
}

function ChipGroup({ legend, children }: { legend: string; children: React.ReactNode }) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 font-semibold text-ink">{legend}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  )
}

export function ShowMePanel(props: ShowMePanelProps) {
  const { state, onChange, shown, total, narrowed, breaks, fills, standKnown, owners, viewerId, meterOn } = props
  const { tripOn, selectedId, onSelect, onZoomToFit } = props
  const uid = React.useId()
  const qId = `${uid}-q`
  const ownerId = `${uid}-owner`
  const [limit, setLimit] = React.useState(PAGE)

  // A new set of people starts the list at the top again.
  const shownKey = `${shown.length}:${shown[0]?.id ?? ""}:${shown[shown.length - 1]?.id ?? ""}`
  const [seenKey, setSeenKey] = React.useState(shownKey)
  if (seenKey !== shownKey) {
    setSeenKey(shownKey)
    setLimit(PAGE)
  }

  const labels = bandLabels(breaks)
  const set = (patch: Partial<ShowMeState>) => onChange({ ...state, ...patch })

  // You first, then the team by name, then No one.
  const team = owners
    ? [...owners].sort((a, b) =>
        a.userId === viewerId
          ? -1
          : b.userId === viewerId
            ? 1
            : a.name.localeCompare(b.name, "en", { sensitivity: "base" })
      )
    : null

  const rows = shown.slice(0, limit)
  const more = Math.min(PAGE, shown.length - rows.length)

  // The filters fold away so a name typed shows its answer right under the box; open when any is on.
  const inUse =
    Number(standKnown && state.stands.length > 0) +
    Number(state.bands.length > 0) +
    Number(team !== null && state.owner !== null) +
    Number(meterOn && state.ready)
  const [filtersOpen, setFiltersOpen] = React.useState(inUse > 0)
  const filtersId = `${uid}-filters`

  return (
    <div data-testid="show-me-panel" className="flex min-w-0 flex-col gap-5">
      <Field id={qId} label="Name or town">
        <input
          id={qId}
          type="search"
          data-testid="show-me-q"
          maxLength={100}
          autoComplete="off"
          enterKeyHint="search"
          value={state.q}
          onChange={(e) => set({ q: e.target.value })}
          className={INPUT}
        />
      </Field>

      <div className="-mt-1 flex flex-col gap-5">
        <button
          type="button"
          data-testid="show-me-filters"
          aria-expanded={filtersOpen}
          aria-controls={filtersId}
          onClick={() => setFiltersOpen((o) => !o)}
          className={cn(PILL, "self-start", inUse > 0 ? ON : OFF)}
        >
          <SlidersHorizontal aria-hidden="true" size={18} strokeWidth={1.75} />
          {inUse > 0 ? `Filters · ${inUse}` : "Filters"}
          <ChevronDown
            aria-hidden="true"
            size={18}
            strokeWidth={1.75}
            className={cn("transition-transform motion-reduce:transition-none", filtersOpen && "rotate-180")}
          />
        </button>
        <div id={filtersId} hidden={!filtersOpen} className="flex flex-col gap-5 [&[hidden]]:hidden">
          {standKnown && (
            <ChipGroup legend="Where they stand">
              {STAND_CHOICES.map((s) => {
                const on = state.stands.includes(s)
                return (
                  <button
                    key={s}
                    type="button"
                    data-testid={`show-me-stand-${s}`}
                    aria-pressed={on}
                    onClick={() => set({ stands: toggleIn(state.stands, s, STAND_CHOICES) })}
                    className={cn(PILL, on ? ON : OFF)}
                  >
                    {STAND_LABEL[s]}
                  </button>
                )
              })}
            </ChipGroup>
          )}

          <ChipGroup legend="Lifetime giving">
            {BAND_CHOICES.map((b) => {
              const on = state.bands.includes(b)
              return (
                <button
                  key={b}
                  type="button"
                  data-testid={`show-me-band-${b}`}
                  aria-pressed={on}
                  onClick={() => set({ bands: toggleIn(state.bands, b, BAND_CHOICES) })}
                  className={cn(PILL, "pl-3", on ? ON : OFF)}
                >
                  <Swatch fill={fills[b]} radius={BAND_RADIUS[b]} />
                  {labels[b]}
                </button>
              )
            })}
          </ChipGroup>

          {team !== null && (
            <Field id={ownerId} label="Looks after them">
              <select
                id={ownerId}
                data-testid="show-me-owner"
                value={state.owner ?? ""}
                onChange={(e) => set({ owner: e.target.value === "" ? null : e.target.value })}
                className={INPUT}
              >
                <option value="">Anyone</option>
                {team.map((o) => (
                  <option key={o.userId} value={o.userId}>
                    {o.userId === viewerId ? "You" : o.name}
                  </option>
                ))}
                <option value={NO_OWNER}>No one</option>
              </select>
            </Field>
          )}

          {meterOn && (
            <ChipGroup legend="Meter">
              <button
                type="button"
                data-testid="show-me-ready"
                aria-pressed={state.ready}
                onClick={() => set({ ready: !state.ready })}
                className={cn(PILL, state.ready ? ON : OFF)}
              >
                <span aria-hidden="true" className="size-2 rounded-full bg-marigold" />
                Ready to ask
              </button>
            </ChipGroup>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-1 border-t border-border pt-4">
        <p data-testid="show-me-count" aria-live="polite" className="m-0 font-semibold text-ink tabular-nums">
          {showMeCountLine(shown.length, total, narrowed)}
        </p>
        {(hasAnything(state) || (narrowed && shown.length > 0)) && (
          <div className="-ml-2 flex flex-wrap items-center gap-x-2">
            {narrowed && shown.length > 0 && (
              <button type="button" data-testid="show-me-fit" onClick={onZoomToFit} className={BTN_TEXT}>
                Zoom to fit
              </button>
            )}
            {hasAnything(state) && (
              <button
                type="button"
                data-testid="show-me-clear"
                onClick={() => onChange(EMPTY_SHOW_ME)}
                className={BTN_TEXT}
              >
                Clear
              </button>
            )}
          </div>
        )}
        {tripOn && (
          <p data-testid="show-me-trip-note" className="m-0 text-sm/5 text-ink-2">
            The trip&apos;s numbered stops stay on the map whatever is chosen here.
          </p>
        )}
      </div>

      {shown.length === 0 ? (
        <div data-testid="show-me-none" className="flex flex-col gap-1">
          <p className="m-0 text-ink">No one on the map matches.</p>
          <p className="m-0 text-ink-2">Try fewer filters.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <ul data-testid="show-me-list" aria-label="People on the map" className="m-0 flex list-none flex-col p-0">
            {rows.map((p, index) => {
              const selected = selectedId === p.id
              const town = townLabel(p)
              const stand = p.stand === null ? null : STAND_LABEL[p.stand]
              const full = isFull(p)
              const where = [town, stand].filter((x): x is string => x !== null)
              return (
                <li
                  key={p.id}
                  data-testid={`show-me-row-${p.id}`}
                  data-band={bandOf(p.lifetimeGiving, breaks)}
                  className={cn(
                    "flex min-w-0 flex-col px-2 py-1",
                    index > 0 && "border-t border-border",
                    selected && "bg-indigo-soft"
                  )}
                >
                  <button
                    type="button"
                    data-testid={`show-me-name-${p.id}`}
                    aria-pressed={selected}
                    onClick={() => onSelect(selected ? null : p.id)}
                    className={cn(
                      "min-h-11 border-0 bg-transparent p-0 text-left font-semibold break-words text-ink",
                      LINK_FOCUS
                    )}
                  >
                    {p.name}
                  </button>
                  {where.length > 0 && <span className="text-sm/5 text-ink-2">{where.join(" · ")}</span>}
                  <span className="pb-1 text-sm/5 text-ink-2 tabular-nums">
                    <span className="text-ink">{money(p.lifetimeGiving)} in all</span>
                    {meterOn && p.meter !== null && (
                      <>
                        {" · "}
                        <span className={full ? "font-semibold text-marigold-ink" : undefined}>
                          {meterText(p.meter)}
                        </span>
                      </>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
          {more > 0 && (
            <div className="-ml-2">
              <button
                type="button"
                data-testid="show-me-more"
                onClick={() => setLimit((l) => l + PAGE)}
                className={BTN_TEXT}
              >
                Show {more} more
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
