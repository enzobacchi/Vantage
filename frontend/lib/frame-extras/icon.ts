/**
 * The app icon, drawn from the numbers in `components/v2/vantage-mark.tsx`
 * (a test keeps the two in step). Literal hex on purpose: an icon file is
 * outside the app's CSS.
 *
 * The bare mark (indigo V, marigold dot, no tile) is the browser tab icon.
 * Icons that sit on a home screen or a Dock put it on white: a rounded white
 * tile for the installed app, a full white square where the system rounds it
 * (Apple, Android's maskable). Never an indigo tile (owner's decision, 2026-12-09).
 */
export const ICON_INDIGO = "#312E81"
/** `--indigo` in dark mode (MASTER.md): the tab icon's V on a dark browser bar. */
export const ICON_INDIGO_DARK = "#A5A3F7"
export const ICON_WHITE = "#FFFFFF"
export const ICON_MARIGOLD = "#F5A20B"

/** The mark's own numbers (viewBox 32). */
export const MARK = {
  box: 32,
  path: "M6 10 16 26 26 10",
  strokeWidth: 4.2,
  dot: { cx: 16, cy: 8, r: 3.4 },
} as const

/** Bounding box of the drawn mark inside its 32 box, strokes and dot included. */
export const MARK_BOUNDS = {
  minX: 6 - MARK.strokeWidth / 2,
  maxX: 26 + MARK.strokeWidth / 2,
  minY: MARK.dot.cy - MARK.dot.r,
  maxY: 26 + MARK.strokeWidth / 2,
} as const

export const ICON_SIZE = 512
/** Bare mark: the 32 box drawn at 120% of the canvas, so the V spans about 91% of a tab icon. */
const BARE_SCALE = 1.2
/** Apple rounds the corners itself and shows the whole square. */
const SQUARE_SCALE = 0.8
const TILE_RADIUS = Math.round(ICON_SIZE * 0.22)
const MASKABLE_SCALE = 0.56

export type IconOptions = {
  /** Full-bleed white square, mark at 56%, inside the centre 80% circle (Android). */
  maskable?: boolean
  /** Full-bleed white square with the mark at 80% (Apple, which rounds the corners itself). */
  square?: boolean
  /** White rounded tile with the mark at 80% (the installed app's icon). */
  tile?: boolean
  /** The SVG tab icon: the V turns light indigo when the browser is dark. */
  adaptive?: boolean
}

/** Scale and offset that put the mark's bounding box in the middle of the canvas. */
export function markTransform(markFraction: number): { scale: number; tx: number; ty: number } {
  const scale = (ICON_SIZE * markFraction) / MARK.box
  const cx = (MARK_BOUNDS.minX + MARK_BOUNDS.maxX) / 2
  const cy = (MARK_BOUNDS.minY + MARK_BOUNDS.maxY) / 2
  return { scale, tx: ICON_SIZE / 2 - cx * scale, ty: ICON_SIZE / 2 - cy * scale }
}

export function iconSvg(opts: IconOptions = {}): string {
  const maskable = opts.maskable === true
  const tile = !maskable && opts.square !== true && opts.tile === true
  const onWhite = maskable || opts.square === true || tile
  const adaptive = !onWhite && opts.adaptive === true
  const { scale, tx, ty } = markTransform(maskable ? MASKABLE_SCALE : onWhite ? SQUARE_SCALE : BARE_SCALE)
  const round = (n: number) => Math.round(n * 1000) / 1000
  const style = adaptive
    ? `<style>@media (prefers-color-scheme: dark){#v{stroke:${ICON_INDIGO_DARK}}}</style>`
    : ""
  const rx = tile ? ` rx="${TILE_RADIUS}" ry="${TILE_RADIUS}"` : ""
  const background = onWhite ? `<rect width="${ICON_SIZE}" height="${ICON_SIZE}"${rx} fill="${ICON_WHITE}"/>` : ""
  const id = adaptive ? ` id="v"` : ""
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}" width="${ICON_SIZE}" height="${ICON_SIZE}">` +
    style +
    background +
    `<g transform="translate(${round(tx)} ${round(ty)}) scale(${round(scale)})">` +
    `<path${id} d="${MARK.path}" fill="none" stroke="${ICON_INDIGO}" stroke-width="${MARK.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="${MARK.dot.cx}" cy="${MARK.dot.cy}" r="${MARK.dot.r}" fill="${ICON_MARIGOLD}"/>` +
    `</g></svg>`
  )
}

export const ICON_FILES: ReadonlyArray<{ name: string; size: number | null }> = [
  { name: "icon.svg", size: null },
  { name: "favicon.ico", size: null },
  { name: "icon-32.png", size: 32 },
  { name: "apple-icon.png", size: 180 },
  { name: "icon-192.png", size: 192 },
  { name: "icon-512.png", size: 512 },
  { name: "icon-maskable-512.png", size: 512 },
]
