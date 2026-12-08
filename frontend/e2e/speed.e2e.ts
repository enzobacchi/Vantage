import { mkdirSync, writeFileSync } from "node:fs"

import { test, type Browser, type BrowserContext, type Page } from "@playwright/test"

import { BASE_URL, SAMPLE_ORG_NAME } from "./env"
import { admin, main, sampleOrgId, setFeature, setup } from "./v2-helpers"

/**
 * How long every v2 screen takes to show its content, for a before and after of speed work.
 * It checks nothing about what a screen says; it only times it. Opt-in, local stack only:
 *
 *   SPEED=1 SPEED_LABEL=before npx playwright test e2e/speed
 *
 * Run it against a PRODUCTION build (`next build`, then `next start`), never `next dev`, whose
 * compile-on-demand times say nothing about the real app. Build with NEXT_PUBLIC_SUPABASE_URL
 * pointing at scripts/speed/db-delay-proxy.mjs, which holds each database request for a set
 * time (a local database answers in about a millisecond; the real one is a country away) and
 * counts them. Each hold in SPEED_DELAYS (default "0,70", in milliseconds) is one pass.
 * Without the proxy there is one pass and no database counts.
 *
 * For each screen, the middle value of RUNS (default 3) tries of:
 *   - first load: the address opened in a brand-new browser (nothing cached)
 *   - menu click: opened from another screen the way a person would
 *   - back again: the same click after going back (is anything remembered?)
 * "shown" is when the screen's own content is on the page with no loading placeholder left;
 * "settled" is when the last request it started has finished.
 *
 * Results are printed and saved to e2e/.speed/<label>.json (git-ignored). It adds no data. It
 * switches the sample organisation's four features on and puts them back as they were, with
 * `experience_v2` off, so run it on its own.
 */
test.skip(!process.env.SPEED, "opt-in: set SPEED=1")
test.describe.configure({ mode: "serial" })

const LABEL = process.env.SPEED_LABEL || "run"
const RUNS = Math.max(1, Number(process.env.RUNS ?? 3))
const DELAYS = (process.env.SPEED_DELAYS ?? "0,70").split(",").map((d) => Number(d.trim()))
const PROXY = process.env.SPEED_DB_PROXY ?? "http://127.0.0.1:55399"
const ONLY = process.env.SPEED_ONLY?.split(",").map((k) => k.trim())
const OUT_DIR = "e2e/.speed"
const FEATURES = ["experience_v2", "touchpoint_meter", "quick_log", "giving_pacing"] as const
const SHOWN_TIMEOUT = 90_000
const QUIET_MS = 500
const QUIET_CAP = 30_000

type ScreenKey =
  | "home" | "donors" | "profile" | "map" | "tasks" | "major-gifts"
  | "giving" | "trends" | "campaigns" | "mailings" | "reports" | "connections"

type Screen = {
  key: ScreenKey
  name: string
  path: () => string
  /** The screen's root; its loading placeholder carries the same id with aria-busy="true". */
  root: string
  /** Something inside the root that only exists once real data is on the page. */
  content?: string
  /** The screen the click starts from. */
  from: ScreenKey
  /** Anything to do on the starting screen before the timed click (not timed). */
  prepare?: (page: Page) => Promise<void>
  /** The timed click. */
  click: (page: Page) => Promise<void>
  /** False where "going back" does not lead to the starting screen (a tab inside a screen). */
  back?: boolean
}

let orgId = ""
let donorId = ""

const mainLink = (label: string) => (page: Page) => main(page).getByRole("link", { name: label, exact: true }).click()

