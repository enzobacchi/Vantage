import { expect, test, type Page } from "@playwright/test"

import { logTouchpoint } from "@/lib/meter/log-touchpoint"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 slice 20, "frame extras", against the local stack.
 *
 * Covers the Ask Scout and Feedback buttons in the top bar, the "Send feedback" row in the
 * search window, the icon files, and the "Points per touchpoint" window on Major gifts.
 *
 * The suite inserts its own people into the sample organisation, named "Zz20 ...", and a
 * temporary second organisation ("Zz20 Elsewhere") for the scoping test. All of it is removed
 * afterwards, also after a failure; a crashed earlier run is cleaned up at the start. Also put
 * back afterwards: the two `org_touchpoint_kinds` rows the suite writes (coffee and call; any
 * other row the organisation has is left alone), the `touchpoint_points.changed` audit rows
 * written during the run, the signed-in owner's role, and `experience_v2`,
 * `touchpoint_meter` and `quick_log` as they were (with `experience_v2` off, as every other
 * suite expects).
 *
 * The feedback request is answered by the test, so nothing is saved and no email is sent (the
 * email's wording is covered by `lib/frame-extras/feedback-email.test.ts`).
 */

const PREFIX = "Zz20"
const FEATURE_KEYS = ["experience_v2", "touchpoint_meter", "quick_log"] as const
const SUITE_STARTED = new Date(Date.now() - 60_000).toISOString()
const MG_URL = "/dashboard/pipeline"
const OTHER_ORG = `${PREFIX} Elsewhere`
const FEEDBACK_TEXT = `${PREFIX} browser test: please ignore`
const POINTS_PERSON = { name: `${PREFIX} Pat Points`, first: "Pat", last: "Points" }
const SAVED = "Saved. New touchpoints use these points."
const INVALID = "Use a whole number from 0 to 100."

let orgId = ""
let ownerId = ""
let priorRole = ""
const created = new Set<string>()
const priorFeatures = new Map<string, boolean | null>()

/* ───────── Data helpers ───────── */

async function deleteDonors(donorIds: string[]) {
  assertLocalStack()
  if (donorIds.length === 0) return
  for (let i = 0; i < donorIds.length; i += 100) {
    const chunk = donorIds.slice(i, i + 100)
    for (const table of ["meter_asks", "interactions", "donations", "donor_meters", "donor_notes", "opportunities", "pledges", "donor_tags"] as const) {
      const { error } = await admin.from(table).delete().in("donor_id", chunk)
      if (error) throw new Error(`${table}: ${error.message}`)
    }
    const { error } = await admin.from("donors").delete().in("id", chunk)
    if (error) throw new Error(`donors: ${error.message}`)
  }
}

async function removeOtherOrg() {
  assertLocalStack()
  const { data: orgs, error } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (error) throw new Error(`organizations: ${error.message}`)
  for (const org of (orgs ?? []) as Array<{ id: string }>) {
    const kinds = await admin.from("org_touchpoint_kinds").delete().eq("org_id", org.id)
    if (kinds.error) throw new Error(`org_touchpoint_kinds: ${kinds.error.message}`)
    const del = await admin.from("organizations").delete().eq("id", org.id)
    if (del.error) throw new Error(`organizations: ${del.error.message}`)
  }
}

async function cleanupData() {
  assertLocalStack()
  if (!orgId) return
  await removeOtherOrg()
  const found = new Set<string>(created)
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  for (const d of (data ?? []) as Array<{ id: string }>) found.add(d.id)
  await deleteDonors([...found])
  created.clear()
  await clearFrameKinds()
  const audit = await admin
    .from("audit_logs")
    .delete()
    .eq("org_id", orgId)
    .eq("action", "touchpoint_points.changed")
    .gte("created_at", SUITE_STARTED)
  if (audit.error) throw new Error(`audit_logs: ${audit.error.message}`)
}

/** Only the kinds this suite changes; anything else the organisation has stays. */
const SUITE_KINDS = ["coffee", "call"]

async function clearFrameKinds() {
  const { error } = await admin.from("org_touchpoint_kinds").delete().eq("org_id", orgId).in("key", SUITE_KINDS)
  if (error) throw new Error(`org_touchpoint_kinds: ${error.message}`)
}

async function kindRows(org = orgId): Promise<Array<{ key: string; points: number }>> {
  const { data, error } = await admin.from("org_touchpoint_kinds").select("key, points").eq("org_id", org).order("key")
  if (error) throw new Error(`org_touchpoint_kinds: ${error.message}`)
  return (data ?? []) as Array<{ key: string; points: number }>
}

async function readRole(): Promise<string> {
  const { data, error } = await admin
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", ownerId)
    .single()
  if (error || !data) throw new Error(`organization_members: ${error?.message}`)
  return (data as { role: string }).role
}

async function setRole(role: string) {
  assertLocalStack()
  const { error } = await admin.from("organization_members").update({ role }).eq("organization_id", orgId).eq("user_id", ownerId)
  if (error) throw new Error(`organization_members: ${error.message}`)
}

async function insertDonor(): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin
    .from("donors")
    .insert({ org_id: orgId, donor_type: "individual", display_name: POINTS_PERSON.name, first_name: POINTS_PERSON.first, last_name: POINTS_PERSON.last })
    .select("id")
    .single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  const id = (data as { id: string }).id
  created.add(id)
  return id
}

