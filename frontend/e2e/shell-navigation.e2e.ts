import { expect, test, type Locator, type Page } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"
import { SAMPLE_ORG_NAME } from "./env"

/**
 * The frame around every screen: sidebar, header, the two account menus, the
 * search box (Cmd+K) and the windows they open. Every destination is clicked and
 * checked, from the main dashboard and from screens that are not it, because
 * navigation that only worked on `/dashboard` was a real bug.
 *
 * Nothing here writes data: the feedback send and the log-out request are
 * answered by the test, so no email goes out and the shared session stays valid.
 */

const DONOR = "Vanessa Sorensen"
let donorId = ""

test.beforeAll(async () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://unset"
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Local Supabase stack only")
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY ?? "", { auth: { persistSession: false } })
  const { data: org } = await admin.from("organizations").select("id").eq("name", SAMPLE_ORG_NAME).single()
  if (!org) throw new Error("Sample org not seeded")
  const { data: donor } = await admin
    .from("donors")
    .select("id")
    .eq("org_id", org.id)
    .eq("display_name", DONOR)
    .order("total_lifetime_value", { ascending: false })
    .limit(1)
    .single()
  if (!donor) throw new Error("Sample donor not found")
  donorId = donor.id
})

const sidebar = (page: Page) => page.locator('[data-slot="sidebar-container"]')
const header = (page: Page) => page.locator('header:has([data-slot="sidebar-trigger"])')
// Found by its input: the box's title sits outside the dialog, so its accessible name comes and goes.
const SEARCH_PLACEHOLDER = "Type a command or search donors..."
const searchBox = (page: Page) => page.getByRole("dialog").filter({ has: page.getByPlaceholder(SEARCH_PLACEHOLDER) })
const scout = (page: Page) => page.getByRole("dialog", { name: "Scout, the Vantage Agent" })

/**
 * Opens a page and waits until it has finished loading, as a person would have.
 * Measured on this app: a router navigation asked for in the first 0.2 s after a
 * page comes alive is dropped by Next.js about one time in twelve (no history
 * entry is ever written). Nobody can open the search box and choose an entry that
 * fast; a test can, so the search-box tests start from a loaded page.
 */
async function loaded(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState("networkidle")
}

