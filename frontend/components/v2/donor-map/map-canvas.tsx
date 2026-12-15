"use client"

/**
 * The Mapbox map of the v2 donor map: pins that are real buttons (trip stops, ready people, the selected
 * person), everyone else as one dot each on a canvas layer (never grouped: coloured and sized by lifetime
 * giving, see `lib/donor-map/bands.ts`), the trip's dashed ring, the legend's corner, and the camera.
 *
 * Three things a later reader must not undo:
 * 1. Colours are re-read whenever `class` or `data-ui` changes on <html> and on the map's `style.load`, never
 *    in an effect keyed on the theme (it can run before the class changes, and Mapbox paint cannot take var()).
 * 2. No `reuseMaps`: a reused map keeps the old style's layers and the colours go stale.
 * 3. The view stays mounted with display:none, so its box has no size: camera moves wait in a ref, and when the
 *    view is shown again (and after load) the map is resized in an animation frame before the move runs.
 */

import * as React from "react"
import { useTheme } from "next-themes"
import Map, { Layer, Marker, NavigationControl, Source } from "react-map-gl/mapbox"
import type { ExpressionSpecification } from "mapbox-gl"
import type { ErrorEvent, LayerProps, MapMouseEvent, MapRef } from "react-map-gl/mapbox"

import { MapUnavailable } from "@/components/v2/donor-map/map-unavailable"
import { BAND_COLOURS, BAND_RADIUS, bandOf } from "@/lib/donor-map/bands"
import type { BandColours, Breaks } from "@/lib/donor-map/bands"
import { boundsOf, circleBounds, circleRing } from "@/lib/donor-map/geo"
import type { Bounds } from "@/lib/donor-map/geo"
import { mapLabel, pinLabel, placeShortName, townLabel, withinLabel } from "@/lib/donor-map/format"
import type { MapPerson, TripPlan } from "@/lib/donor-map/types"
import { cssColor } from "@/lib/theme/colors"

export interface MapCanvasProps {
  /** Everyone placed. */
  people: readonly MapPerson[]
  trip: TripPlan | null
  selectedId: string | null
  meterOn: boolean
  /** True while the dashboard shows this view. Hidden views stay mounted with display:none. */
  active: boolean
  /** Where the giving bands start; the dots follow them. */
  breaks: Breaks
  /**
   * The people Show me keeps (null: everyone). Only they get a dot or a Ready pin; trip stops and the selected
   * person are always drawn (owner's decision, 2026-12-04: the filters and a trip are separate).
   */
  shown: ReadonlySet<string> | null
  /** Each new `id` fits the map to these people ("Zoom to fit" in Show me). */
  fit: { id: number; people: readonly MapPerson[] } | null
  /** Each new `id` takes the map in close to this person (picked by name in Show me). */
  closeIn: { id: number; personId: string } | null
  /** Drawn in the map's top-left corner, above the dashed-line pill. */
  legend?: React.ReactNode
  onSelect: (id: string | null) => void
  /** Where the map opens instead of fitting everyone: the spot it was left at to open a profile. */
  startView?: MapCamera | null
  /** Filled with a function that reads the camera now (null before the map has loaded). */
  cameraRef?: React.RefObject<(() => MapCamera | null) | null>
  /**
   * True for a trip planned again on the way back to `startView`: the map stays where it was left instead of
   * fitting the trip's circle. Only that one trip; a trip the user plans afterwards fits as usual.
   */
  holdTripFit?: boolean
  /** Called once the map has loaded, so the page can forget `startView` (a later remount fits everyone). */
  onStarted?: () => void
}

export interface MapCamera {
  lng: number
  lat: number
  zoom: number
}

interface Colours {
  ink3: string
}

/** `close`: a person found by name in Show me, so the map goes in to town level even when they are in view. */
type Move =
  | { kind: "bounds"; bounds: Bounds; padding: number; maxZoom?: number }
  | { kind: "person"; id: string; close?: boolean }

