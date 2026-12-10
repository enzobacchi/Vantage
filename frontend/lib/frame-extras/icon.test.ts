import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  ICON_FILES,
  ICON_INDIGO,
  ICON_INDIGO_DARK,
  ICON_MARIGOLD,
  ICON_SIZE,
  ICON_WHITE,
  MARK,
  MARK_BOUNDS,
  iconSvg,
  markTransform,
} from "./icon"

const root = path.resolve(__dirname, "..", "..")

describe("mark numbers", () => {
  const source = fs.readFileSync(path.join(root, "components/v2/vantage-mark.tsx"), "utf8")
  it("match components/v2/vantage-mark.tsx", () => {
    expect(source).toContain(`viewBox="0 0 ${MARK.box} ${MARK.box}"`)
    expect(source).toContain(`d="${MARK.path}"`)
    expect(source).toContain(`strokeWidth={${MARK.strokeWidth}}`)
    expect(source).toContain(`cx={${MARK.dot.cx}}`)
    expect(source).toContain(`cy={${MARK.dot.cy}}`)
    expect(source).toContain(`r={${MARK.dot.r}}`)
  })
})

describe("iconSvg", () => {
  it("uses the brand colours and is self-contained", () => {
    expect(ICON_INDIGO).toBe("#312E81")
    expect(ICON_INDIGO_DARK).toBe("#A5A3F7")
    expect(ICON_WHITE).toBe("#FFFFFF")
    expect(ICON_MARIGOLD).toBe("#F5A20B")
    for (const svg of [iconSvg(), iconSvg({ adaptive: true }), iconSvg({ tile: true }), iconSvg({ square: true }), iconSvg({ maskable: true })]) {
      expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
      expect(svg).toContain('viewBox="0 0 512 512"')
      expect(svg).toContain(`stroke="${ICON_INDIGO}"`)
      expect(svg).toContain(`fill="${ICON_MARIGOLD}"`)
      expect(svg).not.toMatch(/class=|href=|url\(|@import/)
    }
  })
  it("draws the bare mark with no tile where the background shows through", () => {
    expect(iconSvg()).not.toContain("<rect")
    expect(iconSvg({ adaptive: true })).not.toContain("<rect")
    expect(iconSvg()).not.toContain("<style")
  })
  it("puts the opaque home-screen icons on a full white square", () => {
    for (const svg of [iconSvg({ square: true }), iconSvg({ maskable: true })]) {
      expect(svg).toContain(`<rect width="512" height="512" fill="${ICON_WHITE}"/>`)
      expect(svg).not.toContain("rx=")
      expect(svg).not.toContain("<style")
    }
  })
  it("rounds only the installed app's white tile", () => {
    expect(iconSvg({ tile: true })).toContain(`<rect width="512" height="512" rx="113" ry="113" fill="${ICON_WHITE}"/>`)
  })
  it("lightens the V in a dark browser only in the adaptive tab icon", () => {
    const svg = iconSvg({ adaptive: true })
    expect(svg).toContain(`@media (prefers-color-scheme: dark){#v{stroke:${ICON_INDIGO_DARK}}}`)
    expect(svg).toContain('<path id="v"')
  })
  it("keeps the bare mark inside the canvas", () => {
    const { scale, tx, ty } = markTransform(1.2)
    expect(MARK_BOUNDS.minX * scale + tx).toBeGreaterThanOrEqual(0)
    expect(MARK_BOUNDS.maxX * scale + tx).toBeLessThanOrEqual(ICON_SIZE)
    expect(MARK_BOUNDS.minY * scale + ty).toBeGreaterThanOrEqual(0)
    expect(MARK_BOUNDS.maxY * scale + ty).toBeLessThanOrEqual(ICON_SIZE)
  })
  it("keeps the maskable mark inside the centre 80% circle", () => {
    const { scale, tx, ty } = markTransform(0.56)
    const corners = [
      [MARK_BOUNDS.minX, MARK_BOUNDS.minY],
      [MARK_BOUNDS.maxX, MARK_BOUNDS.minY],
      [MARK_BOUNDS.minX, MARK_BOUNDS.maxY],
      [MARK_BOUNDS.maxX, MARK_BOUNDS.maxY],
    ]
    for (const [x, y] of corners) {
      const px = x * scale + tx
      const py = y * scale + ty
      expect(Math.hypot(px - ICON_SIZE / 2, py - ICON_SIZE / 2)).toBeLessThanOrEqual(0.4 * ICON_SIZE)
    }
  })
  it("centres the mark's box in the tile", () => {
    const { scale, tx, ty } = markTransform(0.72)
    const midX = ((MARK_BOUNDS.minX + MARK_BOUNDS.maxX) / 2) * scale + tx
    const midY = ((MARK_BOUNDS.minY + MARK_BOUNDS.maxY) / 2) * scale + ty
    expect(midX).toBeCloseTo(256, 5)
    expect(midY).toBeCloseTo(256, 5)
  })
})

describe("icon files", () => {
  it.each(ICON_FILES.map((f) => f.name))("%s exists in public/", (name) => {
    expect(fs.existsSync(path.join(root, "public", name))).toBe(true)
  })
})
