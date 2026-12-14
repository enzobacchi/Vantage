import { expect, test, type Locator, type Page } from "@playwright/test"

import { LOGIN_PATH, NOTIFICATION_SETTINGS_PATH, PROFILE_SETTINGS_PATH } from "@/lib/app-shell"
import { barItems, menuHref, moreGroups } from "@/lib/phone/bar"
import { smsHref, telHref } from "@/lib/phone/contact-links"

import { admin, assertLocalStack, ensureReviewDir, loaded, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 on a phone (under 768px): the bottom bar and its More sheet in place of the
 * sidebar and top bar, the Call and Text buttons on a donor's profile, the pinned name column
 * in the tables, and toasts above the bar. The suite inserts three people into the sample
 * organisation (named "Zz15 ...") and removes them again, at the start of a run as well, in
 * case an earlier run died. The slice adds no read or write, so there is no second organisation.
 * `experience_v2` and `quick_log` are turned on for the file; `experience_v2` goes off again
 * afterwards and `quick_log` stays on, as the other suites expect. The "Profile updated" test
 * saves the owner's existing name back unchanged, and the log-out test answers the sign-out
 * request itself, so no real session is ended.
 */

const PREFIX = "Zz15"
const PAULA = `${PREFIX} Paula Plain`
const EDGAR = `${PREFIX} Edgar Extension`
const NORA = `${PREFIX} Nora Nophone`
const PAULA_PHONE = "(701) 555-0142"
const EDGAR_PHONE = "701-555-0142 x12"
const PLACEHOLDER = "Tell Scout what happened, or ask anything"

const PHONE = 375
const HEIGHT = 812

let orgId = ""
const ids = { paula: "", edgar: "", nora: "" }

/* ───────── Fixtures ───────── */

async function cleanup() {
  // The to-do the toast test adds.
  const todos = await admin.from("org_todos").delete().eq("org_id", orgId).ilike("title", `${PREFIX} %`)
  if (todos.error) throw new Error(`org_todos: ${todos.error.message}`)
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  const donorIds = (data ?? []).map((d) => d.id)
  if (donorIds.length === 0) return
  for (const table of [
    "meter_asks",
    "interactions",
    "donations",
    "donor_meters",
    "donor_notes",
    "opportunities",
    "pledges",
    "donor_tags",
  ] as const) {
    const { error: childError } = await admin.from(table).delete().in("donor_id", donorIds)
    if (childError) throw new Error(`${table}: ${childError.message}`)
  }
  const { error: deleteError } = await admin.from("donors").delete().in("id", donorIds)
  if (deleteError) throw new Error(`donors: ${deleteError.message}`)
}

async function insertDonor(row: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: orgId, donor_type: "individual", ...row })
    .select("id")
    .single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  return data.id
}

test.beforeAll(async () => {
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()
  await cleanup() // a crashed earlier run
  await setFeature(orgId, "experience_v2", true)
  await setFeature(orgId, "quick_log", true)
  ids.paula = await insertDonor({
    display_name: PAULA,
    first_name: "Paula",
    last_name: "Plain",
    phone: PAULA_PHONE,
    email: "zz15-paula@example.test",
  })
  ids.edgar = await insertDonor({ display_name: EDGAR, first_name: "Edgar", last_name: "Extension", phone: EDGAR_PHONE })
  ids.nora = await insertDonor({ display_name: NORA, first_name: "Nora", last_name: "Nophone" })
})

test.afterAll(async () => {
  await cleanup()
  await setFeature(orgId, "experience_v2", false) // quick_log stays on, as the other suites expect
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  // Next's development badge sits in the bottom-left corner, on top of the bar's Home item, and
  // takes the press. It is not in a production build. A constructed stylesheet hides it without
  // adding anything to the HTML, so hydration sees the page the server sent.
  await page.addInitScript(() => {
    const hide = new CSSStyleSheet()
    hide.replaceSync("nextjs-portal{display:none!important}")
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, hide]
  })
  // Scout's reply would ask a model: answer with an empty stream. Only the POST; history stays real.
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" })
      : route.continue()
  )
  await page.setViewportSize({ width: PHONE, height: HEIGHT })
})

/* ───────── Helpers ───────── */

