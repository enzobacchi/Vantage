import { expect, test, type Browser, type TestInfo } from "@playwright/test"

import { sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Counts React hydration warnings in the signed-in frame. Opt-in, from `frontend/`
 * (against the dev server, like every suite here):
 *
 *   HYDRATION=1 npx playwright test e2e/hydration-ids     # LOADS=30 per address unless set
 *
 * What it guards (CLAUDE.md → App shell, `LayoutRoot`): when the code for the client
 * component a layout returns reaches the browser a moment after React has started, the
 * React bundled with Next 16.0 re-runs that component and forgets its place among its
 * siblings. Every generated id below it (Radix menus, dialogs, collapsibles) then differs
 * from the server's: "A tree hydrated but some attributes of the server rendered HTML
 * didn't match the client properties".
 *
 * It is a race, so each address is loaded many times, in two ways: as it comes (script
 * files cached after the first load, as in a real session) and with the layout's own
 * script file held back for a moment, which is what makes the race likely (about one
 * load in six without `LayoutRoot`). Slowing the whole browser down hides it.
 */
test.skip(!process.env.HYDRATION, "opt-in: set HYDRATION=1")

const LOADS = Number(process.env.LOADS ?? 30)
const HOLD_MS = 600
const CHUNKS = /\/_next\/static\/chunks\//
// The dev bundler names a layout's script file after its path: the one frame is
// `…_app_(app)_layout_tsx_….js` and Settings' heading `…_app_(app)_settings_layout_tsx_….js`
// (the brackets may arrive URL-encoded).
const LAYOUT_CHUNK = /_app_(\(app\)|%28app%29)_(settings_)?layout_tsx_/

const addresses: [name: string, path: string, width: number][] = [
  ["home", "/dashboard", 1440],
  ["giving", "/dashboard?view=donations", 1440],
  ["donors", "/dashboard?view=donor-crm", 1440],
  ["donors at 768px", "/dashboard?view=donor-crm", 768],
  ["settings", "/settings?tab=team", 1440],
  ["connections", "/settings?tab=integrations", 1440],
  // Phone width: in v2 the bottom bar is on the page and the sidebar leaves it after hydration.
  ["home at 390px", "/dashboard", 390],
  ["settings at 390px", "/settings?tab=team", 390],
  // A page of its own under the dashboard layout (not a view of /dashboard).
  ["mailings", "/dashboard/mailings", 1440],
]

/** Loads `path` LOADS times in one browser context and returns the hydration messages of each load that had any. */
async function hydrationWarnings(
  browser: Browser,
  testInfo: TestInfo,
  { path, width, holdLayoutCode }: { path: string; width: number; holdLayoutCode: boolean }
): Promise<string[]> {
  const context = await browser.newContext({
    storageState: "e2e/.auth/owner.json",
    viewport: { width, height: 900 },
    baseURL: testInfo.project.use.baseURL,
  })
  const warned: string[] = []
  let held = 0
  for (let i = 0; i < LOADS; i++) {
    const page = await context.newPage()
    const seen: string[] = []
    page.on("console", (m) => {
      if (m.type() === "error" && /hydrat/i.test(m.text())) seen.push(m.text())
    })
    page.on("pageerror", (e) => {
      if (/hydrat/i.test(e.message)) seen.push(e.message)
    })
    if (holdLayoutCode) {
      await page.route(CHUNKS, async (route) => {
        if (LAYOUT_CHUNK.test(route.request().url())) {
          held++
          await new Promise((done) => setTimeout(done, HOLD_MS))
        }
        await route.continue()
      })
    }
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    await page.waitForTimeout(300)
    if (seen.length > 0) warned.push(seen.join("\n"))
    await page.close()
  }
  await context.close()
  if (holdLayoutCode) {
    expect(held, "no layout script file was held back: has the dev bundler's file naming changed?").toBeGreaterThan(0)
  }
  if (warned.length > 0) await testInfo.attach("first hydration warning", { body: warned[0], contentType: "text/plain" })
  return warned
}

let orgId = ""
test.beforeAll(async () => {
  orgId = await sampleOrgId()
})
test.afterAll(async () => {
  await setFeature(orgId, "experience_v2", false)
})

for (const frame of ["v1", "v2"] as const) {
  test.describe(`${frame} frame`, () => {
    test.beforeAll(async () => {
      await setFeature(orgId, "experience_v2", frame === "v2")
    })
    for (const [name, path, width] of addresses) {
      for (const holdLayoutCode of [false, true]) {
        const how = holdLayoutCode ? "layout code arriving late" : "as it comes"
        test(`${name}, ${how}: no hydration warning in ${LOADS} loads`, async ({ browser }, testInfo) => {
          test.setTimeout(LOADS * 20_000)
          const warned = await hydrationWarnings(browser, testInfo, { path, width, holdLayoutCode })
          expect(warned.length, `loads with a hydration warning, of ${LOADS}`).toBe(0)
        })
      }
    }
  })
}