/** Logs a touchpoint through the same server path the app uses. */
async function touch(donorId: string, kind: string): Promise<{ id: string; points: number }> {
  assertLocalStack()
  const result = await logTouchpoint(admin, { orgId, userId: ownerId, donorId, kind, content: `${PREFIX} ${kind}` })
  if (!result.ok) throw new Error(result.message)
  return { id: result.interaction.id, points: Number(result.interaction.points) }
}

async function interactionPoints(id: string): Promise<number> {
  const { data, error } = await admin.from("interactions").select("points").eq("id", id).single()
  if (error || !data) throw new Error(`interactions: ${error?.message}`)
  return Number((data as { points: number }).points)
}

async function fillOf(donorId: string): Promise<number | null> {
  const { data, error } = await admin.rpc("donor_meter_fills_all", { p_org_id: orgId, p_donor_ids: [donorId], p_min_fill: 0 })
  if (error) throw new Error(`donor_meter_fills_all: ${error.message}`)
  const row = ((data ?? []) as Array<{ donor_id: string; fill: number }>)[0]
  return row ? Number(row.fill) : null
}

async function auditCount(): Promise<number> {
  const { count, error } = await admin
    .from("audit_logs")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq("action", "touchpoint_points.changed")
    .gte("created_at", SUITE_STARTED)
  if (error) throw new Error(`audit_logs: ${error.message}`)
  return count ?? 0
}

/* ───────── Setup and teardown ───────── */

test.beforeAll(async () => {
  test.setTimeout(180_000)
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()

  const { data: rows, error: featureError } = await admin
    .from("org_features")
    .select("feature_key, enabled")
    .eq("org_id", orgId)
    .in("feature_key", [...FEATURE_KEYS])
  if (featureError) throw new Error(featureError.message)
  for (const key of FEATURE_KEYS) {
    const row = ((rows ?? []) as Array<{ feature_key: string; enabled: boolean | null }>).find((r) => r.feature_key === key)
    priorFeatures.set(key, row ? Boolean(row.enabled) : null)
  }

  const email = process.env.SEED_OWNER_EMAIL
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (usersError) throw new Error(usersError.message)
  const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
  if (!owner) throw new Error("Sample owner not found")
  ownerId = owner.id

  await cleanupData()
  priorRole = await readRole()
  if (priorRole === "member") {
    await setRole("owner")
    priorRole = "owner"
  }
  for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  if (!orgId) return
  try {
    if (priorRole && (await readRole()) !== priorRole) await setRole(priorRole)
    await cleanupData()
  } finally {
    for (const key of FEATURE_KEYS) {
      const before = priorFeatures.get(key)
      if (before === undefined) continue
      if (before === null) await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", key)
      else await setFeature(orgId, key, before)
    }
    await setFeature(orgId, "experience_v2", false)
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  await page.route("**/api/chat", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 200, contentType: "text/event-stream", body: "" }) : route.continue()
  )
})

/* ───────── Page helpers ───────── */

const mg = (page: Page) => page.locator('[data-testid="major-gifts"]:not([aria-busy="true"])')
const toast = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text })
const askScout = (page: Page) => page.getByTestId("header-ask-scout")
const feedback = (page: Page) => page.getByTestId("header-feedback")
const captureBar = (page: Page) => page.locator('button[aria-keyshortcuts="Meta+K Control+K"]')
const phoneBar = (page: Page) => page.locator('[data-slot="phone-bar"]')
const feedbackDialog = (page: Page) => page.getByRole("dialog", { name: "Help & Feedback" })
const scoutDialog = (page: Page) => page.getByRole("complementary", { name: "Scout" })
const pointsDialog = (page: Page) => page.getByTestId("points-dialog")
const pointsInput = (page: Page, key: string) => page.getByTestId(`points-input-${key}`)

