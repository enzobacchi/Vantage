import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"

import {
  ICON_FILES,
  ICON_INDIGO,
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
  it("uses the three colours and is self-contained", () => {
    expect(ICON_INDIGO).toBe("#312E81")
    expect(ICON_WHITE).toBe("#FFFFFF")
    expect(ICON_MARIGOLD).toBe("#F5A20B")
    const svg = iconSvg()
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(svg).toContain('viewBox="0 0 512 512"')
    for (const c of [ICON_INDIGO, ICON_WHITE, ICON_MARIGOLD]) expect(svg).toContain(c)
    expect(svg).not.toMatch(/<style|class=|href=|url\(/)
  })
  it("rounds the default tile and not the maskable one", () => {
    expect(iconSvg()).toContain('rx="113"')
    expect(iconSvg({ maskable: true })).not.toContain("rx=")
    expect(iconSvg({ square: true })).not.toContain("rx=")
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
