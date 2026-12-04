/** Fills the map's box when the map cannot start: no WebGL, no key, or its code failed to load. */
export function MapUnavailable() {
  return (
    <div data-testid="map-unavailable" className="flex size-full items-center justify-center bg-surface p-6 text-center">
      <p className="m-0 max-w-[40ch] text-ink-2">
        The map can&apos;t be shown here. You can still plan a trip and open it in Google Maps.
      </p>
    </div>
  )
}
