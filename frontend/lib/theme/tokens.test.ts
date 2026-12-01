import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { CHART_SERIES } from "./colors"

/**
 * The named v1 colours in app/globals.css must hold exactly the values the app
 * shipped with before they had names. If one drifts, a screen changes colour
 * for every organisation, so each is checked against where its value came from.
 */
const css = readFileSync(new URL("../../app/globals.css", import.meta.url), "utf8")
const tailwind = readFileSync(new URL("../../node_modules/tailwindcss/theme.css", import.meta.url), "utf8")

/** Custom properties declared directly in the block that `opener` starts (nested blocks are skipped). */
function declarations(source: string, opener: string): Map<string, string> {
  const start = source.indexOf(opener)
  if (start === -1) throw new Error(`No "${opener}" block`)
  let depth = 0
  let body = ""
  for (let i = source.indexOf("{", start); i < source.length; i++) {
    const char = source[i]
    if (char === "{") depth++
    else if (char === "}" && --depth === 0) break
    else if (depth === 1) body += char
  }
  const out = new Map<string, string>()
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(match[1], match[2].trim())
  return out
}

const root = declarations(css, ":root {")
const dark = declarations(css, ".dark {")
const theme = declarations(css, "@theme inline {")
const palette = declarations(tailwind, "@theme default {")

describe("v1 colour names", () => {
  it("the signature gradient keeps its two shipped colours", () => {
    expect(root.get("--ai-start")).toBe("#007A3F")
    expect(root.get("--ai-end")).toBe("#21E0D6")
    expect(root.get("--map-route")).toBe("#007A3F")
  })

  it("text on the gradient is Tailwind's white, which `text-on-ai` replaced", () => {
    const white = palette.get("--color-white")
    expect(white, "Tailwind's theme.css no longer declares --color-white where this test reads it").toBeDefined()
    expect(root.get("--on-ai")).toBe(white)
  })

  it("chat chart colours are the shipped eight, in order", () => {
    const shipped = ["#21E0D6", "#007A3F", "#60A5FA", "#A78BFA", "#F472B6", "#FBBF24", "#34D399", "#F87171"]
    expect(shipped.map((_, i) => root.get(`--series-${i + 1}`))).toEqual(shipped)
    expect(CHART_SERIES).toEqual(shipped.map((_, i) => `var(--series-${i + 1})`))
  })

  it("giving pacing colours keep their light and dark values", () => {
    const shipped = {
      "--pacing-current": ["#178f66", "#199e70"],
      "--pacing-last": ["#2a78d6", "#3987e5"],
      "--pacing-two-ago": ["#eb6834", "#d95926"],
    }
    for (const [name, [light, darkValue]] of Object.entries(shipped)) {
      expect(root.get(name), name).toBe(light)
      expect(dark.get(name), `${name} (dark)`).toBe(darkValue)
    }
  })

  it("only pacing colours differ between light and dark", () => {
    const named = [...root.keys()].filter((name) => /^--(ai-|on-ai|map-route|series-)/.test(name))
    expect(named).toHaveLength(12)
    for (const name of named) expect(dark.has(name), name).toBe(false)
  })

  it("every name used in a class is exposed to Tailwind", () => {
    for (const name of ["ai-start", "ai-end", "on-ai", "map-route"]) {
      expect(theme.get(`--color-${name}`), name).toBe(`var(--${name})`)
    }
  })
})