/** How far in a person found by name is shown: a town and its streets. */
const CLOSE_ZOOM = 11
/** Moves waiting for the map to load or be shown: a fit and a person are kept apart so neither overwrites the other. */
type Pending = { bounds: Extract<Move, { kind: "bounds" }> | null; person: Extract<Move, { kind: "person" }> | null }

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN
const MAX_READY_BUTTONS = 100
const POINTS = "donor-points"
/** An invisible, wider circle over every dot, so a small dot is easy to press; it grows with the dot. */
const HITS = "donor-hits"
const HIT_RADIUS = BAND_RADIUS.map((r) => Math.max(r + 4, 8))
const INTERACTIVE = [HITS]
const FALLBACK_VIEW = { longitude: -98.5, latitude: 39.5, zoom: 3.2 }

function readColours(): Colours | null {
  const ink3 = cssColor("--ink-3")
  return ink3 ? { ink3 } : null
}

const sameColours = (a: Colours | null, b: Colours | null): boolean => a === b || (a !== null && b !== null && a.ink3 === b.ink3)

const duration = (): number => (window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 400)

/** A map that throws while rendering shows the unavailable box instead of taking the page down. */
class MapBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <MapUnavailable /> : this.props.children
  }
}

interface PinProps {
  person: MapPerson
  order: number | null
  ready: boolean
  selected: boolean
  tripPlanned: boolean
  /** The person's band colour, for a pin that is not a stop. */
  fill: string
  onSelect: (id: string | null) => void
}

