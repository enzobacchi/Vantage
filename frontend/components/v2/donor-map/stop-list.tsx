"use client"

/** The trip's stops as an ordered list. It is the map's text alternative: everything a numbered pin says is here. */

import { LINK_FOCUS } from "@/components/v2/home/home-utils"
import { legLine, placeShortName, townLabel } from "@/lib/donor-map/format"
import type { MapPerson, TripPlan } from "@/lib/donor-map/types"
import { lastGiftCell, meterText } from "@/lib/donors-list/format"
import { cn } from "@/lib/utils"

interface StopListProps {
  trip: TripPlan
  people: ReadonlyMap<string, MapPerson>
  today: string
  meterOn: boolean
  selectedId: string | null
  onSelect: (id: string | null) => void
}

export function StopList({ trip, people, today, meterOn, selectedId, onSelect }: StopListProps) {
  const place = placeShortName(trip.place.label)
  return (
    <ol data-testid="trip-stops" className="m-0 flex list-none flex-col p-0">
      {trip.stops.map((stop, index) => {
        const person = people.get(stop.id)
        if (!person) return null
        const selected = selectedId === stop.id
        const town = townLabel(person)
        const full = person.meter !== null && person.meter.fill >= person.meter.capacity
        return (
          <li
            key={stop.id}
            data-testid={`trip-stop-${stop.id}`}
            data-order={stop.order}
            className={cn(
              "flex min-h-16 items-start gap-3 rounded-xl px-2 py-2",
              index > 0 && "border-t border-border",
              selected && "bg-indigo-soft"
            )}
          >
            <span
              aria-hidden="true"
              className="mt-2 flex size-7 shrink-0 items-center justify-center rounded-full bg-indigo text-sm font-bold text-on-indigo tabular-nums"
            >
              {stop.order}
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <button
                type="button"
                data-testid={`trip-stop-name-${stop.id}`}
                aria-pressed={selected}
                onClick={() => onSelect(selected ? null : stop.id)}
                className={cn("min-h-11 border-0 bg-transparent p-0 text-left font-semibold break-words text-ink", LINK_FOCUS)}
              >
                {person.name}
              </button>
              <span className="text-sm/5 text-ink-2">
                {town !== null && <>{town} · </>}
                {legLine({
                  order: stop.order,
                  minutes: stop.minutesFromPrevious,
                  miles: stop.milesFromPrevious,
                  place,
                })}
              </span>
              <span className="text-sm/5 text-ink-2 tabular-nums">
                <span className="text-ink">{lastGiftCell(person.lastGiftAmount, person.lastGiftDate, today)}</span>
                {meterOn &&
                  (person.meter !== null ? (
                    <>
                      {" · "}
                      <span className={full ? "font-semibold text-marigold-ink" : undefined}>{meterText(person.meter)}</span>
                    </>
                  ) : (
                    <> · Nothing logged yet</>
                  ))}
              </span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