const SCREENS: Screen[] = [
  { key: "home", name: "Home", path: () => "/dashboard", root: "home-v2", content: '[data-testid="home-headline"]', from: "donors", click: mainLink("Home") },
  { key: "donors", name: "Donors list", path: () => "/dashboard?view=donor-crm", root: "donors-v2", content: '[data-testid="donor-row"]', from: "home", click: mainLink("Donors") },
  {
    key: "profile", name: "Donor profile", path: () => `/dashboard/donors/${donorId}`, root: "profile-v2", content: '[data-testid="timeline"]', from: "donors",
    prepare: async (page) => {
      await page.getByTestId("donor-row").first().getByTestId("row-name").click()
      await page.getByTestId("donor-preview").getByTestId("preview-open").waitFor()
    },
    click: (page) => page.getByTestId("donor-preview").getByTestId("preview-open").click(),
  },
  { key: "map", name: "Donors map", path: () => "/dashboard?view=donor-map", root: "donor-map-v2", from: "donors", click: (page) => page.getByTestId("view-toggle-map").first().click() },
  { key: "tasks", name: "Tasks", path: () => "/dashboard?view=tasks", root: "tasks-v2", from: "home", click: mainLink("Tasks") },
  { key: "major-gifts", name: "Major gifts", path: () => "/dashboard/pipeline", root: "major-gifts", from: "home", click: mainLink("Major gifts") },
  { key: "giving", name: "Giving, all gifts", path: () => "/dashboard?view=donations", root: "giving-v2", from: "home", click: mainLink("Giving") },
  {
    key: "trends", name: "Giving, trends", path: () => "/dashboard?view=donations&tab=trends", root: "giving-v2", content: '[data-testid="trends"]', from: "giving",
    click: (page) => page.getByRole("tab", { name: "Trends" }).click(), back: false,
  },
  { key: "campaigns", name: "Campaigns", path: () => "/dashboard/campaigns", root: "campaigns-v2", from: "home", click: mainLink("Campaigns") },
  { key: "mailings", name: "Mailings", path: () => "/dashboard/mailings", root: "mailings-v2", from: "home", click: mainLink("Mailings") },
  { key: "reports", name: "Reports", path: () => "/dashboard?view=saved-reports", root: "reports-v2", from: "home", click: mainLink("Reports") },
  {
    key: "connections", name: "Connections", path: () => "/settings?tab=integrations", root: "connections-v2", from: "home",
    click: (page) => setup(page).getByRole("link", { name: "Connections", exact: true }).click(),
  },
]

const screenOf = (key: ScreenKey) => SCREENS.find((s) => s.key === key) as Screen
const chosen = () => SCREENS.filter((s) => !ONLY || ONLY.includes(s.key))

// ---------------------------------------------------------------------------------------------
// The database proxy (hold time and request counts). Optional.
// ---------------------------------------------------------------------------------------------

type DbCounts = { server: { auth: number; data: number; other: number }; browser: number }

