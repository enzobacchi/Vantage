/**
 * Series colours for Scout's charts, in order. The values live in
 * app/globals.css (`--series-1` … `--series-8`) so a theme can change them.
 */
export const CHART_SERIES = [
  "var(--series-1)",
  "var(--series-2)",
  "var(--series-3)",
  "var(--series-4)",
  "var(--series-5)",
  "var(--series-6)",
  "var(--series-7)",
  "var(--series-8)",
] as const

/**
 * A named colour's current value, for APIs that cannot take `var(--name)`
 * (Mapbox paint properties). Returns the value as written in the stylesheet,
 * so such a name must hold a plain hex or rgb colour; "" on the server and
 * when the name is unset.
 */
export function cssColor(name: `--${string}`): string {
  if (typeof document === "undefined") return ""
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}
