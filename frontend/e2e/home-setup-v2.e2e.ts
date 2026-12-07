import { randomBytes } from "node:crypto"

import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test"

import { setupHiddenKey } from "@/lib/home/setup"

import { admin, assertLocalStack, ensureReviewDir, reviewShot, setFeature } from "./v2-helpers"

/**
 * Experience v2 Home, "Getting set up" panel for brand-new organisations.
 *
 * Covers: the three steps and their order, the count line, the headline for an
 * empty organisation, the owner/member difference on QuickBooks, a step turning
 * done when a donor arrives, "Hide" remembered per organisation in this browser,
 * the panel leaving once people and a first touchpoint exist, a busy organisation
 * never seeing it, and nothing of it with `experience_v2` off.
 *
 * Local stack only. The suite creates its own organisation ("Zz16 Setup <time>")
 * with two logins of its own (an owner and a member), signs them in through the
 * login form in fresh browser contexts, and removes all of it afterwards, also
 * after a failure. It never touches "Sample Outreach (Local)". The busy case uses
 * "Sample Outreach (Home)" and is skipped when that organisation is missing.
 *
 * Written before the panel was wired into Home and before the coordinator's
 * shared test preparation (own port, own sample owner login) landed on `main`,
 * so the sign-in for the busy case and the port may need adapting then.
 */

const STAMP = Date.now()
const ORG_NAME = `Zz16 Setup ${STAMP}`
const HOME_SAMPLE_ORG = "Sample Outreach (Home)"
const OWNER_EMAIL = `zz16-setup-${STAMP}@example.test`
const MEMBER_EMAIL = `zz16-setup-member-${STAMP}@example.test`
// Generated per run, kept in memory only.
const OWNER_PASSWORD = randomBytes(18).toString("base64url")
const MEMBER_PASSWORD = randomBytes(18).toString("base64url")

let orgId = ""
let ownerId = ""
let memberId = ""
let donorId = ""
let homeOrgId = ""
let homeOrgPriorV2: boolean | null = null
const contexts: BrowserContext[] = []
const pages = new Map<string, Page>()

async function createLogin(email: string, password: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error || !data.user) throw new Error(`createUser: ${error?.message ?? "no user"}`)
  return data.user.id
}

async function addMember(userId: string, role: "owner" | "member") {
  const { error } = await admin.from("organization_members").insert({
    user_id: userId,
    organization_id: orgId,
    role,
    // Otherwise the terms dialog covers the page.
    tos_accepted_at: new Date().toISOString(),
  })
  if (error) throw new Error(`organization_members: ${error.message}`)
}

/** The busy sample organisation for this slice, or "" when it is not seeded. */
async function homeSampleOrgId(): Promise<string> {
  assertLocalStack()
  const { data, error } = await admin.from("organizations").select("id").eq("name", HOME_SAMPLE_ORG).maybeSingle()
  if (error) throw new Error(`organizations: ${error.message}`)
  return (data as { id: string } | null)?.id ?? ""
}

async function featureState(org: string, key: string): Promise<boolean | null> {
  const { data, error } = await admin
    .from("org_features")
    .select("enabled")
    .eq("org_id", org)
    .eq("feature_key", key)
    .maybeSingle()
  if (error) throw new Error(`org_features: ${error.message}`)
  const row = data as { enabled: boolean | null } | null
  return row ? Boolean(row.enabled) : null
}

/** Removes everything this suite made. Each step runs even if an earlier one failed. */
async function cleanup() {
  const errors: string[] = []
  const step = async (label: string, run: () => PromiseLike<{ error: { message: string } | null }>) => {
    try {
      const { error } = await run()
      if (error) errors.push(`${label}: ${error.message}`)
    } catch (e) {
      errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  if (orgId) {
    await step("interactions", () => admin.from("interactions").delete().eq("org_id", orgId))
    await step("donations", () => admin.from("donations").delete().eq("org_id", orgId))
    await step("donors", () => admin.from("donors").delete().eq("org_id", orgId))
    await step("org_features", () => admin.from("org_features").delete().eq("org_id", orgId))
    await step("organization_members", () => admin.from("organization_members").delete().eq("organization_id", orgId))
    await step("organizations", () => admin.from("organizations").delete().eq("id", orgId))
  }
  for (const id of [ownerId, memberId]) {
    if (id) await step("auth user", () => admin.auth.admin.deleteUser(id))
  }
  if (homeOrgId && homeOrgPriorV2 !== true) {
    // Put the busy sample organisation's switch back as it was.
    if (homeOrgPriorV2 === null) {
      await step("org_features (home)", () =>
        admin.from("org_features").delete().eq("org_id", homeOrgId).eq("feature_key", "experience_v2")
      )
    } else {
      await step("org_features (home)", () =>
        admin
          .from("org_features")
          .upsert(
            { org_id: homeOrgId, feature_key: "experience_v2", enabled: false },
            { onConflict: "org_id,feature_key" }
          )
      )
    }
  }
  if (errors.length) throw new Error(`Cleanup left something behind:\n${errors.join("\n")}`)
}

/** Signs in through the login form in a fresh context (no saved session) and keeps the page per user. */
async function signedIn(browser: Browser, testInfo: TestInfo, email: string, password: string): Promise<Page> {
  const existing = pages.get(email)
  if (existing) return existing
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: { cookies: [], origins: [] },
  })
  contexts.push(context)
  await context.addInitScript(() => window.localStorage.setItem("theme", "light"))
  const page = await context.newPage()
  await page.goto("/login")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(password)
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await page.waitForURL("**/dashboard**", { timeout: 60_000 })
  pages.set(email, page)
  return page
}

