import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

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
    const named = [...root.keys()].filter((name) => /^--(ai-start|ai-end|on-ai|map-route|series-)/.test(name))
    expect(named).toHaveLength(12)
    for (const name of named) expect(dark.has(name), name).toBe(false)
  })

  it("every name used in a class is exposed to Tailwind", () => {
    for (const name of ["ai-start", "ai-end", "on-ai", "map-route"]) {
      expect(theme.get(`--color-${name}`), name).toBe(`var(--${name})`)
    }
  })
})

/** The status colour roles and the Tailwind palette each one's steps were taken from. */
const ROLES = { success: "emerald", ready: "emerald", warning: "amber", danger: "red", info: "blue", ai: "teal" } as const
type Role = keyof typeof ROLES

/** Every `--{role}-{step}` declared in :root. `--ai-start` and `--ai-end` have no digits, so they are not steps. */
const declaredSteps = [...root.keys()].flatMap((name) => {
  const match = /^--(success|ready|warning|danger|info|ai)-(\d+)$/.exec(name)
  return match ? [{ name, role: match[1] as Role, step: match[2] }] : []
})

/** Every .ts and .tsx source file (tests excluded) under the folder, however deeply nested. */
function sourceFiles(dir: URL): string[] {
  const path = fileURLToPath(dir)
  let entries
  try {
    entries = readdirSync(path, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    if (entry.isDirectory()) return sourceFiles(new URL(`${entry.name}/`, dir))
    if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) return []
    return [fileURLToPath(new URL(entry.name, dir))]
  })
}

describe("status colour roles", () => {
  it("every role has at least one step", () => {
    for (const role of Object.keys(ROLES)) {
      const steps = declaredSteps.filter((declared) => declared.role === role)
      expect(steps.length, `no --${role}-<step> is declared in :root`).toBeGreaterThan(0)
    }
  })

  it("each step holds the Tailwind colour it replaced", () => {
    for (const { name, role, step } of declaredSteps) {
      const source = `--color-${ROLES[role]}-${step}`
      const original = palette.get(source)
      expect(original, `Tailwind's theme.css does not declare ${source}`).toBeDefined()
      expect(root.get(name), name).toBe(original)
    }
  })

  it("no role step changes in dark mode", () => {
    for (const { name } of declaredSteps) expect(dark.has(name), name).toBe(false)
  })

  it("every step is exposed to Tailwind, and nothing extra", () => {
    for (const { name, role, step } of declaredSteps) {
      expect(theme.get(`--color-${role}-${step}`), name).toBe(`var(${name})`)
    }
    for (const exposed of theme.keys()) {
      if (!/^--color-(success|ready|warning|danger|info|ai)-\d+$/.test(exposed)) continue
      expect(root.has(exposed.replace("--color-", "--")), `${exposed} is exposed but not declared in :root`).toBe(true)
    }
  })

  // Both directions matter: a class whose step is not declared paints nothing at
  // all, and a step nobody uses should not be defined.
  it("the steps declared are exactly the steps the app uses", () => {
    const used = new Set<string>()
    // Every top-level folder that can hold screen code, so a new one is covered
    // without editing this list; tooling and browser tests are not screens.
    const frontend = new URL("../../", import.meta.url)
    const folders = readdirSync(fileURLToPath(frontend), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !/^(\..*|node_modules|public|e2e|scripts)$/.test(entry.name))
      .map((entry) => entry.name)
    expect(folders).toEqual(expect.arrayContaining(["app", "components", "lib"]))
    for (const folder of folders) {
      for (const file of sourceFiles(new URL(`${folder}/`, frontend))) {
        const text = readFileSync(file, "utf8")
        for (const match of text.matchAll(/(?<=[a-z]-)(success|ready|warning|danger|info|ai)-(\d{2,3})(?![\w-])/g)) {
          used.add(`${match[1]}-${match[2]}`)
        }
      }
    }
    const declared = declaredSteps.map(({ role, step }) => `${role}-${step}`)
    expect([...used].sort()).toEqual(declared.sort())
  })
})

/**
 * Experience v2 colours (design-system/vantage/MASTER.md). They live in rules
 * scoped to `[data-ui="v2"]`, after the v1 blocks, and must match MASTER exactly.
 */
const v2Light = declarations(css, 'html[data-ui="v2"], [data-ui="v2"] {')
const v2Dark = declarations(css, 'html.dark[data-ui="v2"], .dark [data-ui="v2"] {')

