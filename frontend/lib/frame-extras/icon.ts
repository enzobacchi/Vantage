/**
 * The app icon, drawn from the numbers in `components/v2/vantage-mark.tsx`
 * (a test keeps the two in step). Literal hex on purpose: an icon file is
 * outside the app's CSS.
 */
export const ICON_INDIGO = "#312E81"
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
const TILE_RADIUS = Math.round(ICON_SIZE * 0.22)
const DEFAULT_SCALE = 0.72
const MASKABLE_SCALE = 0.56

export type IconOptions = {
  /** Full-bleed square, mark at 56%, inside the centre 80% circle. */
  maskable?: boolean
  /** Full-bleed square with the mark at 72% (for Apple, which rounds the corners itself). */
  square?: boolean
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
  const fullBleed = maskable || opts.square === true
  const { scale, tx, ty } = markTransform(maskable ? MASKABLE_SCALE : DEFAULT_SCALE)
  const round = (n: number) => Math.round(n * 1000) / 1000
  const rx = fullBleed ? "" : ` rx="${TILE_RADIUS}" ry="${TILE_RADIUS}"`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}" width="${ICON_SIZE}" height="${ICON_SIZE}">` +
    `<rect width="${ICON_SIZE}" height="${ICON_SIZE}"${rx} fill="${ICON_INDIGO}"/>` +
    `<g transform="translate(${round(tx)} ${round(ty)}) scale(${round(scale)})">` +
    `<path d="${MARK.path}" fill="none" stroke="${ICON_WHITE}" stroke-width="${MARK.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>` +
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