const home = (page: Page) => page.getByTestId("home-v2")
const checklist = (page: Page) => page.getByTestId("setup-checklist")
const stepRow = (page: Page, id: "people" | "quickbooks" | "touchpoint") =>
  page.locator(`[data-testid="setup-step"][data-step="${id}"]`)

/** Opens Home and waits until it has finished loading. */
async function openHome(page: Page) {
  await page.goto("/dashboard")
  await expect(home(page)).toBeVisible()
  await expect(home(page)).not.toHaveAttribute("aria-busy", "true")
  await expect(page.getByTestId("home-headline")).toBeVisible()
  await page.waitForLoadState("networkidle")
}

/** Review pictures (not assertions) in both themes at four widths, and no sideways scroll at any of them. */
async function reviewShots(page: Page, name: string) {
  ensureReviewDir()
  const original = page.viewportSize()
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate((dark) => {
      document.documentElement.classList.toggle("dark", dark)
      document.documentElement.style.colorScheme = dark ? "dark" : "light"
    }, theme === "dark")
    await page.waitForTimeout(400) // colour transitions finish before the picture
    for (const width of [375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(checklist(page).or(home(page)).first()).toBeVisible()
      const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
      expect(fits, `no sideways scroll at ${width}px`).toBe(true)
      await reviewShot(page, `home-setup-${name}-${theme}-${width}`, true)
    }
  }
  await page.evaluate(() => {
    document.documentElement.classList.remove("dark")
    document.documentElement.style.colorScheme = "light"
  })
  if (original) await page.setViewportSize(original)
}