async function proxyGet(path: string): Promise<(DbCounts & { delayMs: number }) | null> {
  try {
    const res = await fetch(`${PROXY}${path}`)
    return res.ok ? ((await res.json()) as DbCounts & { delayMs: number }) : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------
// One timed action
// ---------------------------------------------------------------------------------------------

type Sample = {
  shown: number
  settled: number
  requests: number
  actions: number
  api: number
  dbAuth: number | null
  dbData: number | null
  dbBrowser: number | null
  jsKb?: number
}

/** Counts the page's requests and knows when they have all finished. */
function watch(page: Page) {
  let inflight = 0
  let lastDone = Date.now()
  const counts = { requests: 0, actions: 0, api: 0 }
  const onRequest = (request: { url(): string; method(): string; headers(): Record<string, string> }) => {
    const url = request.url()
    if (!url.startsWith("http")) return
    inflight += 1
    counts.requests += 1
    if (request.method() === "POST" && request.headers()["next-action"]) counts.actions += 1
    else if (new URL(url).pathname.startsWith("/api/")) counts.api += 1
  }
  const onDone = (request: { url(): string }) => {
    if (!request.url().startsWith("http")) return
    inflight = Math.max(0, inflight - 1)
    lastDone = Date.now()
  }
  page.on("request", onRequest)
  page.on("requestfinished", onDone)
  page.on("requestfailed", onDone)
  return {
    counts,
    /** Waits until nothing has been in flight for QUIET_MS; answers when the last request finished. */
    async quiet(): Promise<number> {
      const cap = Date.now() + QUIET_CAP
      while (Date.now() < cap) {
        if (inflight === 0 && Date.now() - lastDone >= QUIET_MS) break
        await new Promise((r) => setTimeout(r, 50))
      }
      page.off("request", onRequest)
      page.off("requestfinished", onDone)
      page.off("requestfailed", onDone)
      return lastDone
    },
  }
}

/** True in the page once the screen's root is visible with no loading placeholder left in it. */
function shownInPage({ root, content }: { root: string; content: string | null }): boolean {
  const visible = (el: Element) => (el as HTMLElement).getClientRects().length > 0
  const roots = [...document.querySelectorAll(`[data-testid="${root}"]`)].filter(visible)
  if (roots.length === 0) return false
  for (const el of roots) {
    if (el.getAttribute("aria-busy") === "true") return false
    if ([...el.querySelectorAll('[aria-busy="true"]')].some(visible)) return false
  }
  if (!content) return true
  return roots.some((el) => [...el.querySelectorAll(content)].some(visible))
}

async function waitShown(page: Page, screen: Screen) {
  await page.waitForFunction(shownInPage, { root: screen.root, content: screen.content ?? null }, { timeout: SHOWN_TIMEOUT, polling: "raf" })
}

async function timed(page: Page, screen: Screen, act: () => Promise<unknown>, withDb: boolean): Promise<Sample> {
  if (withDb) await proxyGet("/__speed/reset")
  const net = watch(page)
  const start = Date.now()
  await act()
  await waitShown(page, screen)
  const shown = Date.now() - start
  const settled = Math.max(shown, (await net.quiet()) - start)
  const db = withDb ? await proxyGet("/__speed/stats") : null
  return {
    shown,
    settled,
    ...net.counts,
    dbAuth: db ? db.server.auth : null,
    dbData: db ? db.server.data + db.server.other : null,
    dbBrowser: db ? db.browser : null,
  }
}

/** Opens a screen and waits until it is shown and quiet, without timing anything. */
async function open(page: Page, screen: Screen) {
  const net = watch(page)
  await page.goto(screen.path(), { waitUntil: "commit" })
  await waitShown(page, screen)
  await net.quiet()
}

async function newContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({
    baseURL: BASE_URL,
    storageState: "e2e/.auth/owner.json",
    viewport: { width: 1440, height: 900 },
    // A production build's Content-Security-Policy allows the real database's address, not a
    // local one. Lifting it here lets the frame's own sign-in check run as it does when hosted.
    bypassCSP: true,
  })
  await context.addInitScript(() => window.localStorage.setItem("theme", "light"))
  return context
}

// ---------------------------------------------------------------------------------------------
// The passes
// ---------------------------------------------------------------------------------------------

type Kind = "first" | "click" | "back"
type Row = { screen: ScreenKey; name: string; kind: Kind; samples: Sample[] }
type Pass = { delayMs: number | null; rows: Row[] }

const passes: Pass[] = []
const before = new Map<string, boolean>()

const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const middleOf = (samples: Sample[], pick: (s: Sample) => number | null | undefined) => {
  const values = samples.map(pick).filter((v): v is number => typeof v === "number")
  return values.length ? middle(values) : null
}

function summary(row: Row) {
  const m = (pick: (s: Sample) => number | null | undefined) => middleOf(row.samples, pick)
  return {
    screen: row.name,
    kind: row.kind,
    shown: m((s) => s.shown),
    settled: m((s) => s.settled),
    requests: m((s) => s.requests),
    actions: m((s) => s.actions),
    api: m((s) => s.api),
    dbAuth: m((s) => s.dbAuth),
    dbData: m((s) => s.dbData),
    dbBrowser: m((s) => s.dbBrowser),
    jsKb: m((s) => s.jsKb),
  }
}

function printPass(pass: Pass) {
  const hold = pass.delayMs === null ? "no proxy" : `${pass.delayMs} ms held per database request`
  const lines = [`\nSpeed "${LABEL}" · ${SAMPLE_ORG_NAME} · middle of ${RUNS} · ${hold}`]
  const cell = (v: number | null | undefined, width: number) => String(v ?? "-").padStart(width)
  for (const kind of ["first", "click", "back"] as const) {
    const rows = pass.rows.filter((r) => r.kind === kind)
    if (!rows.length) continue
    const title = kind === "first" ? "First load" : kind === "click" ? "Menu click" : "Back again"
    lines.push(`\n${title.padEnd(20)} shown ms  settled ms  requests  actions  api  db sign-in  db data  js KB`)
    for (const row of rows) {
      const s = summary(row)
      lines.push(
        `${row.name.padEnd(20)}${cell(s.shown, 9)}${cell(s.settled, 12)}${cell(s.requests, 10)}${cell(s.actions, 9)}${cell(s.api, 5)}${cell(s.dbAuth, 12)}${cell(s.dbData, 9)}${cell(s.jsKb, 7)}`
      )
    }
  }
  console.log(lines.join("\n"))
}

async function runPass(browser: Browser, delayMs: number | null) {
  const withDb = delayMs !== null
  if (withDb) await proxyGet(`/__speed/delay?ms=${delayMs}`)
  const pass: Pass = { delayMs, rows: [] }
  passes.push(pass)

  // Warm the server once per screen, so the first timed try is not the one that pays for start-up.
  const warm = await newContext(browser)
  const warmPage = await warm.newPage()
  for (const screen of chosen()) await open(warmPage, screen)
  await warm.close()

  for (const screen of chosen()) {
    const first: Row = { screen: screen.key, name: screen.name, kind: "first", samples: [] }
    const click: Row = { screen: screen.key, name: screen.name, kind: "click", samples: [] }
    const back: Row = { screen: screen.key, name: screen.name, kind: "back", samples: [] }

    for (let run = 0; run < RUNS; run += 1) {
      // First load: a brand-new browser each time, so nothing is cached.
      const cold = await newContext(browser)
      const coldPage = await cold.newPage()
      const sample = await timed(coldPage, screen, () => coldPage.goto(screen.path(), { waitUntil: "commit" }), withDb)
      sample.jsKb = await coldPage.evaluate(() => {
        const scripts = (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).filter(
          (e) => e.name.includes("/_next/static/") && e.name.split("?")[0].endsWith(".js")
        )
        return Math.round(scripts.reduce((sum, e) => sum + e.transferSize, 0) / 1024)
      })
      first.samples.push(sample)
      await cold.close()

      // Menu click, then the same click again after going back.
      const context = await newContext(browser)
      const page = await context.newPage()
      const from = screenOf(screen.from)
      await open(page, from)
      await screen.prepare?.(page)
      click.samples.push(await timed(page, screen, () => screen.click(page), withDb))
      if (screen.back !== false) {
        const net = watch(page)
        await page.goBack({ waitUntil: "commit" })
        await waitShown(page, from)
        await net.quiet()
        await screen.prepare?.(page)
        back.samples.push(await timed(page, screen, () => screen.click(page), withDb))
      }
      await context.close()
    }

    pass.rows.push(first, click)
    if (back.samples.length) pass.rows.push(back)
    const s = summary(first)
    console.log(`  ${screen.name}: first load shown ${s.shown} ms, click ${summary(click).shown} ms`)
  }
  printPass(pass)
}

test.beforeAll(async () => {
  orgId = await sampleOrgId()
  const { data: rows } = await admin.from("org_features").select("feature_key, enabled").eq("org_id", orgId)
  for (const key of FEATURES) before.set(key, rows?.find((r) => r.feature_key === key)?.enabled === true)
  before.set("experience_v2", false) // every other suite expects it off
  for (const key of FEATURES) await setFeature(orgId, key, true)

  // The person with the most giving: the heaviest profile to load.
  const { data: donor, error } = await admin
    .from("donors")
    .select("id")
    .eq("org_id", orgId)
    .order("total_lifetime_value", { ascending: false, nullsFirst: false })
    .limit(1)
    .single()
  if (error || !donor) throw new Error(`No donor in "${SAMPLE_ORG_NAME}": ${error?.message ?? "none"}`)
  donorId = donor.id as string
})

test.afterAll(async () => {
  await proxyGet("/__speed/delay?ms=0")
  if (orgId) for (const key of FEATURES) await setFeature(orgId, key, before.get(key) ?? false)
  if (!passes.length) return
  mkdirSync(OUT_DIR, { recursive: true })
  const file = `${OUT_DIR}/${LABEL}.json`
  writeFileSync(
    file,
    JSON.stringify(
      {
        label: LABEL,
        at: new Date().toISOString(),
        baseUrl: BASE_URL,
        organisation: SAMPLE_ORG_NAME,
        runs: RUNS,
        passes: passes.map((p) => ({ delayMs: p.delayMs, summary: p.rows.map(summary), rows: p.rows })),
      },
      null,
      2
    )
  )
  console.log(`\nSaved to ${file}`)
})

test("time every v2 screen", async ({ browser }) => {
  test.setTimeout(90 * 60_000)
  const proxy = await proxyGet("/__speed/stats")
  if (!proxy) {
    console.log(`No database proxy at ${PROXY}: one pass, no database counts.`)
    await runPass(browser, null)
    return
  }
  for (const delayMs of DELAYS) await runPass(browser, delayMs)
})