const MASTER: Record<string, [light: string, dark: string]> = {
  "--bg": ["#FFFFFF", "#0E0E1A"],
  "--surface": ["#F7F7FB", "#161627"],
  "--surface-2": ["#EEEEF8", "#1F1F36"],
  "--border": ["#E2E2EE", "#2B2B47"],
  "--border-strong": ["#C9C9DC", "#3D3D60"],
  "--ink": ["#14132E", "#F0F0FA"],
  "--ink-2": ["#55546E", "#B4B4CC"],
  "--ink-3": ["#6F6E87", "#9090AD"],
  "--indigo": ["#312E81", "#A5A3F7"],
  "--on-indigo": ["#FFFFFF", "#14132E"],
  "--indigo-soft": ["#EEEEFA", "#24234A"],
  "--indigo-text": ["#312E81", "#B7B5FA"],
  "--marigold": ["#F5A20B", "#F5A20B"],
  "--marigold-soft": ["#FFF3D6", "#3A2A08"],
  "--marigold-ink": ["#8A4B00", "#F9C053"],
  "--green": ["#156F45", "#5BC98D"],
  "--green-soft": ["#E4F3EA", "#12301F"],
  "--red": ["#B42318", "#F0867B"],
}

/** v1's `--ready-*` steps become marigold in v2, whichever steps v1 declares. */
const READY_V2: Record<string, string> = {
  "50": "#FFF3D6", "100": "#FFF3D6",
  "200": "#F9C053", "300": "#F9C053", "400": "#F9C053",
  "500": "#F5A20B",
  "600": "#8A4B00", "700": "#8A4B00", "800": "#8A4B00",
  "900": "#3A2A08", "950": "#3A2A08",
}

describe("v2 colour tokens", () => {
  it("come after the v1 blocks, which still parse first", () => {
    const v1Dark = css.indexOf(".dark {")
    expect(root.get("--ai-start")).toBe("#007A3F")
    expect(css.indexOf('html[data-ui="v2"], [data-ui="v2"] {')).toBeGreaterThan(v1Dark)
    expect(css.indexOf('html.dark[data-ui="v2"], .dark [data-ui="v2"] {')).toBeGreaterThan(v1Dark)
    expect(css.indexOf('html[data-ui="v2"], [data-ui="v2"] {')).toBeGreaterThan(css.indexOf("@theme inline {"))
  })

  it("every MASTER colour holds its exact light and dark value", () => {
    for (const [name, [light, darkValue]] of Object.entries(MASTER)) {
      expect(v2Light.get(name), name).toBe(light)
      expect(v2Dark.get(name), `${name} (dark)`).toBe(darkValue)
    }
  })

  it("the ready steps v1 declares are marigold in both themes", () => {
    const steps = [...root.keys()].filter((name) => /^--ready-\d+$/.test(name))
    expect(steps.length).toBeGreaterThan(0)
    for (const name of steps) {
      const hex = READY_V2[name.replace("--ready-", "")]
      expect(hex, `${name} has no v2 value`).toBeDefined()
      expect(v2Light.get(name), name).toBe(hex)
      expect(v2Dark.get(name), `${name} (dark)`).toBe(hex)
    }
  })

  it("shadcn tokens follow the MASTER names, once, in the light rule", () => {
    expect(v2Light.get("--background")).toBe("var(--bg)")
    expect(v2Light.get("--primary")).toBe("var(--indigo)")
    expect(v2Light.get("--border")).toBe("#E2E2EE")
    expect(v2Light.get("--ai-start")).toBe("var(--indigo)")
    expect(v2Light.get("--ai-end")).toBe("var(--indigo)")
    expect(v2Dark.has("--background")).toBe(false)
  })

  it("the sans family is scope-able and v1 keeps Geist", () => {
    expect(root.get("--font-ui")).toBe("'Geist', 'Geist Fallback'")
    expect(theme.get("--font-sans")).toBe("var(--font-ui)")
    expect(v2Light.get("--font-ui")).toContain("var(--font-jakarta)")
    expect(theme.get("--font-scout")).toBe("var(--font-lora), Georgia, serif")
  })

  it("every v2 colour is exposed to Tailwind", () => {
    for (const name of ["surface", "surface-2", "border-strong", "ink", "ink-2", "ink-3", "indigo", "on-indigo",
      "indigo-soft", "indigo-text", "marigold", "marigold-soft", "marigold-ink", "green", "green-soft", "red"]) {
      expect(theme.get(`--color-${name}`), name).toBe(`var(--${name})`)
    }
  })
})