test.describe.serial("v2 Home: getting set up", () => {
  test.beforeAll(async () => {
    test.setTimeout(120_000)
    assertLocalStack()

    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: ORG_NAME, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message ?? "no row"}`)
    orgId = (org as { id: string }).id

    ownerId = await createLogin(OWNER_EMAIL, OWNER_PASSWORD)
    await addMember(ownerId, "owner")
    memberId = await createLogin(MEMBER_EMAIL, MEMBER_PASSWORD)
    await addMember(memberId, "member")
    await setFeature(orgId, "experience_v2", true)

    homeOrgId = await homeSampleOrgId()
    if (homeOrgId) homeOrgPriorV2 = await featureState(homeOrgId, "experience_v2")
  })

  test.afterAll(async () => {
    test.setTimeout(120_000)
    try {
      for (const context of contexts) await context.close()
    } finally {
      await cleanup()
    }
  })

  test("brand-new organisation, owner: three open steps and one way in", async ({ browser }, testInfo) => {
    const page = await signedIn(browser, testInfo, OWNER_EMAIL, OWNER_PASSWORD)
    await openHome(page)

    await expect(checklist(page)).toBeVisible()
    await expect(page.getByTestId("setup-count")).toHaveText("0 of 3 done")

    const steps = page.getByTestId("setup-step")
    await expect(steps).toHaveCount(3)
    for (const [i, id] of (["people", "quickbooks", "touchpoint"] as const).entries()) {
      await expect(steps.nth(i)).toHaveAttribute("data-step", id)
      await expect(steps.nth(i)).toHaveAttribute("data-done", "false")
    }

    await expect(page.getByTestId("home-headline")).toContainText("Let's get your people in.")

    const touchpoint = stepRow(page, "touchpoint")
    await expect(touchpoint).toContainText("After your people are in.")
    await expect(touchpoint.locator("button, a")).toHaveCount(0)

    const importButton = page.getByTestId("setup-action-import")
    await expect(importButton).toBeVisible()
    await expect(importButton).toHaveAttribute("href", "/settings?tab=integrations")
    await expect(page.getByRole("button", { name: "Plan the ask" })).toHaveCount(0)
    await expect(page.getByRole("link", { name: "Plan the ask" })).toHaveCount(0)

    await expect(page.getByTestId("setup-action-connect_quickbooks")).toBeVisible()

    // Keyboard: Hide is reachable.
    const hide = page.getByTestId("setup-hide")
    await hide.focus()
    await expect(hide).toBeFocused()

    await reviewShots(page, "new")
  })

  test("member of the same organisation: no Connect button", async ({ browser }, testInfo) => {
    const page = await signedIn(browser, testInfo, MEMBER_EMAIL, MEMBER_PASSWORD)
    await openHome(page)

    await expect(checklist(page)).toBeVisible()
    await expect(page.getByTestId("setup-action-connect_quickbooks")).toHaveCount(0)
    await expect(stepRow(page, "quickbooks").getByText("An owner or admin can connect it.")).toBeVisible()
  })

  test("a first person: the people step is done", async ({ browser }, testInfo) => {
    const { data, error } = await admin
      .from("donors")
      .insert({ org_id: orgId, display_name: "Zz16 First Person", donor_type: "individual" })
      .select("id")
      .single()
    if (error || !data) throw new Error(`donors: ${error?.message ?? "no row"}`)
    donorId = (data as { id: string }).id

    const page = await signedIn(browser, testInfo, OWNER_EMAIL, OWNER_PASSWORD)
    await openHome(page)

    await expect(checklist(page)).toBeVisible()
    await expect(stepRow(page, "people")).toHaveAttribute("data-done", "true")
    await expect(page.getByTestId("setup-count")).toHaveText("1 of 3 done")
    await expect(page.getByTestId("home-headline")).toContainText("Nobody needs you right now.")
    await reviewShots(page, "one-person")
    await expect(page.getByTestId("setup-action-log_touchpoint")).toBeVisible()
  })

  test("Hide is remembered in this browser, per organisation", async ({ browser }, testInfo) => {
    const page = await signedIn(browser, testInfo, OWNER_EMAIL, OWNER_PASSWORD)
    await openHome(page)
    await expect(checklist(page)).toBeVisible()

    await page.getByTestId("setup-hide").click()
    // Keyboard focus stays on the page, on a note a screen reader hears.
    await expect(page.getByText("Getting set up is hidden.")).toBeFocused()
    await expect(checklist(page)).toHaveCount(0)

    await openHome(page)
    await expect(checklist(page)).toHaveCount(0)

    const key = setupHiddenKey(orgId)
    await page.evaluate((k) => window.localStorage.removeItem(k), key)
    await openHome(page)
    await expect(checklist(page)).toBeVisible()
  })

  test("a first touchpoint: the panel goes, QuickBooks or not", async ({ browser }, testInfo) => {
    // Test set-up straight into the table; the app itself writes through logTouchpoint().
    const { error } = await admin.from("interactions").insert({
      donor_id: donorId,
      org_id: orgId,
      created_by: ownerId,
      type: "call",
      direction: "outbound",
      status: "completed",
      subject: "Zz16 first call",
      content: "",
      date: new Date().toISOString(),
    })
    if (error) throw new Error(`interactions: ${error.message}`)

    const page = await signedIn(browser, testInfo, OWNER_EMAIL, OWNER_PASSWORD)
    await openHome(page)
    await expect(checklist(page)).toHaveCount(0)
  })

  test("busy sample organisation: no panel", async ({ page }) => {
    test.skip(!homeOrgId, `"${HOME_SAMPLE_ORG}" is not seeded on this local stack`)

    // Signed in as the seeded owner (the suite's saved session), as home-v2.e2e.ts is.
    const email = process.env.SEED_OWNER_EMAIL?.toLowerCase()
    const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
    if (usersError) throw new Error(usersError.message)
    const seedOwner = users.users.find((u) => u.email?.toLowerCase() === email)
    const { data: membership, error: memberError } = await admin
      .from("organization_members")
      .select("id")
      .eq("organization_id", homeOrgId)
      .eq("user_id", seedOwner?.id ?? "00000000-0000-0000-0000-000000000000")
      .maybeSingle()
    if (memberError) throw new Error(memberError.message)
    test.skip(!membership, `The seeded owner is not a member of "${HOME_SAMPLE_ORG}"; adapt the sign-in to its own owner`)

    await setFeature(homeOrgId, "experience_v2", true)
    await openHome(page)
    // The signed-in organisation really is the busy one.
    await expect(page.locator('[data-slot="sidebar-container"]')).toContainText("Sample Outreach")
    await expect(page.getByTestId("home-headline")).not.toContainText("Let's get your people in.")
    await expect(checklist(page)).toHaveCount(0)
  })

  test("switch off: nothing of v2", async ({ browser }, testInfo) => {
    await setFeature(orgId, "experience_v2", false)
    const page = await signedIn(browser, testInfo, OWNER_EMAIL, OWNER_PASSWORD)
    await page.goto("/dashboard")
    await page.waitForLoadState("networkidle")
    // The v1 dashboard is what loaded, not a blank or broken page.
    await expect(page.getByRole("heading", { name: "Dashboard", exact: true })).toBeVisible()
    await expect(home(page)).toHaveCount(0)
    await expect(checklist(page)).toHaveCount(0)
    await expect(page.locator('[data-ui="v2"]')).toHaveCount(0)
  })
})