async function openSearchBox(page: Page) {
  // By the header's button, which only ever opens it. (Cmd+K opens and closes, so retrying it
  // while the page is still waking up can shut the box again; the shortcut has its own test.)
  const button = header(page).getByRole("button", { name: /Search/ })
  await expect(async () => {
    if (!(await searchBox(page).isVisible())) await button.click()
    await expect(searchBox(page)).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

/* ───────── Sidebar ───────── */

const SIDEBAR_LINKS: { name: string; group?: string; path: string; heading?: string }[] = [
  { name: "Dashboard", path: "/dashboard", heading: "Dashboard" },
  { name: "All Donors", group: "Donor CRM", path: "/dashboard?view=donor-crm", heading: "Donor CRM" },
  { name: "Tasks", group: "Donor CRM", path: "/dashboard?view=tasks", heading: "Tasks" },
  { name: "Donor Map", path: "/dashboard?view=donor-map", heading: "Donor Map" },
  { name: "View Donations", group: "Donations", path: "/dashboard?view=donations", heading: "Donations" },
  { name: "Log Donation", group: "Donations", path: "/dashboard/donations/entry" },
  { name: "Pipeline", path: "/dashboard/pipeline", heading: "Pipeline" },
  { name: "Saved Reports", path: "/dashboard?view=saved-reports", heading: "Reports" },
]

async function sidebarLink(page: Page, name: string, group?: string): Promise<Locator> {
  const link = sidebar(page).getByRole("link", { name, exact: true })
  if (group && !(await link.isVisible())) {
    await sidebar(page).getByRole("button", { name: group, exact: true }).click()
  }
  await expect(link).toBeVisible()
  return link
}

for (const start of ["/dashboard/pipeline", "/settings?tab=team"]) {
  test(`sidebar: every link goes to its screen and lights up, starting from ${start}`, async ({ page }) => {
    test.setTimeout(180_000)
    for (const { name, group, path, heading } of SIDEBAR_LINKS) {
      // Pipeline itself is checked from the dashboard, so the click always changes the screen.
      await page.goto(path === start ? "/dashboard" : start)
      const link = await sidebarLink(page, name, group)
      await link.click()
      await expect.soft(page, name).toHaveURL(path)
      await expect.soft(sidebar(page).getByRole("link", { name, exact: true }), name).toHaveAttribute("data-active", "true")
      if (heading) await expect.soft(page.getByRole("heading", { name: heading, level: 1 }), name).toBeVisible()
    }
  })
}

test("sidebar: organisation name goes Home, Settings opens settings, Scout opens the chat window", async ({ page }) => {
  await page.goto("/dashboard/pipeline")
  await sidebar(page).getByRole("link", { name: SAMPLE_ORG_NAME }).click()
  await expect(page).toHaveURL("/dashboard")

  await sidebar(page).getByRole("link", { name: "Settings", exact: true }).click()
  await expect(page).toHaveURL("/settings")
  await expect(page.getByRole("heading", { name: "Settings", level: 2 })).toBeVisible()

  await sidebar(page).getByRole("button", { name: "Scout", exact: true }).click()
  await expect(scout(page)).toBeVisible()
})

/* ───────── Header ───────── */

test("header: logo, search, Scout, Feedback and the theme switch", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  await page.goto("/dashboard/pipeline")
  await expect(header(page).getByText(SAMPLE_ORG_NAME)).toBeVisible()

  await header(page).getByRole("button", { name: /Search/ }).click()
  await expect(searchBox(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(searchBox(page)).toBeHidden()

  await header(page).getByRole("button", { name: /Ask Scout/ }).click()
  await expect(scout(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(scout(page)).toBeHidden()

  await header(page).getByRole("button", { name: "Feedback", exact: true }).click()
  await expect(page.getByRole("dialog", { name: "Help & Feedback" })).toBeVisible()
  await page.keyboard.press("Escape")

  await header(page).getByRole("button", { name: "Toggle theme" }).click()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await header(page).getByRole("button", { name: "Toggle theme" }).click()
  await expect(page.locator("html")).not.toHaveClass(/dark/)

  await header(page).getByRole("link", { name: "Vantage" }).click()
  await expect(page).toHaveURL("/dashboard")
})

/* ───────── Account menus (bottom-left in the sidebar, top-right in the header) ───────── */

type Where = "sidebar" | "header"

async function openAccountMenu(page: Page, where: Where) {
  const trigger =
    where === "sidebar"
      ? page.locator('[data-slot="sidebar-footer"]').getByRole("button")
      : header(page).getByRole("button").filter({ has: page.locator('[data-slot="avatar"]') })
  // The trigger is clickable before the menu's code has hydrated; retry until it opens.
  await expect(async () => {
    if (!(await page.getByRole("menu").isVisible())) await trigger.click()
    await expect(page.getByRole("menu")).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  return page.getByRole("menu")
}

for (const where of ["sidebar", "header"] as const) {
  test.describe(`${where} account menu`, () => {
    test("shows who is signed in; My Profile opens and cancels", async ({ page }) => {
      const email = process.env.SEED_OWNER_EMAIL ?? ""
      await page.goto("/dashboard")
      const menu = await openAccountMenu(page, where)
      await expect(menu.getByText(email)).toBeVisible()
      await expect(menu.getByRole("menuitem")).toHaveText(["My Profile", "Notifications", "Help & Feedback", "Log out"])

      await menu.getByRole("menuitem", { name: "My Profile" }).click()
      const profile = page.getByRole("dialog", { name: "Profile Settings" })
      await expect(profile).toBeVisible()
      await expect(profile.getByLabel("Full Name")).not.toHaveValue("")
      await expect(profile.getByLabel("Email")).toHaveValue(email)
      await expect(profile.getByLabel("Email")).toBeDisabled()
      await profile.getByRole("button", { name: "Cancel" }).click()
      await expect(profile).toBeHidden()
    })

    for (const start of ["/dashboard", "/dashboard/pipeline", "/settings?tab=team"]) {
      test(`Notifications opens the notification settings from ${start}`, async ({ page }) => {
        await page.goto(start)
        const menu = await openAccountMenu(page, where)
        await menu.getByRole("menuitem", { name: "Notifications" }).click()
        await expect(page).toHaveURL("/settings?tab=notifications")
        await expect(page.getByText("Notification Preferences")).toBeVisible()
      })
    }

    test("Help & Feedback opens the window and sends", async ({ page }) => {
      let sent: unknown = null
      await page.route("**/api/feedback", async (route) => {
        sent = route.request().postDataJSON()
        await route.fulfill({ json: { ok: true } })
      })
      await page.goto("/dashboard/pipeline")
      const menu = await openAccountMenu(page, where)
      await menu.getByRole("menuitem", { name: "Help & Feedback" }).click()
      const dialog = page.getByRole("dialog", { name: "Help & Feedback" })
      await expect(dialog).toBeVisible()
      await dialog.getByLabel("Message").fill("Browser test: please ignore")
      await dialog.getByRole("button", { name: "Submit" }).click()
      await expect(page.getByText("Thanks for your feedback!")).toBeVisible()
      await expect(dialog).toBeHidden()
      expect(sent).toEqual({ type: "general", message: "Browser test: please ignore" })
    })
  })
}

/* ───────── Search box (Cmd+K) ───────── */

const SEARCH_ENTRIES: [name: string, path: string][] = [
  ["Dashboard", "/dashboard"],
  ["Donor CRM", "/dashboard?view=donor-crm"],
  ["Donor Map", "/dashboard?view=donor-map"],
  ["Route Planner", "/dashboard/routes"],
  ["Settings", "/settings"],
  ["Add New Donor", "/dashboard?view=donor-crm"],
]

const SEARCH_ORIGINS: [name: string, path: () => string][] = [
  ["the dashboard", () => "/dashboard?view=tasks"],
  ["Pipeline", () => "/dashboard/pipeline"],
  ["a donor's profile", () => `/dashboard/donors/${donorId}`],
  ["Log Donation", () => "/dashboard/donations/entry"],
  ["Settings", () => "/settings?tab=team"],
]

for (const [origin, originPath] of SEARCH_ORIGINS) {
  test(`search box: every entry goes where it says, from ${origin}`, async ({ page }) => {
    test.setTimeout(240_000)
    for (const [name, path] of SEARCH_ENTRIES) {
      await loaded(page, originPath())
      await openSearchBox(page)
      // Clicked at once, with no pause: a lookup that used to start on hover could swallow a fast click.
      await searchBox(page).getByRole("option", { name, exact: true }).click()
      await expect(searchBox(page)).toBeHidden()
      await expect.soft(page, name).toHaveURL(path, { timeout: 10_000 })
    }
  })

  test(`search box: typing a donor's name finds them and opens their side panel, from ${origin}`, async ({ page }) => {
    await loaded(page, originPath())
    await openSearchBox(page)
    const donorsGroup = searchBox(page).getByRole("group", { name: "Donors" })
    // Nothing is looked up until something is typed.
    await expect(donorsGroup).toHaveCount(0)
    await searchBox(page).getByPlaceholder(SEARCH_PLACEHOLDER).fill(DONOR)
    // The donors come first, above the menu entries, which stay where they were.
    const firstDonor = donorsGroup.getByRole("option", { name: new RegExp(DONOR) }).first()
    await expect(firstDonor).toBeVisible()
    await expect(searchBox(page).getByRole("option").first()).toHaveText(new RegExp(DONOR))
    await expect(searchBox(page).getByRole("option", { name: "Dashboard", exact: true })).toBeAttached()
    // Enter opens the first donor, not "Dashboard".
    await expect(firstDonor).toHaveAttribute("aria-selected", "true")
    await page.keyboard.press("Enter")
    await expect(page.getByRole("dialog", { name: DONOR })).toBeVisible()
    await expect(page).toHaveURL("/dashboard?view=donor-crm")
  })
}

test("search box: a donor row can be clicked, and same-named donors each get a row", async ({ page }) => {
  await loaded(page, "/dashboard/pipeline")
  await openSearchBox(page)
  await searchBox(page).getByPlaceholder(SEARCH_PLACEHOLDER).fill(DONOR)
  const rows = searchBox(page).getByRole("group", { name: "Donors" }).getByRole("option", { name: new RegExp(DONOR) })
  // The sample organisation has more than one donor with this name.
  await expect(rows.nth(1)).toBeVisible()
  await rows.nth(1).click()
  await expect(page.getByRole("dialog", { name: DONOR })).toBeVisible()
  await expect(page).toHaveURL("/dashboard?view=donor-crm")
})

test("search box: a name nobody has says so, and Enter waits for the answer", async ({ page }) => {
  await loaded(page, "/dashboard/pipeline")
  await openSearchBox(page)
  // Hold the lookup back, so Enter is pressed while it is still on its way.
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route("**/dashboard/pipeline", async (route) => {
    if (route.request().method() === "POST") await held
    await route.continue()
  })
  await searchBox(page).getByPlaceholder(SEARCH_PLACEHOLDER).fill("Zzyzx Nobody")
  await expect(searchBox(page).getByText("Searching…")).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(searchBox(page)).toBeVisible()
  await expect(page).toHaveURL("/dashboard/pipeline")
  release()
  await expect(searchBox(page).getByText("No donors found")).toBeVisible()
})

test("search box: a lookup that cannot reach the server says so, and typing again recovers", async ({ page }) => {
  await loaded(page, "/dashboard/pipeline")
  await openSearchBox(page)
  // Cut the connection for the lookup, as a dropped network or an expired session would.
  let broken = true
  await page.route("**/dashboard/pipeline", async (route) => {
    if (broken && route.request().method() === "POST") await route.abort("failed")
    else await route.continue()
  })
  const input = searchBox(page).getByPlaceholder(SEARCH_PLACEHOLDER)
  await input.fill(DONOR)
  // It must not sit on "Searching…" for good, and it must not claim nobody has that name.
  const failure = searchBox(page).getByText("Couldn't search donors. Press Enter to try again.")
  await expect(failure).toBeVisible()
  await expect(searchBox(page).getByText("Searching…")).toHaveCount(0)
  await expect(searchBox(page).getByText("No donors found")).toHaveCount(0)
  // Enter while it still cannot get through: it tries, fails again, and goes nowhere.
  await page.keyboard.press("Enter")
  await expect(failure).toBeVisible()
  await expect(searchBox(page)).toBeVisible()
  await expect(page).toHaveURL("/dashboard/pipeline")
  // Connection back: Enter looks the same text up again, and a second Enter opens the first donor.
  broken = false
  await page.keyboard.press("Enter")
  const firstDonor = searchBox(page).getByRole("group", { name: "Donors" }).getByRole("option", { name: new RegExp(DONOR) }).first()
  await expect(firstDonor).toHaveAttribute("aria-selected", "true")
  await expect(failure).toHaveCount(0)
  await page.keyboard.press("Enter")
  await expect(page.getByRole("dialog", { name: DONOR })).toBeVisible()
  await expect(page).toHaveURL("/dashboard?view=donor-crm")
})

test("search box: Cmd+K opens and closes it, and it opens empty each time", async ({ page }) => {
  await loaded(page, "/dashboard/pipeline")
  const input = searchBox(page).getByPlaceholder(SEARCH_PLACEHOLDER)
  await page.keyboard.press("ControlOrMeta+k")
  await expect(searchBox(page)).toBeVisible()
  await input.fill("van")
  await page.keyboard.press("ControlOrMeta+k")
  await expect(searchBox(page)).toBeHidden()
  await page.keyboard.press("ControlOrMeta+k")
  await expect(input).toHaveValue("")
  await input.fill("van")
  await page.keyboard.press("Escape")
  await expect(searchBox(page)).toBeHidden()
  await openSearchBox(page)
  await expect(input).toHaveValue("")
  await expect(searchBox(page).getByRole("group", { name: "Donors" })).toHaveCount(0)
})

test("a link that carries a donor opens their side panel once, then the address stays clean", async ({ page }) => {
  // Loaded cold, not arrived at from another screen.
  await loaded(page, `/dashboard?view=donor-crm&donorId=${donorId}`)
  const panel = page.getByRole("dialog", { name: DONOR })
  await expect(panel).toBeVisible()
  await expect(page).toHaveURL("/dashboard?view=donor-crm")
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  // Moving to another view must not bring the donor back into the address or reopen the panel.
  await openSearchBox(page)
  await searchBox(page).getByRole("option", { name: "Donor Map", exact: true }).click()
  await expect(page).toHaveURL("/dashboard?view=donor-map")
  await expect(page.getByRole("heading", { name: "Donor Map", level: 1 })).toBeVisible()
  await expect(panel).toBeHidden()
})

test("a link that carries a donor: Back after moving on does not reload the page or reopen the panel", async ({ page }) => {
  await loaded(page, `/dashboard?view=donor-crm&donorId=${donorId}`)
  const panel = page.getByRole("dialog", { name: DONOR })
  await expect(panel).toBeVisible()
  await expect(page).toHaveURL("/dashboard?view=donor-crm")
  // The history entry must still be one the app's router recognises (it reloads the page for any other).
  expect(await page.evaluate(() => Boolean((window.history.state as { __NA?: boolean } | null)?.__NA))).toBe(true)
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  // A mark that a full page reload would wipe.
  await page.evaluate(() => {
    ;(window as unknown as { sameDocument?: boolean }).sameDocument = true
  })
  await (await sidebarLink(page, "Pipeline")).click()
  await expect(page).toHaveURL("/dashboard/pipeline")
  await expect(page.getByRole("heading", { name: "Pipeline", level: 1 })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL("/dashboard?view=donor-crm")
  await expect(page.getByRole("heading", { name: "Donor CRM", level: 1 })).toBeVisible()
  // Let the donor list arrive and settle first: a stale donor in the address would only reopen
  // the panel once the list is back on screen.
  await expect(page.getByRole("searchbox", { name: /Search donors/ })).toBeVisible()
  await page.waitForLoadState("networkidle")
  await expect(panel).toBeHidden()
  await expect(page).toHaveURL("/dashboard?view=donor-crm")
  expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument === true)).toBe(true)
})

test("search box: Chat with AI opens Scout", async ({ page }) => {
  await page.goto("/dashboard/pipeline")
  await openSearchBox(page)
  await searchBox(page).getByRole("option", { name: "Chat with AI", exact: true }).click()
  await expect(scout(page)).toBeVisible()
})

/* ───────── Screens that lean on the same navigation ───────── */

test("pipeline: a donor's name on a card opens their side panel", async ({ page }) => {
  await loaded(page, "/dashboard/pipeline")
  const card = page.locator('[data-slot="card"]').filter({ hasText: "2027 major gift" }).first()
  const nameButton = card.getByRole("button").first()
  const name = (await nameButton.innerText()).trim()
  await nameButton.click()
  await expect(page.getByRole("dialog", { name })).toBeVisible()
  await expect(page).toHaveURL("/dashboard?view=donor-crm")
})

const SETTINGS_TABS: [label: string, tab: string][] = [
  ["Organization", "organization"],
  ["Team", "team"],
  ["Billing", "billing"],
  ["Donation Options", "donation-options"],
  ["Custom Fields", "custom-fields"],
  ["Integrations", "integrations"],
  ["Email Templates", "email-templates"],
  ["Year-End Receipts", "year-end"],
  ["Notifications", "notifications"],
  ["API Keys", "api-keys"],
  ["Activity Log", "audit-log"],
  ["My Profile", "profile"],
]

test("settings: every tab in the settings menu opens", async ({ page }) => {
  // Tall enough that the floating chat bar does not sit over the last entries.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/settings")
  const nav = page.locator("aside nav")
  for (const [label, tab] of SETTINGS_TABS) {
    await nav.getByRole("button", { name: label, exact: true }).click()
    await expect.soft(page, label).toHaveURL(`/settings?tab=${tab}`)
  }
})

test("full-page chat has no menu or search box, and Back returns to where you were", async ({ page }) => {
  await page.goto("/dashboard/pipeline")
  await expect(page.getByRole("heading", { name: "Pipeline", level: 1 })).toBeVisible()
  await page.goto("/chat")
  await expect(page.getByPlaceholder("Ask Scout anything...")).toBeVisible()
  await expect(sidebar(page)).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+k")
  await expect(searchBox(page)).toHaveCount(0)
  await page.getByRole("button", { name: "Back" }).click()
  await expect(page).toHaveURL("/dashboard/pipeline")
})

/* ───────── Log out (last: each test signs its own browser out) ───────── */

for (const where of ["sidebar", "header"] as const) {
  test(`${where} account menu: Log out returns to sign-in`, async ({ page }) => {
    // Answer the sign-out request here, so the session the other tests share is not revoked on the server.
    let asked = false
    await page.route(/\/auth\/v1\/logout/, async (route) => {
      asked = true
      await route.fulfill({ status: 204, body: "" })
    })
    await page.goto("/dashboard")
    const menu = await openAccountMenu(page, where)
    await menu.getByRole("menuitem", { name: "Log out" }).click()
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible()
    expect(asked).toBe(true)
  })
}