async function openHome(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto("/dashboard")
  await expect(page.getByTestId("home-v2")).toBeVisible()
  await expect(page.getByTestId("home-v2")).not.toHaveAttribute("aria-busy", "true")
  await expect(page.getByTestId("home-headline")).toBeVisible()
  // Under 768px the top bar is not shown; the phone bar is on the page instead.
  await expect(width < 768 ? phoneBar(page) : captureBar(page)).toBeVisible()
}

async function openMajorGifts(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(MG_URL)
  await expect(mg(page)).toBeVisible()
  await expect(page.getByTestId("mg-asks")).toBeVisible()
}

async function openPoints(page: Page) {
  await page.getByTestId("points-open").click()
  await expect(pointsDialog(page)).toBeVisible()
  await expect(pointsInput(page, "coffee")).toBeVisible()
}

test.describe.configure({ mode: "serial" })

/* ───────── 1. Header ───────── */

test("header: both buttons with labels at 1440, icon only at 800, gone at 375", async ({ page }) => {
  await openHome(page, 1440)
  await expect(askScout(page)).toBeVisible()
  await expect(feedback(page)).toBeVisible()
  await expect(askScout(page).locator("span").filter({ hasText: "Ask Scout" })).toBeVisible()
  await expect(feedback(page).locator("span").filter({ hasText: "Feedback" })).toBeVisible()

  await askScout(page).click()
  await expect(scoutDialog(page)).toBeVisible()
  // Escape closes Scout once the cursor is in its box (the page beside it keeps its own Escape).
  await expect(scoutDialog(page).getByPlaceholder("Ask Scout anything")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(scoutDialog(page)).toHaveCount(0)

  await feedback(page).click()
  await expect(feedbackDialog(page)).toBeVisible()
  await feedbackDialog(page).getByRole("button", { name: "Cancel" }).click()
  await expect(feedbackDialog(page)).toHaveCount(0)

  await page.setViewportSize({ width: 800, height: 900 })
  await expect(askScout(page)).toBeVisible()
  await expect(feedback(page)).toBeVisible()
  await expect(askScout(page).locator("span").filter({ hasText: "Ask Scout" })).toBeHidden()
  await expect(feedback(page).locator("span").filter({ hasText: "Feedback" })).toBeHidden()
  await expect(page.getByRole("button", { name: "Ask Scout" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Feedback" })).toBeVisible()

  await page.setViewportSize({ width: 375, height: 800 })
  await expect(askScout(page)).toBeHidden()
  await expect(feedback(page)).toBeHidden()
  // The whole top bar is gone on a phone: the phone bar's Capture button opens the same window.
  await expect(captureBar(page)).toBeHidden()
  await expect(phoneBar(page).getByRole("button", { name: "Capture" })).toBeVisible()
})

/* ───────── 2. Search window row ───────── */

test("search window: 'Send feedback' opens Help & Feedback", async ({ page }) => {
  await openHome(page)
  await page.keyboard.press("ControlOrMeta+k")
  const row = page.getByRole("option", { name: "Send feedback" })
  await expect(row).toBeVisible()
  await row.click()
  await expect(feedbackDialog(page)).toBeVisible()
  await feedbackDialog(page).getByRole("button", { name: "Cancel" }).click()
  await expect(feedbackDialog(page)).toHaveCount(0)
})

/* ───────── 3. Feedback is sent ───────── */

test("feedback: a message written from the header is sent", async ({ page }) => {
  let sent: unknown = null
  await page.route("**/api/feedback", async (route) => {
    sent = route.request().postDataJSON()
    await route.fulfill({ json: { ok: true } })
  })
  await openHome(page)
  await feedback(page).click()
  const dialog = feedbackDialog(page)
  await expect(dialog).toBeVisible()
  await dialog.getByLabel("Message").fill(FEEDBACK_TEXT)
  await dialog.getByRole("button", { name: "Submit" }).click()
  await expect(toast(page, "Thanks for your feedback!")).toBeVisible()
  await expect(dialog).toHaveCount(0)
  expect(sent).toEqual({ type: "general", message: FEEDBACK_TEXT })
})

/* ───────── 4. Icons ───────── */

test("icons: the seven files, the manifest and the page's links", async ({ page, request }) => {
  const files: Array<[string, RegExp]> = [
    ["/icon.svg", /image\/svg\+xml/],
    ["/favicon.ico", /image\/(x-icon|vnd\.microsoft\.icon)/],
    ["/icon-32.png", /image\/png/],
    ["/apple-icon.png", /image\/png/],
    ["/icon-192.png", /image\/png/],
    ["/icon-512.png", /image\/png/],
    ["/icon-maskable-512.png", /image\/png/],
  ]
  for (const [path, type] of files) {
    const res = await request.get(path)
    expect(res.status(), path).toBe(200)
    expect(res.headers()["content-type"], path).toMatch(type)
    expect((await res.body()).length, path).toBeGreaterThan(100)
  }

  const manifestRes = await request.get("/manifest.json")
  expect(manifestRes.status()).toBe(200)
  const manifest = (await manifestRes.json()) as { theme_color: string; icons: Array<{ src: string }> }
  expect(manifest.theme_color).toBe("#312E81")
  expect(manifest.icons.map((i) => i.src).sort()).toEqual(["/icon-192.png", "/icon-512.png", "/icon-maskable-512.png"])

  await openHome(page)
  const icons = await page.locator('link[rel="icon"]').evaluateAll((els) => els.map((e) => (e as HTMLLinkElement).getAttribute("href") ?? ""))
  expect(icons.some((h) => h.startsWith("/icon.svg"))).toBe(true)
  const apple = await page.locator('link[rel="apple-touch-icon"]').evaluateAll((els) => els.map((e) => (e as HTMLLinkElement).getAttribute("href") ?? ""))
  expect(apple.length).toBeGreaterThan(0)
  expect(apple.every((h) => h.startsWith("/apple-icon.png"))).toBe(true)
  await expect(page.locator('link[href*="vantage-icon.png"]')).toHaveCount(0)
})

/* ───────── 5. Points window, owner ───────── */

test("points: owner changes Coffee 50 to 40; earlier touchpoints keep 50, later ones get 40; Use default removes the override", async ({ page }) => {
  const donorId = await insertDonor()
  const first = await touch(donorId, "coffee")
  expect(first.points).toBe(50)
  const auditBefore = await auditCount()

  await openMajorGifts(page)
  await openPoints(page)
  const dialog = pointsDialog(page)
  await expect(dialog.getByRole("heading", { name: "Points per touchpoint" })).toBeVisible()
  await expect(pointsInput(page, "coffee")).toHaveValue("50")
  await expect(dialog.getByTestId("points-save")).toBeDisabled()
  await expect(dialog.getByText("Default 50")).toHaveCount(0)

  await pointsInput(page, "coffee").fill("40")
  await expect(dialog.getByText("Default 50")).toBeVisible()
  await expect(dialog.getByTestId("points-default-coffee")).toBeVisible()
  await expect(dialog.getByTestId("points-save")).toBeEnabled()
  await dialog.getByTestId("points-save").click()
  await expect(toast(page, SAVED)).toBeVisible()
  await expect(pointsDialog(page)).toHaveCount(0)

  expect(await kindRows()).toEqual([{ key: "coffee", points: 40 }])
  const second = await touch(donorId, "coffee")
  expect(second.points).toBe(40)
  expect(await interactionPoints(first.id)).toBe(50)
  expect(await interactionPoints(second.id)).toBe(40)
  expect(await fillOf(donorId)).toBe(90)
  expect(await auditCount()).toBe(auditBefore + 1)

  await openPoints(page)
  await expect(pointsInput(page, "coffee")).toHaveValue("40")
  await pointsDialog(page).getByTestId("points-default-coffee").click()
  await expect(pointsInput(page, "coffee")).toHaveValue("50")
  await pointsDialog(page).getByTestId("points-save").click()
  await expect(pointsDialog(page)).toHaveCount(0)
  await expect.poll(async () => (await kindRows()).length).toBe(0)
  expect(await auditCount()).toBe(auditBefore + 2)
})

/* ───────── 6. Bad values ───────── */

test("points: a bad number shows the message, keeps the window open and writes nothing", async ({ page }) => {
  await openMajorGifts(page)
  await openPoints(page)
  const dialog = pointsDialog(page)
  await expect(dialog.getByTestId("points-save")).toBeDisabled()

  const call = pointsInput(page, "call")
  await call.fill("101")
  await call.blur()
  await expect(dialog.getByText(INVALID)).toHaveCount(1)
  await expect(call).toHaveAttribute("aria-invalid", "true")
  await dialog.getByTestId("points-save").click()
  await expect(dialog).toBeVisible()
  await expect(call).toBeFocused()
  expect(await kindRows()).toEqual([])

  await call.fill("")
  await call.blur()
  await expect(dialog.getByText(INVALID)).toHaveCount(1)
  await dialog.getByTestId("points-save").click()
  await expect(dialog).toBeVisible()
  expect(await kindRows()).toEqual([])

  await call.fill("15")
  await expect(dialog.getByText(INVALID)).toHaveCount(0)
  await expect(dialog.getByTestId("points-save")).toBeDisabled()
  await dialog.getByRole("button", { name: "Cancel" }).click()
  await expect(dialog).toHaveCount(0)
  expect(await kindRows()).toEqual([])
})

/* ───────── 7. Member ───────── */

test("points: a member sees the numbers as text and cannot change them", async ({ page }) => {
  // A server-side refusal cannot be called directly from Playwright (server actions have no stable
  // address); this checks the member's window, and `saveTouchpointPointsV2` refuses a non-owner/admin in code.
  await setRole("member")
  try {
    await openMajorGifts(page)
    await page.getByTestId("points-open").click()
    const dialog = pointsDialog(page)
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText("An owner or admin can change this.")).toBeVisible()
    await expect(dialog.getByTestId("points-save")).toHaveCount(0)
    await expect(dialog.locator("input")).toHaveCount(0)
    await expect(dialog.getByText("Coffee or meal")).toBeVisible()
    await dialog.getByRole("button", { name: "Close" }).first().click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await setRole(priorRole)
  }
})

/* ───────── 8. Second organisation ───────── */

test("points: another organisation's points never show or change", async ({ page }) => {
  const { data: org, error } = await admin
    .from("organizations")
    .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
    .select("id")
    .single()
  if (error || !org) throw new Error(`organizations: ${error?.message}`)
  const otherId = (org as { id: string }).id
  const ins = await admin
    .from("org_touchpoint_kinds")
    .insert({ org_id: otherId, key: "coffee", label: "Coffee or meal", base_type: "meeting", points: 7 })
  if (ins.error) throw new Error(`org_touchpoint_kinds: ${ins.error.message}`)

  await openMajorGifts(page)
  await openPoints(page)
  await expect(pointsInput(page, "coffee")).toHaveValue("50")
  await expect(pointsInput(page, "call")).toHaveValue("15")
  await pointsInput(page, "call").fill("20")
  await pointsDialog(page).getByTestId("points-save").click()
  await expect(toast(page, SAVED)).toBeVisible()
  await expect(pointsDialog(page)).toHaveCount(0)

  expect(await kindRows()).toEqual([{ key: "call", points: 20 }])
  expect(await kindRows(otherId)).toEqual([{ key: "coffee", points: 7 }])

  await clearFrameKinds()
  await removeOtherOrg()
  const gone = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  expect(gone.data ?? []).toHaveLength(0)
})

/* ───────── 9. Switch off ───────── */

test("with experience_v2 off there are no header buttons and no points button", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/dashboard")
    await page.waitForLoadState("networkidle")
    await expect(page.locator('html[data-ui="v2"]')).toHaveCount(0)
    await expect(askScout(page)).toHaveCount(0)
    await expect(feedback(page)).toHaveCount(0)

    await page.goto(MG_URL)
    await page.waitForLoadState("networkidle")
    await expect(page.locator('html[data-ui="v2"]')).toHaveCount(0)
    await expect(page.getByTestId("points-open")).toHaveCount(0)
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})

/* ───────── 10. Review screenshots (no assertions) ───────── */

for (const theme of ["light", "dark"] as const) {
  test(`review screenshots: header and points window, ${theme}`, async ({ page }) => {
    await page.addInitScript((t) => window.localStorage.setItem("theme", t), theme)
    for (const width of [375, 768, 1024, 1440]) {
      await openHome(page, width)
      await reviewShot(page, `frame-extras-header-${theme}-${width}`)
      await openMajorGifts(page, width)
      await openPoints(page)
      await reviewShot(page, `frame-extras-points-${theme}-${width}`)
      await page.keyboard.press("Escape")
      await expect(pointsDialog(page)).toHaveCount(0)
    }
  })
}
