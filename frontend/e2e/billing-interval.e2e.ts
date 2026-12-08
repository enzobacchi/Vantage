import { randomBytes } from "node:crypto"

import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test"

import { admin, assertLocalStack, ensureReviewDir, reviewShot } from "./v2-helpers"

/**
 * Remembering "Yearly" from the website's pricing page.
 *
 * Covers: signing up from `/signup?plan=growth&interval=annual` picks the
 * Medium size and saves the yearly choice on the new login; Settings → Billing
 * then opens on Annual, and Subscribe asks for the yearly price (the request is
 * answered here and never reaches Stripe); `?interval=monthly` in the address
 * wins over the saved choice; a login with no saved choice opens on Monthly.
 * The plan cards show the website's prices and limits ($590 / $1,490 / $2,490
 * a year, 1,000 / 5,000 / 10,000 donors, Scout 300 / 1,500 / 3,000).
 *
 * Local stack only. Makes its own logins and organisations ("Zz Yearly <time>")
 * and removes them afterwards, also after a failure. Touches no sample data.
 */

const STAMP = Date.now()
const YEARLY_ORG = `Zz Yearly ${STAMP}`
const PLAIN_ORG = `Zz Yearly plain ${STAMP}`
const YEARLY_EMAIL = `zz-yearly-${STAMP}@example.test`
const PLAIN_EMAIL = `zz-yearly-plain-${STAMP}@example.test`
// Generated per run, kept in memory only.
const PASSWORD = randomBytes(18).toString("base64url")

const contexts: BrowserContext[] = []

async function freshPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: { cookies: [], origins: [] },
  })
  contexts.push(context)
  await context.addInitScript(() => window.localStorage.setItem("theme", "light"))
  return context.newPage()
}

async function signIn(page: Page, email: string) {
  await page.goto("/login")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(PASSWORD)
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await page.waitForURL("**/dashboard**", { timeout: 60_000 })
}

/** The login with this address (the local stack holds few, so one page is enough). */
async function findUser(email: string) {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error(`listUsers: ${error.message}`)
  return data.users.find((u) => u.email === email) ?? null
}

/** The organisation a login belongs to, once the app has made it. */
async function orgOf(userId: string): Promise<string> {
  let orgId = ""
  await expect
    .poll(
      async () => {
        const { data, error } = await admin
          .from("organization_members")
          .select("organization_id")
          .eq("user_id", userId)
        if (error) throw new Error(`organization_members: ${error.message}`)
        const rows = (data ?? []) as { organization_id: string }[]
        if (rows.length > 1) console.log(`[billing-interval] ${rows.length} memberships for the new login`)
        orgId = rows[0]?.organization_id ?? ""
        return orgId
      },
      { timeout: 30_000 }
    )
    .not.toBe("")
  return orgId
}

/** Keeps the terms and first-run windows from covering the billing page. */
async function skipFirstRun(userId: string, orgId: string) {
  const now = new Date().toISOString()
  const a = await admin.from("organizations").update({ onboarding_completed_at: now }).eq("id", orgId)
  if (a.error) throw new Error(`organizations: ${a.error.message}`)
  const b = await admin
    .from("organization_members")
    .update({ tos_accepted_at: now })
    .eq("user_id", userId)
    .eq("organization_id", orgId)
  if (b.error) throw new Error(`organization_members: ${b.error.message}`)
}

/** Opens Settings → Billing and waits for the plan status to arrive. */
async function openBilling(page: Page, query = "") {
  const status = page.waitForResponse((r) => r.url().includes("/api/stripe/status") && r.ok())
  await page.goto(`/settings?tab=billing${query}`)
  await status
  await expect(page.getByRole("heading", { name: "Choose a plan" })).toBeVisible()
}

const annualSwitch = (page: Page) => page.getByRole("switch", { name: "Toggle annual billing" })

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
  for (const context of contexts) await context.close().catch(() => {})
  // Found by address and name, not by what the tests recorded, so a run that
  // fails halfway still leaves nothing behind.
  const users = (await Promise.all([findUser(YEARLY_EMAIL), findUser(PLAIN_EMAIL)])).filter((u) => u !== null)
  const orgIds = new Set<string>()
  for (const user of users) {
    const { data } = await admin.from("organization_members").select("organization_id").eq("user_id", user.id)
    for (const row of (data ?? []) as { organization_id: string }[]) orgIds.add(row.organization_id)
  }
  const { data: named } = await admin.from("organizations").select("id").in("name", [YEARLY_ORG, PLAIN_ORG])
  for (const row of (named ?? []) as { id: string }[]) orgIds.add(row.id)
  for (const id of orgIds) {
    await step("subscriptions", () => admin.from("subscriptions").delete().eq("org_id", id))
    await step("audit_logs", () => admin.from("audit_logs").delete().eq("org_id", id))
    await step("organization_members", () => admin.from("organization_members").delete().eq("organization_id", id))
    await step("organizations", () => admin.from("organizations").delete().eq("id", id))
  }
  for (const user of users) await step("auth user", () => admin.auth.admin.deleteUser(user.id))
  if (errors.length) throw new Error(`Cleanup left something behind:\n${errors.join("\n")}`)
}