function Pin({ person, order, ready, selected, tripPlanned, fill, onSelect }: PinProps) {
  const ring = selected
    ? "ring-[3px] ring-indigo ring-offset-4 ring-offset-background"
    : ready
      ? "ring-[3px] ring-marigold"
      : order !== null
        ? "ring-2 ring-background"
        : ""
  return (
    <button
      type="button"
      data-testid={`map-pin-${person.id}`}
      data-stop={order ?? undefined}
      data-ready={ready ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      aria-pressed={selected}
      aria-label={pinLabel({ name: person.name, town: townLabel(person), order, tripPlanned, ready })}
      onClick={() => onSelect(selected ? null : person.id)}
      className="relative flex size-11 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo"
    >
      {order !== null ? (
        <span
          className={`flex size-8 items-center justify-center rounded-full bg-indigo text-sm font-bold tabular-nums text-on-indigo ${ring}`}
        >
          {order}
        </span>
      ) : (
        <span className={`size-3.5 rounded-full border-2 border-background ${ring}`} style={{ backgroundColor: fill }} />
      )}
      {ready ? (
        <span
          aria-hidden="true"
          className={`absolute top-full left-1/2 -translate-x-1/2 rounded-full bg-marigold-soft px-2 text-xs/5 font-semibold whitespace-nowrap text-marigold-ink ${order !== null ? "-mt-1" : "-mt-3.5"}`}
        >
          Ready
        </span>
      ) : null}
    </button>
  )
}

export function MapCanvas({
  people,
  trip,
  selectedId,
  meterOn,
  active,
  breaks,
  shown,
  fit,
  closeIn,
  legend,
  onSelect,
  startView = null,
  cameraRef,
  holdTripFit = false,
  onStarted,
}: MapCanvasProps) {
  const { resolvedTheme } = useTheme()
  const ramp: BandColours = BAND_COLOURS[resolvedTheme === "dark" ? "dark" : "light"]
  const mapRef = React.useRef<MapRef | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [loaded, setLoaded] = React.useState(false)
  const [colours, setColours] = React.useState<Colours | null>(readColours)
  const [cursor, setCursor] = React.useState("")
  const [coarse] = React.useState(() => window.matchMedia("(pointer: coarse)").matches)
  // A remembered spot wins over fitting everyone; both are read once, when the map first mounts.
  const [start] = React.useState(() => startView)
  const [initialBounds] = React.useState(() => (start ? null : boundsOf(people)))

  // A trip with different stops remounts every pin so they are appended to the map, and so tabbed
  // through, in order: stops first, in visiting order, then the ready people. The same stops planned
  // again (a quiet reload) keep their pins, so a pin that has the keyboard focus keeps it.
  const stopOrder = trip ? trip.stops.map((s) => s.id).join(",") : ""
  const [tripKey, setTripKey] = React.useState(0)
  const [seenOrder, setSeenOrder] = React.useState(stopOrder)
  if (seenOrder !== stopOrder) {
    setSeenOrder(stopOrder)
    setTripKey((k) => k + 1)
  }

  const loadedRef = React.useRef(false)
  const activeRef = React.useRef(active)
  const pendingRef = React.useRef<Pending>({ bounds: null, person: null })
  const peopleRef = React.useRef(people)
  React.useEffect(() => {
    peopleRef.current = people
    activeRef.current = active
  }, [people, active])

  React.useEffect(() => {
    if (!cameraRef) return
    cameraRef.current = () => {
      const map = mapRef.current
      if (!map || !loadedRef.current) return null
      const c = map.getCenter()
      return { lng: c.lng, lat: c.lat, zoom: map.getZoom() }
    }
    return () => {
      cameraRef.current = null
    }
  }, [cameraRef])

  // Colours: on mount, when <html> changes class or data-ui, and on style.load (see the header).
  const refreshColours = React.useCallback(() => {
    const next = readColours()
    setColours((prev) => (sameColours(prev, next) ? prev : next))
  }, [])
  React.useEffect(() => {
    const observer = new MutationObserver(refreshColours)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-ui"] })
    return () => observer.disconnect()
  }, [refreshColours])

  // Camera.
  const run = React.useCallback((move: Move) => {
    const map = mapRef.current
    if (!map) return
    if (move.kind === "bounds") {
      // Mapbox ignores a fit whose maxZoom is present but undefined (no move, no warning), so the
      // option is passed only when the move has one.
      map.fitBounds(move.bounds, {
        padding: move.padding,
        duration: duration(),
        ...(move.maxZoom !== undefined ? { maxZoom: move.maxZoom } : {}),
      })
      return
    }
    const person = peopleRef.current.find((p) => p.id === move.id)
    if (!person) return
    const box = map.getContainer()
    const w = box.clientWidth
    const h = box.clientHeight
    const at = map.project([person.lng, person.lat])
    const wide = window.innerWidth >= 768
    const inCard = wide && at.x < 380 && at.y > h - 420
    const inView = at.x >= 56 && at.x <= w - 56 && at.y >= 56 && at.y <= h - 56
    const goCloser = move.close === true && map.getZoom() < CLOSE_ZOOM
    if (inView && !inCard && !goCloser) return
    map.easeTo({
      center: [person.lng, person.lat],
      zoom: Math.max(map.getZoom(), move.close ? CLOSE_ZOOM : 9),
      offset: wide ? [170, -60] : [0, 0],
      duration: duration(),
    })
  }, [])
  const request = React.useCallback(
    (move: Move) => {
      if (activeRef.current && loadedRef.current) {
        pendingRef.current = { bounds: null, person: null }
        run(move)
      } else if (move.kind === "bounds") {
        pendingRef.current = { ...pendingRef.current, bounds: move }
      } else {
        pendingRef.current = { ...pendingRef.current, person: move }
      }
    },
    [run]
  )
  // Fit to the circle only when the circle itself changes: a trip planned again quietly (after a
  // touchpoint is logged, say) is a new object for the same circle and must not move the map.
  const circle = trip ? `${trip.place.lat},${trip.place.lng},${trip.within}` : null
  // Read by the effect below without being one of its keys: the flag changing alone must not move the map.
  // Declared first so it is up to date when the circle effect of the same commit runs.
  const holdRef = React.useRef(holdTripFit)
  React.useEffect(() => {
    holdRef.current = holdTripFit
  }, [holdTripFit])
  React.useEffect(() => {
    if (circle === null || holdRef.current) return
    const [lat, lng, within] = circle.split(",").map(Number)
    request({ kind: "bounds", bounds: circleBounds({ lat, lng }, within), padding: 56 })
  }, [circle, request])
  // Opened at a remembered spot with that person's card: the camera stays exactly where it was left, even
  // if they are out of view, so the first person move (for that restored selection) is skipped.
  // Compared by id rather than run once, so an effect run twice (development) still skips it.
  const keepStartFor = React.useRef(start !== null ? selectedId : null)
  React.useEffect(() => {
    if (selectedId !== null && selectedId === keepStartFor.current) return
    keepStartFor.current = null
    if (selectedId) request({ kind: "person", id: selectedId })
  }, [selectedId, request])
  // A person picked in Show me's list: each new press goes in close (after the plain selection move above).
  const closeId = closeIn?.id ?? null
  const closeRef = React.useRef(closeIn)
  React.useEffect(() => {
    closeRef.current = closeIn
  }, [closeIn])
  React.useEffect(() => {
    const target = closeRef.current?.personId
    if (closeId !== null && target) request({ kind: "person", id: target, close: true })
  }, [closeId, request])
  // "Zoom to fit" in Show me: only a new press moves the map, never a quiet reload.
  const fitId = fit?.id ?? null
  const fitRef = React.useRef(fit)
  React.useEffect(() => {
    fitRef.current = fit
  }, [fit])
  React.useEffect(() => {
    if (fitId === null) return
    const bounds = boundsOf(fitRef.current?.people ?? [])
    if (bounds) request({ kind: "bounds", bounds, padding: 56, maxZoom: 12 })
  }, [fitId, request])

  // Shown again, or just loaded: size the map, then make the moves that were waiting (the fit
  // first; a selected person is checked once it has finished, against the fitted view).
  React.useEffect(() => {
    loadedRef.current = loaded
    if (!active || !loaded) return
    const frame = requestAnimationFrame(() => {
      const map = mapRef.current
      map?.resize()
      const { bounds, person } = pendingRef.current
      pendingRef.current = { bounds: null, person: null }
      if (bounds) {
        if (person) map?.once("moveend", () => run(person))
        run(bounds)
      } else if (person) {
        run(person)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [active, loaded, run])

  // Who is drawn how.
  const { stops, buttons, layerPeople } = React.useMemo(() => {
    const byId = new globalThis.Map(people.map((p) => [p.id, p]))
    const isShown = (id: string): boolean => shown === null || shown.has(id)
    const stopList: Array<{ person: MapPerson; order: number }> = []
    for (const s of trip?.stops ?? []) {
      const person = byId.get(s.id)
      if (person) stopList.push({ person, order: s.order })
    }
    const stopIds = new Set(stopList.map((s) => s.person.id))
    const readyIds = new Set<string>()
    const readyOnly: MapPerson[] = []
    if (meterOn) {
      for (const p of people) {
        if (p.meter !== null && p.meter.fill >= p.meter.capacity && !stopIds.has(p.id) && isShown(p.id)) {
          readyOnly.push(p)
        }
      }
      readyOnly.sort((a, b) => a.name.localeCompare(b.name))
      for (const p of readyOnly.slice(0, MAX_READY_BUTTONS)) readyIds.add(p.id)
    }
    const readyButtons = readyOnly.filter((p) => readyIds.has(p.id))
    const buttonIds = new Set<string>([...stopIds, ...readyIds])
    const extra = selectedId && !buttonIds.has(selectedId) ? (byId.get(selectedId) ?? null) : null
    if (extra) buttonIds.add(extra.id)
    return {
      stops: stopList,
      buttons: { ready: readyButtons, extra },
      layerPeople: people.filter((p) => !buttonIds.has(p.id) && isShown(p.id)),
    }
  }, [people, trip, meterOn, selectedId, shown])

  const points = React.useMemo<GeoJSON.FeatureCollection<GeoJSON.Point, { id: string; band: number }>>(
    () => ({
      type: "FeatureCollection",
      features: layerPeople.map((p) => ({
        type: "Feature",
        properties: { id: p.id, band: bandOf(p.lifetimeGiving, breaks) },
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      })),
    }),
    [layerPeople, breaks]
  )
  const ring = React.useMemo<GeoJSON.Feature<GeoJSON.LineString> | null>(
    () =>
      trip
        ? {
            type: "Feature",
            properties: {},
            geometry: { type: "LineString", coordinates: circleRing(trip.place, trip.within) },
          }
        : null,
    [trip]
  )

  const isReady = (p: MapPerson): boolean => meterOn && p.meter !== null && p.meter.fill >= p.meter.capacity
  const zFor = (id: string, isStop: boolean, ready: boolean): number =>
    id === selectedId ? 3 : isStop ? 2 : ready ? 1 : 0

  const onMapClick = (e: MapMouseEvent) => {
    const target = e.originalEvent.target
    if (target instanceof Element && target.closest("button")) return
    // Where dots overlap, the topmost (the larger giver) is the one pressed.
    const feature = e.features?.[0]
    if (!feature) {
      onSelect(null)
      return
    }
    const id = feature.properties?.id
    onSelect(typeof id === "string" ? id : null)
  }

  // Only a map that cannot start counts: a failed tile or source (which names its source) does not.
  const onError = (e: ErrorEvent) => {
    if (!loadedRef.current && !("sourceId" in e)) setFailed(true)
  }

  const wrapperProps = {
    role: "region",
    "aria-label": mapLabel(trip ? placeShortName(trip.place.label) : null),
    "data-testid": "map-region",
    "data-placed": people.length,
    "data-on-layer": layerPeople.length,
    "data-ready-pins": buttons.ready.length,
    // Mapbox's zoom buttons are 29px; here every control is 44px (important, since Mapbox's own
    // stylesheet is outside Tailwind's layers and would otherwise win). Their box takes the page's
    // background and border, and in dark mode the icons are inverted, so they are not a white block.
    className: [
      "relative size-full [&_.mapboxgl-ctrl-group_button]:size-11!",
      "[&_.mapboxgl-ctrl-group]:border [&_.mapboxgl-ctrl-group]:border-border [&_.mapboxgl-ctrl-group]:bg-background! [&_.mapboxgl-ctrl-group]:shadow-sm!",
      "[&_.mapboxgl-ctrl-group_button+button]:border-border! dark:[&_.mapboxgl-ctrl-icon]:invert",
    ].join(" "),
  }
  if (!TOKEN || failed) {
    return (
      <div {...wrapperProps}>
        <MapUnavailable />
      </div>
    )
  }

  const bandMatch = (values: readonly (string | number)[]): ExpressionSpecification => [
    "match",
    ["get", "band"],
    0,
    values[0],
    1,
    values[1],
    2,
    values[2],
    values[3],
  ]
  const pointLayer: LayerProps = {
    id: POINTS,
    type: "circle",
    // Larger givers are drawn last, on top.
    layout: { "circle-sort-key": ["get", "band"] },
    paint: {
      "circle-color": bandMatch(ramp.fill),
      // A little smaller zoomed out (where dots crowd) and larger zoomed right in.
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        3,
        bandMatch(BAND_RADIUS.map((r) => r * 0.85)),
        9,
        bandMatch(BAND_RADIUS),
        14,
        bandMatch(BAND_RADIUS.map((r) => r * 1.35)),
      ],
      "circle-stroke-width": 1,
      "circle-stroke-color": ramp.stroke,
      // With a trip on screen everyone else steps back, so the numbered stops stand out.
      "circle-opacity": trip ? 0.5 : 0.92,
      "circle-stroke-opacity": trip ? 0.5 : 1,
    },
  }
  const hitLayer: LayerProps = {
    id: HITS,
    type: "circle",
    layout: { "circle-sort-key": ["get", "band"] },
    paint: { "circle-radius": bandMatch(HIT_RADIUS), "circle-color": "#000000", "circle-opacity": 0 },
  }
  const ringLayer: LayerProps | null = colours && {
    id: "donor-ring",
    type: "line",
    paint: { "line-color": colours.ink3, "line-width": 2, "line-dasharray": [2, 2] },
  }

  const pin = (p: MapPerson, order: number | null) => {
    const ready = isReady(p)
    return (
      <Marker
        key={`${order !== null ? "stop" : "pin"}-${tripKey}-${p.id}`}
        longitude={p.lng}
        latitude={p.lat}
        anchor="center"
        style={{ zIndex: zFor(p.id, order !== null, ready) }}
      >
        <Pin
          person={p}
          order={order}
          ready={ready}
          selected={p.id === selectedId}
          tripPlanned={trip !== null}
          fill={ramp.fill[bandOf(p.lifetimeGiving, breaks)]}
          onSelect={onSelect}
        />
      </Marker>
    )
  }

  return (
    <div {...wrapperProps}>
      <MapBoundary>
        <Map
          ref={mapRef}
          mapboxAccessToken={TOKEN}
          mapStyle={resolvedTheme === "dark" ? "mapbox://styles/mapbox/dark-v11" : "mapbox://styles/mapbox/light-v11"}
          initialViewState={
            start
              ? { longitude: start.lng, latitude: start.lat, zoom: start.zoom }
              : initialBounds
                ? { bounds: initialBounds, fitBoundsOptions: { padding: 48, maxZoom: 12 } }
                : FALLBACK_VIEW
          }
          style={{ width: "100%", height: "100%" }}
          dragRotate={false}
          pitchWithRotate={false}
          touchPitch={false}
          maxPitch={0}
          cooperativeGestures={coarse}
          interactiveLayerIds={INTERACTIVE}
          cursor={cursor}
          onMouseEnter={() => setCursor("pointer")}
          onMouseLeave={() => setCursor("")}
          onClick={onMapClick}
          onError={onError}
          onLoad={(e) => {
            e.target.on("style.load", refreshColours)
            refreshColours()
            // Mounted while the view was hidden: the opening fit was worked out for a box with no
            // size, so do it again when the view is shown (unless a trip or a person already waits).
            const waiting = pendingRef.current
            if (!activeRef.current && waiting.bounds === null && waiting.person === null && initialBounds) {
              pendingRef.current = { bounds: { kind: "bounds", bounds: initialBounds, padding: 48, maxZoom: 12 }, person: null }
            }
            setLoaded(true)
            onStarted?.()
          }}
        >
          <NavigationControl position="top-right" showCompass={false} />
          <Source id="donors" type="geojson" data={points}>
            <Layer {...pointLayer} />
            <Layer {...hitLayer} />
          </Source>
          {ring && ringLayer ? (
            <Source id="donor-ring" type="geojson" data={ring}>
              <Layer {...ringLayer} />
            </Source>
          ) : null}
          {stops.map((s) => pin(s.person, s.order))}
          {buttons.ready.map((p) => pin(p, null))}
          {buttons.extra ? pin(buttons.extra, null) : null}
        </Map>
      </MapBoundary>
      {legend || trip ? (
        // Top-left, clear of the zoom buttons (top-right) and Mapbox's logo and credits (bottom corners).
        <div className="pointer-events-none absolute top-3 left-3 flex max-w-[calc(100%-5.5rem)] flex-col items-start gap-2">
          {legend ? <div className="pointer-events-auto max-w-full">{legend}</div> : null}
          {trip ? (
            <div
              data-testid="map-ring-pill"
              className="rounded-full border border-border bg-background px-3 text-sm/8 font-medium text-ink-2"
            >
              {`Dashed line: ${withinLabel(trip.within)}`}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
