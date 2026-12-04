"use client"

/**
 * The Mapbox map of the v2 donor map: pins that are real buttons (trip stops, ready people, the selected
 * person), everyone else on one clustered canvas layer, the trip's dashed ring, and the camera.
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
import type { GeoJSONSource } from "mapbox-gl"
import Map, { Layer, Marker, NavigationControl, Source } from "react-map-gl/mapbox"
import type { ErrorEvent, LayerProps, MapMouseEvent, MapRef } from "react-map-gl/mapbox"

import { MapUnavailable } from "@/components/v2/donor-map/map-unavailable"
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
  onSelect: (id: string | null) => void
}

interface Colours {
  bg: string
  ink: string
  ink3: string
  borderStrong: string
}

type Move = { kind: "bounds"; bounds: Bounds; padding: number; maxZoom?: number } | { kind: "person"; id: string }
/** Moves waiting for the map to load or be shown: a fit and a person are kept apart so neither overwrites the other. */
type Pending = { bounds: Extract<Move, { kind: "bounds" }> | null; person: Extract<Move, { kind: "person" }> | null }

const TOKEN = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN
const MAX_READY_BUTTONS = 100
const CLUSTERS = "donor-clusters"
const POINTS = "donor-points"
const INTERACTIVE = [CLUSTERS, POINTS]
const FALLBACK_VIEW = { longitude: -98.5, latitude: 39.5, zoom: 3.2 }

function readColours(): Colours | null {
  const next = {
    bg: cssColor("--bg"),
    ink: cssColor("--ink"),
    ink3: cssColor("--ink-3"),
    borderStrong: cssColor("--border-strong"),
  }
  return next.bg && next.ink && next.ink3 && next.borderStrong ? next : null
}

const sameColours = (a: Colours | null, b: Colours | null): boolean =>
  a === b || (a !== null && b !== null && a.bg === b.bg && a.ink === b.ink && a.ink3 === b.ink3 && a.borderStrong === b.borderStrong)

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
  onSelect: (id: string | null) => void
}

function Pin({ person, order, ready, selected, tripPlanned, onSelect }: PinProps) {
  const ring = selected
    ? "ring-[3px] ring-indigo ring-offset-4 ring-offset-background"
    : ready
      ? "ring-[3px] ring-marigold"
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
        <span className={`size-3 rounded-full border-[2.5px] border-ink-3 bg-background ${ring}`} />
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

export function MapCanvas({ people, trip, selectedId, meterOn, active, onSelect }: MapCanvasProps) {
  const { resolvedTheme } = useTheme()
  const mapRef = React.useRef<MapRef | null>(null)
  const [failed, setFailed] = React.useState(false)
  const [loaded, setLoaded] = React.useState(false)
  const [colours, setColours] = React.useState<Colours | null>(readColours)
  const [cursor, setCursor] = React.useState("")
  const [coarse] = React.useState(() => window.matchMedia("(pointer: coarse)").matches)
  const [initialBounds] = React.useState(() => boundsOf(people))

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
    if (inView && !inCard) return
    map.easeTo({
      center: [person.lng, person.lat],
      zoom: Math.max(map.getZoom(), 9),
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
  React.useEffect(() => {
    if (circle === null) return
    const [lat, lng, within] = circle.split(",").map(Number)
    request({ kind: "bounds", bounds: circleBounds({ lat, lng }, within), padding: 56 })
  }, [circle, request])
  React.useEffect(() => {
    if (selectedId) request({ kind: "person", id: selectedId })
  }, [selectedId, request])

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
        if (p.meter !== null && p.meter.fill >= p.meter.capacity && !stopIds.has(p.id)) readyOnly.push(p)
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
      layerPeople: people.filter((p) => !buttonIds.has(p.id)),
    }
  }, [people, trip, meterOn, selectedId])

  const points = React.useMemo<GeoJSON.FeatureCollection<GeoJSON.Point, { id: string }>>(
    () => ({
      type: "FeatureCollection",
      features: layerPeople.map((p) => ({
        type: "Feature",
        properties: { id: p.id },
        geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      })),
    }),
    [layerPeople]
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
    const feature = e.features?.[0]
    if (!feature) {
      onSelect(null)
      return
    }
    if (feature.layer?.id === CLUSTERS) {
      const clusterId = feature.properties?.cluster_id
      const source = mapRef.current?.getMap().getSource("donors") as GeoJSONSource | undefined
      if (typeof clusterId !== "number" || !source || feature.geometry.type !== "Point") return
      const [lng, lat] = feature.geometry.coordinates
      source.getClusterExpansionZoom(clusterId, (err, zoom) => {
        if (err || zoom == null) return
        mapRef.current?.easeTo({ center: [lng, lat], zoom, duration: duration() })
      })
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

  const clusterLayer: LayerProps | null = colours && {
    id: CLUSTERS,
    type: "circle",
    filter: ["has", "point_count"],
    paint: {
      "circle-color": colours.bg,
      "circle-radius": ["step", ["get", "point_count"], 16, 25, 20, 100, 24],
      "circle-stroke-width": 1.5,
      "circle-stroke-color": colours.borderStrong,
    },
  }
  const countLayer: LayerProps | null = colours && {
    id: "donor-cluster-count",
    type: "symbol",
    filter: ["has", "point_count"],
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-size": 13,
      "text-font": ["DIN Pro Medium", "Arial Unicode MS Regular"],
      "text-allow-overlap": true,
    },
    paint: { "text-color": colours.ink },
  }
  const pointLayer: LayerProps | null = colours && {
    id: POINTS,
    type: "circle",
    filter: ["!", ["has", "point_count"]],
    paint: {
      "circle-color": colours.bg,
      "circle-radius": 4.75,
      "circle-stroke-width": 2.5,
      "circle-stroke-color": colours.ink3,
    },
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
            initialBounds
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
          }}
        >
          <NavigationControl position="top-right" showCompass={false} />
          {colours && clusterLayer && countLayer && pointLayer ? (
            <Source
              id="donors"
              type="geojson"
              data={points}
              cluster={true}
              clusterRadius={44}
              clusterMaxZoom={13}
            >
              <Layer {...clusterLayer} />
              <Layer {...countLayer} />
              <Layer {...pointLayer} />
            </Source>
          ) : null}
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
      {trip ? (
        <div
          data-testid="map-ring-pill"
          className="pointer-events-none absolute top-3 left-3 rounded-full border border-border bg-background px-3 text-sm/8 font-medium text-ink-2"
        >
          {`Dashed line: ${withinLabel(trip.within)}`}
        </div>
      ) : null}
    </div>
  )
}
