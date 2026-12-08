/*
 * Production timing for the v2 screens (speed release 2). Reads only; changes nothing.
 *
 * How it was used on 2026-12-07 (docs/perf-baseline-2026-12-v2.md → "Production"): signed in
 * to app.vantagedonorai.com as a member of an organisation with experience_v2 on, paste this
 * whole file into the browser's console (or run it with the app's browser-pane tools), then:
 *
 *   await vantageSpeed.firstLoad("home")   // right after loading the screen's address
 *   await vantageSpeed.click("major-gifts") // from any signed-in v2 screen
 *
 * firstLoad reports when the screen showed its content, counted from the start of the page
 * load, so run it as soon as the page has loaded (a screen already showing is reported as
 * "already shown"). click times a menu click. Both list the page's requests with their start
 * and end in milliseconds; a run of same-address POSTs is the server actions, which the
 * browser sends one at a time.
 *
 * It marks the once-per-session QuickBooks auto-sync as done first, so a timing visit never
 * starts a sync. Paste it before the first page of a session loads its frame to be sure.
 */
;(() => {
  try {
    sessionStorage.setItem("qb_auto_sync_done", "1")
  } catch {
    /* private window: nothing to do */
  }

  // The same screens and "shown" rule as e2e/speed.e2e.ts.
  const SCREENS = {
    home: { path: "/dashboard", menu: "Home", root: "home-v2", content: '[data-testid="home-headline"]' },
    donors: { path: "/dashboard?view=donor-crm", menu: "Donors", root: "donors-v2", content: '[data-testid="donor-row"]' },
    map: { path: "/dashboard?view=donor-map", root: "donor-map-v2" },
    tasks: { path: "/dashboard?view=tasks", menu: "Tasks", root: "tasks-v2" },
    "major-gifts": { path: "/dashboard/pipeline", menu: "Major gifts", root: "major-gifts" },
    giving: { path: "/dashboard?view=donations", menu: "Giving", root: "giving-v2" },
    trends: { path: "/dashboard?view=donations&tab=trends", root: "giving-v2", content: '[data-testid="trends"]' },
    campaigns: { path: "/dashboard/campaigns", menu: "Campaigns", root: "campaigns-v2" },
    mailings: { path: "/dashboard/mailings", menu: "Mailings", root: "mailings-v2" },
    reports: { path: "/dashboard?view=saved-reports", menu: "Reports", root: "reports-v2" },
    connections: { path: "/settings?tab=integrations", menu: "Connections", root: "connections-v2" },
    profile: { root: "profile-v2", content: '[data-testid="timeline"]' },
  }

  const visible = (el) => el.getClientRects().length > 0
  const shown = ({ root, content }) => {
    const roots = [...document.querySelectorAll(`[data-testid="${root}"]`)].filter(visible)
    if (roots.length === 0) return false
    for (const el of roots) {
      if (el.getAttribute("aria-busy") === "true") return false
      if ([...el.querySelectorAll('[aria-busy="true"]')].some(visible)) return false
    }
    if (!content) return true
    return roots.some((el) => [...el.querySelectorAll(content)].some(visible))
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const waitShown = async (screen, since, limitMs = 60_000) => {
    while (!shown(screen) && performance.now() - since < limitMs) await sleep(20)
    return shown(screen)
  }
  const requests = (fromIndex, origin) =>
    performance
      .getEntriesByType("resource")
      .slice(fromIndex)
      .filter((r) => r.initiatorType === "fetch")
      .map((r) => ({
        url: r.name.replace(location.origin, "").replace(/^https:\/\/[a-z0-9]+\.supabase\.co/, "supabase").slice(0, 60),
        start: Math.round(r.startTime - origin),
        end: Math.round(r.responseEnd - origin),
      }))

  async function firstLoad(key) {
    const screen = SCREENS[key]
    if (!screen) throw new Error(`Unknown screen ${key}; one of ${Object.keys(SCREENS).join(", ")}`)
    const already = shown(screen)
    const ok = already || (await waitShown(screen, 0))
    const shownAt = Math.round(performance.now())
    await sleep(2000)
    const nav = performance.getEntriesByType("navigation")[0]
    return {
      screen: key,
      shown: ok ? (already ? `already shown by ${shownAt} ms` : `${shownAt} ms`) : "not shown within 60 s",
      htmlDone: Math.round(nav.responseEnd),
      requests: requests(0, 0),
    }
  }

  async function click(key) {
    const screen = SCREENS[key]
    if (!screen?.menu) throw new Error(`No menu item for ${key}`)
    const link = [...document.querySelectorAll("nav a, aside a")].find((a) => a.textContent.trim() === screen.menu)
    if (!link) throw new Error(`Menu item "${screen.menu}" not found on this page`)
    const before = performance.getEntriesByType("resource").length
    const start = performance.now()
    link.click()
    await sleep(30)
    const ok = await waitShown(screen, start, 30_000)
    const ms = Math.round(performance.now() - start)
    await sleep(1500)
    return { screen: key, shown: ok ? `${ms} ms` : "not shown within 30 s", requests: requests(before, start) }
  }

  window.vantageSpeed = { SCREENS, firstLoad, click }
  return "vantageSpeed ready: firstLoad(key), click(key)"
})()