const phoneBar = (page: Page) => page.locator('[data-slot="phone-bar"]')
const barItem = (page: Page, id: string) => phoneBar(page).locator(`[data-bar-item="${id}"]`)
const moreButton = (page: Page) => barItem(page, "more")
const sheet = (page: Page) => page.getByTestId("more-sheet")
const captureDialog = (page: Page) => page.getByRole("dialog").filter({ has: page.getByPlaceholder(PLACEHOLDER) })
const scrollBox = (page: Page) => page.locator('[data-slot="page-scroll"]')

/** True when the address (path and query) is exactly this. */
const atAddress = (address: string) => (url: URL) => `${url.pathname}${url.search}` === address

async function at(page: Page, width: number, path: string) {
  await page.setViewportSize({ width, height: HEIGHT })
  await loaded(page, path)
}

async function openMore(page: Page) {
  await expect(async () => {
    if (!(await sheet(page).isVisible())) await moreButton(page).click()
    await expect(sheet(page)).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

async function openCapture(page: Page) {
  await expect(async () => {
    if (!(await captureDialog(page).isVisible())) await barItem(page, "capture").click()
    await expect(captureDialog(page)).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
}

async function box(locator: Locator) {
  const found = await locator.boundingBox()
  if (!found) throw new Error("element has no box")
  return found
}

/** Waits for an element's own animations (a sheet sliding in, a window fading in) to finish. */
async function settled(locator: Locator) {
  await locator.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)))
}

function must(value: string | null, what: string): string {
  if (value === null) throw new Error(`${what} gave no link`)
  return value
}

/** Exactly one bar element has `aria-current`, and it is this one with this value. */
async function expectLit(page: Page, id: string, value: "page" | "true") {
  await expect(barItem(page, id)).toHaveAttribute("aria-current", value)
  await expect(phoneBar(page).locator("[aria-current]")).toHaveCount(1)
}

async function expectNoneLit(page: Page) {
  await expect(phoneBar(page)).toBeVisible()
  await expect(phoneBar(page).locator("[aria-current]")).toHaveCount(0)
}

/** Waits for the v2 profile of one of the fixture people. */
async function openProfile(page: Page, id: string) {
  await loaded(page, `/dashboard/donors/${id}`)
  await expect(page.getByTestId("profile-v2")).toBeVisible()
}

/** Page errors and console errors from now on. "Failed to load resource" is left out as the other suites do (the response carries the address). */
function watchProblems(page: Page): string[] {
  const problems: string[] = []
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.split("\n")[0]}`))
  page.on("console", (m) => {
    if (m.type() !== "error" || m.text().startsWith("Failed to load resource")) return
    problems.push(`console.error: ${m.text().slice(0, 900)}`)
  })
  return problems
}

/* ───────── Behaviour ───────── */

test("where the bar shows: under 768px only, with its five items in order", async ({ page }) => {
  for (const width of [375, 390, 767]) {
    await at(page, width, "/dashboard")
    await expect(phoneBar(page), `${width}px`).toBeVisible()
  }
  for (const width of [768, 1024]) {
    await at(page, width, "/dashboard")
    await expect(phoneBar(page), `${width}px`).toBeHidden()
  }
  for (const path of ["/dashboard", "/settings", "/settings?tab=integrations"]) {
    await at(page, 375, path)
    await expect(phoneBar(page), path).toBeVisible()
    await expect(phoneBar(page).locator("[data-bar-item]"), path).toHaveText(["Home", "Donors", "Capture", "Giving", "More"])
  }
  // The three links are the menu's own (read from the real module, not typed twice).
  expect(barItems().map((item) => item.label)).toEqual(["Home", "Donors", "Giving"])
})

test("each item goes to its screen and is the only one lit", async ({ page }) => {
  await loaded(page, "/dashboard")
  await barItem(page, "donors").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donor-crm"))
  await expectLit(page, "donors", "page")

  await barItem(page, "giving").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donations"))
  await expectLit(page, "giving", "page")

  await barItem(page, "home").click()
  await expect(page).toHaveURL(atAddress("/dashboard"))
  await expectLit(page, "home", "page")

  await loaded(page, "/dashboard/pipeline")
  await expectLit(page, "more", "true")

  await loaded(page, "/dashboard?view=donor-map")
  await expectLit(page, "donors", "page")

  await openProfile(page, ids.paula)
  await expectLit(page, "donors", "page")

})

test("More lists what the menu gives, and each row goes where the sidebar goes", async ({ page }) => {
  test.setTimeout(240_000)
  const items = moreGroups().flat()
  await loaded(page, "/dashboard")
  await openMore(page)
  await expect(sheet(page).locator("[data-more-item]")).toHaveText(items.map((item) => item.label))
  await expect(sheet(page).getByRole("button").last()).toHaveText("Log out")
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()

  for (const item of items) {
    await openMore(page)
    await sheet(page).locator(`[data-more-item="${item.id}"]`).click()
    await expect.soft(page, item.label).toHaveURL((url) => `${url.pathname}${url.search}`.endsWith(menuHref(item)))
    await expect.soft(sheet(page), item.label).toBeHidden()
    await expect.soft(moreButton(page), item.label).toHaveAttribute("aria-current", "true")
  }
})

test("the row for the screen you are on closes the sheet too", async ({ page }) => {
  await loaded(page, "/dashboard/pipeline")
  await openMore(page)
  const row = sheet(page).locator("[data-more-item]").filter({ hasText: "Major gifts" })
  await expect(row).toHaveAttribute("aria-current", "page")
  await row.click()
  await expect(sheet(page)).toBeHidden()
  await expect(page).toHaveURL(atAddress("/dashboard/pipeline"))
})

test("account: the feedback window hands the page back; My profile and Notifications go to their pages", async ({ page }) => {
  for (const [row, name] of [["Help & feedback", "Help & Feedback"]] as const) {
    await loaded(page, "/dashboard?view=donor-crm")
    await openMore(page)
    await sheet(page).getByRole("button", { name: row }).click()
    await expect(sheet(page)).toBeHidden()
    const dialog = page.getByRole("dialog", { name })
    await expect(dialog, row).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog, row).toBeHidden()

    await expect(page.locator('[data-state="open"][role="dialog"]'), row).toHaveCount(0)
    await expect.poll(() => page.evaluate(() => document.body.style.pointerEvents), row).not.toBe("none")
    // Focus is not checked here: these two windows belong to the shared frame and have no
    // opener of their own, so they leave focus on the page when they close (on a computer too).
    await barItem(page, "home").click()
    await expect(page, row).toHaveURL(atAddress("/dashboard"))
  }

  // In v2 My profile is a Settings page, not a window (Settings release 3a).
  await loaded(page, "/dashboard")
  await openMore(page)
  await sheet(page).getByRole("button", { name: "My profile" }).click()
  await expect(page).toHaveURL(atAddress(PROFILE_SETTINGS_PATH))
  await expect(page.getByRole("heading", { name: "Profile", level: 1 })).toBeVisible()
  await expect(phoneBar(page)).toBeVisible()

  await loaded(page, "/dashboard")
  await openMore(page)
  await sheet(page).getByRole("button", { name: "Notifications" }).click()
  await expect(page).toHaveURL(atAddress(NOTIFICATION_SETTINGS_PATH))
  await expect(phoneBar(page)).toBeVisible()
  await expect(moreButton(page)).toHaveAttribute("aria-current", "true")
})

test("appearance: Dark and Light change the page and are marked as pressed", async ({ page }) => {
  // No reload in here: the init script would put the theme back to light.
  await loaded(page, "/dashboard")
  await openMore(page)
  const appearance = sheet(page).getByRole("group", { name: "Appearance" })
  await appearance.getByRole("button", { name: "Dark" }).click()
  await expect(page.locator("html")).toHaveClass(/(^|\s)dark(\s|$)/)
  await expect(appearance.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true")
  await appearance.getByRole("button", { name: "Light" }).click()
  await expect(page.locator("html")).not.toHaveClass(/(^|\s)dark(\s|$)/)
  await expect(appearance.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "true")
})

test("Capture opens the search window, by the bar and by keyboard", async ({ page }) => {
  await loaded(page, "/dashboard")
  await openCapture(page)
  await page.keyboard.press("Escape")
  await expect(captureDialog(page)).toBeHidden()
  for (const keys of ["Control+k", "Meta+k"]) {
    await page.keyboard.press(keys)
    await expect(captureDialog(page), keys).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(captureDialog(page), keys).toBeHidden()
  }
})

test("no top bar and no drawer on a phone; the computer frame is back at 1024", async ({ page }) => {
  await loaded(page, "/dashboard")
  await expect(page.getByRole("button", { name: PLACEHOLDER })).toBeHidden()
  await expect(page.getByRole("button", { name: "Toggle Sidebar" })).toHaveCount(0)
  for (const keys of ["Control+b", "Meta+b"]) {
    await page.keyboard.press(keys)
    await expect(page.locator('[data-slot="sidebar"][data-mobile="true"]'), keys).toHaveCount(0)
  }
  await at(page, 1024, "/dashboard")
  await expect(page.getByRole("button", { name: PLACEHOLDER })).toBeVisible()
  await expect(phoneBar(page)).toBeHidden()
})

test("the old chat address opens Scout over the whole phone, bar included", async ({ page }) => {
  await page.goto("/chat")
  const scout = page.getByRole("complementary", { name: "Scout" })
  await expect(scout).toBeVisible()
  const size = await scout.boundingBox()
  expect(Math.round(size?.height ?? 0)).toBe(page.viewportSize()?.height)
  await scout.getByRole("button", { name: "Close Scout" }).click()
  await expect(phoneBar(page)).toBeVisible()
})

test("no sideways page scroll at 320 and 375", async ({ page }) => {
  test.setTimeout(120_000)
  for (const width of [320, 375]) {
    for (const path of ["/dashboard", "/dashboard?view=donor-crm", "/dashboard/pipeline", `/dashboard/donors/${ids.paula}`]) {
      await at(page, width, path)
      await expect(scrollBox(page), `${path} at ${width}`).toHaveCount(1)
      const sizes = await page.evaluate(() => {
        const scroller = document.querySelector('[data-slot="page-scroll"]')
        return {
          pageScroll: document.documentElement.scrollWidth,
          pageInner: window.innerWidth,
          boxScroll: scroller?.scrollWidth ?? 0,
          boxClient: scroller?.clientWidth ?? 0,
        }
      })
      expect.soft(sizes.pageScroll, `${path} at ${width}: page`).toBeLessThanOrEqual(sizes.pageInner + 1)
      expect.soft(sizes.boxScroll, `${path} at ${width}: content area`).toBeLessThanOrEqual(sizes.boxClient + 1)
    }
  }
})

test("the donors table pins the name at its left edge and lets the ticks slide away", async ({ page }) => {
  await loaded(page, "/dashboard?view=donor-crm")
  const table = page.getByTestId("donors-table")
  await expect(table).toBeVisible()
  const scroller = table.locator("xpath=..")
  const row = page.getByTestId("donor-row").first()
  await expect(row).toBeVisible()
  const tickCell = row.locator("td").nth(0)
  const nameCell = row.locator("td").nth(1)
  const edge = (await box(scroller)).x

  // Slide the columns well past the tick column's width.
  await scroller.evaluate((el) => {
    el.scrollLeft = 200
  })
  // The tick box has left the box on the left; the name sits at the box's left edge and stays.
  await expect.poll(async () => (await box(tickCell)).x + (await box(tickCell)).width).toBeLessThanOrEqual(edge + 1)
  await expect.poll(async () => Math.abs((await box(nameCell)).x - edge)).toBeLessThanOrEqual(1)
  await scroller.evaluate((el) => {
    el.scrollLeft = 320
  })
  await expect.poll(async () => Math.abs((await box(nameCell)).x - edge)).toBeLessThanOrEqual(1)

  // From 768px the tick box is pinned as well, as before.
  await at(page, 768, "/dashboard?view=donor-crm")
  await expect(row).toBeVisible()
  const wideEdge = (await box(scroller)).x
  await scroller.evaluate((el) => {
    el.scrollLeft = 200
  })
  if ((await scroller.evaluate((el) => el.scrollLeft)) > 0) {
    await expect.poll(async () => Math.abs((await box(tickCell)).x - wideEdge)).toBeLessThanOrEqual(1)
  }
})

test("Call and Text show only for a plain number, and only Text is phone-only", async ({ page }) => {
  const call = page.getByTestId("profile-call")
  const text = page.getByTestId("profile-text")
  const log = page.getByTestId("profile-log")

  await openProfile(page, ids.paula)
  await expect(call).toHaveAttribute("href", must(telHref(PAULA_PHONE), "telHref"))
  await expect(text).toHaveAttribute("href", must(smsHref(PAULA_PHONE), "smsHref"))
  await expect(call).toBeVisible()
  await expect(text).toBeVisible()
  await expect(log).toBeVisible()
  const callBox = await box(call)
  const textBox = await box(text)
  const logBox = await box(log)
  expect(logBox.y).toBeGreaterThan(Math.max(callBox.y, textBox.y))
  expect(logBox.width).toBeGreaterThanOrEqual(300)

  await at(page, 768, `/dashboard/donors/${ids.paula}`)
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  await expect(call).toBeVisible()
  await expect(text).toBeHidden()

  for (const id of [ids.edgar, ids.nora]) {
    await at(page, PHONE, `/dashboard/donors/${id}`)
    await expect(page.getByTestId("profile-v2")).toBeVisible()
    await expect(call).toHaveCount(0)
    await expect(text).toHaveCount(0)
    // A number a dialler could misread is still shown, as plain text with no link.
    if (id === ids.edgar) await expect(page.getByTestId("reach-phone-text")).toHaveText(EDGAR_PHONE)
  }
})

test("Log a touchpoint and Record an ask fit a small phone and scroll inside", async ({ page }) => {
  const SMALL = 667
  await page.setViewportSize({ width: PHONE, height: SMALL })
  await openProfile(page, ids.paula)
  const openers = [
    ["Log a touchpoint", page.getByTestId("profile-log")],
    ["Record an ask", page.getByRole("button", { name: "Record an ask", exact: true })],
  ] as const
  for (const [name, opener] of openers) {
    await opener.click()
    const dialog = page.getByRole("dialog")
    await expect(dialog, name).toBeVisible()
    await settled(dialog)
    const found = await box(dialog)
    expect.soft(found.y, `${name}: top`).toBeGreaterThanOrEqual(0)
    expect.soft(found.y + found.height, `${name}: bottom`).toBeLessThanOrEqual(SMALL)
    expect.soft(await dialog.evaluate((el) => getComputedStyle(el).overflowY), `${name}: scrolls inside`).toBe("auto")
    // Every control but the shared close X (left as it is, see the page spec) is a 44px target.
    const short = await dialog.evaluate((el) =>
      [...el.querySelectorAll('button:not([data-slot="dialog-close"]), input')]
        .filter((control) => control.getBoundingClientRect().height < 44)
        .map((control) => (control.textContent || control.getAttribute("aria-label") || control.tagName).trim())
    )
    expect.soft(short, `${name}: controls under 44px`).toEqual([])
    await page.keyboard.press("Escape")
    await expect(dialog, name).toBeHidden()
  }
})

test("windows you type in open near the top on a phone and stay centred from 768", async ({ page }) => {
  // The keyboard takes the lower half of a phone's screen, so these windows are pinned 16px from the top.
  const windows = [
    {
      name: "search window",
      path: "/dashboard",
      open: () => openCapture(page),
      dialog: () => captureDialog(page),
    },
    {
      name: "Add a task",
      path: "/dashboard?view=tasks",
      open: () => page.getByRole("button", { name: "Add a task", exact: true }).click(),
      dialog: () => page.getByTestId("add-task-dialog"),
    },
  ]
  for (const w of windows) {
    for (const width of [PHONE, 1024]) {
      await at(page, width, w.path)
      if (width === 1024 && w.name === "search window") await page.keyboard.press("Control+k")
      else await w.open()
      const dialog = w.dialog()
      await expect(dialog, `${w.name} at ${width}`).toBeVisible()
      await settled(dialog)
      const found = await box(dialog)
      if (width === PHONE) {
        expect.soft(Math.abs(found.y - 16), `${w.name} at ${width}: 16px from the top (y ${found.y})`).toBeLessThan(1.5)
      } else {
        const middle = found.y + found.height / 2
        expect.soft(Math.abs(middle - HEIGHT / 2), `${w.name} at ${width}: centred (middle ${middle})`).toBeLessThan(1.5)
      }
      await page.keyboard.press("Escape")
      await expect(dialog, `${w.name} at ${width}`).toBeHidden()
    }
  }
})

test("a toast sits above the bar", async ({ page }) => {
  // A real success toast: adding a to-do about no one ("Task added"). The to-do is named
  // "Zz15 ..." and removed by cleanup.
  await loaded(page, "/dashboard?view=tasks")
  await page.getByTestId("tasks-add").click()
  await page.getByTestId("add-task-who-none").click()
  await page.getByTestId("add-task-text").fill(`${PREFIX} toast check`)
  await page.getByTestId("add-task-save").click()
  const toast = page.locator("[data-sonner-toast]").filter({ hasText: "Task added" })
  await expect(toast).toBeVisible()
  // The toast slides in; wait for it to settle before measuring.
  await expect
    .poll(async () => {
      const toastBox = await box(toast)
      const barBox = await box(phoneBar(page))
      return toastBox.y + toastBox.height <= barBox.y + 1
    })
    .toBe(true)
})

test("keyboard only: Tab reaches More, Enter opens the sheet, Escape gives focus back", async ({ page }) => {
  await loaded(page, "/dashboard")
  await barItem(page, "giving").focus()
  await page.keyboard.press("Tab")
  await expect(moreButton(page)).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(sheet(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()
  await expect(moreButton(page)).toBeFocused()
})

test("Log out signs out and lands on the sign-in page", async ({ page }) => {
  // The browser's default sign-out is global: it would end every other session of the sample
  // owner on the server, including the one the other suites sign in with. Answer the request
  // here instead; the page still drops its own cookies and goes to the sign-in page.
  await page.route("**/auth/v1/logout**", (route) => route.fulfill({ status: 204, body: "" }))
  await loaded(page, "/dashboard")
  await openMore(page)
  await sheet(page).getByRole("button", { name: "Log out" }).click()
  await expect(page).toHaveURL((url) => url.pathname === LOGIN_PATH)
})

test("no console errors through the bar", async ({ page }) => {
  const problems = watchProblems(page)
  await loaded(page, "/dashboard")
  await openMore(page)
  await page.keyboard.press("Escape")
  await expect(sheet(page)).toBeHidden()
  await openCapture(page)
  await page.keyboard.press("Escape")
  await expect(captureDialog(page)).toBeHidden()
  await barItem(page, "donors").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donor-crm"))
  await page.waitForLoadState("networkidle")
  await barItem(page, "giving").click()
  await expect(page).toHaveURL(atAddress("/dashboard?view=donations"))
  await page.waitForLoadState("networkidle")
  expect(problems).toEqual([])
})

test("with the switch off there is no bar and no v2 mark", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    for (const width of [375, 1024]) {
      await at(page, width, "/dashboard")
      await expect(phoneBar(page), `${width}px`).toHaveCount(0)
      await expect(page.locator("html"), `${width}px`).not.toHaveAttribute("data-ui", /.*/)
    }
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})

/* ───────── Screenshots for a human to look at (not assertions) ───────── */

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test(`phone ${scheme}`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      await page.clock.setFixedTime(new Date("2026-11-01T12:00:00Z"))
      const name = (screen: string, width: number) => `phone-${screen}-${width}-${scheme}`

      const screens: [string, string][] = [
        ["home", "/dashboard"],
        ["donors", "/dashboard?view=donor-crm"],
        ["profile", `/dashboard/donors/${ids.paula}`],
        ["major-gifts", "/dashboard/pipeline"],
        ["settings", "/settings"],
      ]
      for (const [screen, path] of screens) {
        await at(page, 375, path)
        await reviewShot(page, name(screen, 375), true)
      }

      await at(page, 375, "/dashboard")
      await openMore(page)
      await settled(sheet(page))
      await reviewShot(page, name("more", 375), false)

      // The two shared windows on a small phone.
      await page.setViewportSize({ width: 375, height: 667 })
      await openProfile(page, ids.paula)
      await page.getByTestId("profile-log").click()
      await expect(page.getByRole("dialog")).toBeVisible()
      await settled(page.getByRole("dialog"))
      await reviewShot(page, name("log-window", 375), false)
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog")).toBeHidden()
      await page.getByRole("button", { name: "Record an ask", exact: true }).click()
      await expect(page.getByRole("dialog")).toBeVisible()
      await settled(page.getByRole("dialog"))
      await reviewShot(page, name("ask-window", 375), false)
      await page.keyboard.press("Escape")
      await expect(page.getByRole("dialog")).toBeHidden()

      await at(page, 320, "/dashboard")
      await reviewShot(page, name("bar", 320), false)
      await page.setViewportSize({ width: 767, height: 375 })
      await loaded(page, "/dashboard")
      await reviewShot(page, name("bar", 767), false)

      for (const width of [768, 1024, 1440]) {
        await at(page, width, "/dashboard")
        await reviewShot(page, name("home", width), true)
      }
    })
  })
}