test.describe.serial("billing: remembering Yearly from the website", () => {
  let yearlyPage: Page

  test.beforeAll(() => {
    assertLocalStack()
  })

  test.afterAll(async () => {
    await cleanup()
  })

  test("signing up from the yearly link saves the choice", async ({ browser }, testInfo) => {
    test.setTimeout(120_000)
    const page = await freshPage(browser, testInfo)
    yearlyPage = page
    await page.goto("/signup?plan=growth&interval=annual")

    await expect(page.getByRole("radio", { name: /Medium/ })).toHaveAttribute("aria-checked", "true")

    await page.getByLabel("Your name").fill("Zz Yearly")
    await page.getByLabel("Organisation or ministry name").fill(YEARLY_ORG)
    await page.getByLabel("Email").fill(YEARLY_EMAIL)
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
    await page.getByLabel("Confirm password").fill(PASSWORD)
    await page.getByRole("button", { name: "Create account" }).click()
    await page.waitForURL("**/dashboard**", { timeout: 60_000 })

    const user = await findUser(YEARLY_EMAIL)
    expect(user, "the signup made a login").not.toBeNull()
    expect(user!.user_metadata?.billing_interval).toBe("annual")
    expect(user!.user_metadata?.trial_tier).toBe("growth")

    const orgId = await orgOf(user!.id)
    await skipFirstRun(user!.id, orgId)
  })

  test("billing opens on Annual and Subscribe asks for the yearly price", async () => {
    const page = yearlyPage
    await openBilling(page)
    await expect(annualSwitch(page)).toHaveAttribute("aria-checked", "true")
    // The new prices and limits, as the website shows them.
    const growth = page.locator('[data-slot="card"]').filter({ hasText: "For growing organizations" })
    await expect(growth).toContainText("$1,490")
    await expect(growth).toContainText("a year")
    await expect(growth).toContainText("Instead of $1,788 paid monthly")
    await expect(growth).toContainText("Up to 5,000 donors")
    await expect(growth).toContainText("Scout, up to 1,500 messages a month")
    const starter = page.locator('[data-slot="card"]').filter({ hasText: "For small nonprofits" })
    await expect(starter).toContainText("$590")
    await expect(starter).toContainText("Up to 1,000 donors")
    const pro = page.locator('[data-slot="card"]').filter({ hasText: "For large ministries" })
    await expect(pro).toContainText("$2,490")
    await expect(pro).toContainText("Scout, up to 3,000 messages a month")
    await expect(page.getByText("2 months free")).toBeVisible()

    ensureReviewDir()
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((dark) => {
        document.documentElement.classList.toggle("dark", dark)
        document.documentElement.style.colorScheme = dark ? "dark" : "light"
      }, theme === "dark")
      await page.waitForTimeout(400) // colour transitions finish before the picture
      await reviewShot(page, `billing-opens-on-annual-${theme}`, true)
    }

    // Answered here, so nothing reaches Stripe.
    let sent: unknown = null
    await page.route("**/api/stripe/checkout", async (route) => {
      sent = route.request().postDataJSON()
      await route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Test only" }) })
    })
    await page
      .locator('[data-slot="card"]')
      .filter({ hasText: "For growing organizations" })
      .getByRole("button", { name: "Subscribe" })
      .click()
    await expect.poll(() => sent).toEqual({ plan: "growth", interval: "annual" })
  })

  test("the address's interval wins over the saved choice", async () => {
    const page = yearlyPage
    await openBilling(page, "&interval=monthly")
    await expect(annualSwitch(page)).toHaveAttribute("aria-checked", "false")
    const growth = page.locator('[data-slot="card"]').filter({ hasText: "For growing organizations" })
    await expect(growth).toContainText("$149")
    await expect(growth).toContainText("a month")
    await expect(growth).toContainText("or $1,490 a year")
  })

  test("a login with no saved choice opens on Monthly", async ({ browser }, testInfo) => {
    test.setTimeout(120_000)
    const { data, error } = await admin.auth.admin.createUser({
      email: PLAIN_EMAIL,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { org_name: PLAIN_ORG, trial_tier: "essentials" },
    })
    if (error || !data.user) throw new Error(`createUser: ${error?.message ?? "no user"}`)

    const page = await freshPage(browser, testInfo)
    await signIn(page, PLAIN_EMAIL)
    const orgId = await orgOf(data.user.id)
    await skipFirstRun(data.user.id, orgId)

    await openBilling(page)
    await expect(annualSwitch(page)).toHaveAttribute("aria-checked", "false")

    // Switching by hand still works.
    await annualSwitch(page).click()
    await expect(annualSwitch(page)).toHaveAttribute("aria-checked", "true")
  })
})
