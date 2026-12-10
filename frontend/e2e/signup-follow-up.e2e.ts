import { randomBytes } from "node:crypto"

import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from "@playwright/test"

import { admin, assertLocalStack, ensureReviewDir, reviewShot } from "./v2-helpers"

/**
 * Following up with new signups, slice 1 (docs/superpowers/specs/2026-12-08-signup-follow-up-design.md).
 *
 * Covers: the new-organisation signup asks for an optional phone number and saves a tidied copy
 * on the login; leaving it blank saves nothing; someone joining a team is not asked; the photo in
 * Enzo's welcome email is served without signing in. The emails themselves are unit-tested
 * (lib/signup-follow-up); these addresses end in .test, so none is sent.
 *
 * Local stack only. Makes its own logins and organisations ("Zz Signup <time>") and removes them
 * afterwards, also after a failure. Touches no sample data.
 */

const STAMP = Date.now()
const PHONE_ORG = `Zz Signup phone ${STAMP}`
const PLAIN_ORG = `Zz Signup plain ${STAMP}`
const PHONE_EMAIL = `zz-signup-phone-${STAMP}@example.test`
const PLAIN_EMAIL = `zz-signup-plain-${STAMP}@example.test`
// Generated per run, kept in memory only.
const PASSWORD = randomBytes(18).toString("base64url")

const contexts: BrowserContext[] = []

async function freshPage(browser: Browser, testInfo: TestInfo): Promise<Page> {
  const context = await browser.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: { cookies: [], origins: [] },
  })
  contexts.push(context)
  return context.newPage()
}

async function findUser(email: string) {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error(`listUsers: ${error.message}`)
  return data.users.find((u) => u.email === email) ?? null
}

async function signUp(page: Page, org: string, email: string, phone: string) {
  await page.goto("/signup")
  await page.getByLabel("Your name").fill("Zz Signup")
  await page.getByLabel("Organisation or ministry name").fill(org)
  await page.getByLabel("Email").fill(email)
  if (phone) await page.getByLabel("Phone (optional)").fill(phone)
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
  await page.getByLabel("Confirm password").fill(PASSWORD)
  await page.getByRole("button", { name: "Create account" }).click()
  await page.waitForURL("**/dashboard**", { timeout: 60_000 })
}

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
  // Found by address and name, so a run that fails halfway still leaves nothing behind.
  const users = (await Promise.all([findUser(PHONE_EMAIL), findUser(PLAIN_EMAIL)])).filter((u) => u !== null)
  const orgIds = new Set<string>()
  for (const user of users) {
    const { data } = await admin.from("organization_members").select("organization_id").eq("user_id", user.id)
    for (const row of (data ?? []) as { organization_id: string }[]) orgIds.add(row.organization_id)
  }
  const { data: named } = await admin.from("organizations").select("id").in("name", [PHONE_ORG, PLAIN_ORG])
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

test.describe.serial("signup: following up with new signups", () => {
  test.beforeAll(() => {
    assertLocalStack()
    ensureReviewDir()
  })

  test.afterAll(async () => {
    await cleanup()
  })

  test("the optional phone number is saved, tidied, on the new login", async ({ browser }, testInfo) => {
    test.setTimeout(120_000)
    const page = await freshPage(browser, testInfo)
    await page.goto("/signup")
    const phone = page.getByLabel("Phone (optional)")
    await expect(phone).toBeVisible()
    await expect(phone).toHaveAttribute("type", "tel")
    await expect(phone).not.toHaveAttribute("required", /.*/)
    await expect(page.getByText("If you'd like a hand getting set up.")).toBeVisible()
    await phone.fill("(269) 555-0100 <b>")
    await reviewShot(page, "signup-phone-field", true)

    await signUp(page, PHONE_ORG, PHONE_EMAIL, "(269) 555-0100 <b>")
    const user = await findUser(PHONE_EMAIL)
    expect(user, "the signup made a login").not.toBeNull()
    expect(user!.user_metadata?.phone).toBe("(269) 555-0100")
  })

  test("leaving it blank saves no phone", async ({ browser }, testInfo) => {
    test.setTimeout(120_000)
    const page = await freshPage(browser, testInfo)
    await signUp(page, PLAIN_ORG, PLAIN_EMAIL, "")
    const user = await findUser(PLAIN_EMAIL)
    expect(user, "the signup made a login").not.toBeNull()
    expect(user!.user_metadata?.phone).toBeUndefined()
  })

  test("someone joining a team is not asked for a phone", async ({ browser }, testInfo) => {
    const page = await freshPage(browser, testInfo)
    await page.goto(`/signup?next=${encodeURIComponent("/join?token=zz-not-a-token")}`)
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible()
    await expect(page.getByLabel("Phone (optional)")).toHaveCount(0)
  })

  test("the photo in Enzo's email loads without signing in", async ({ browser }, testInfo) => {
    const page = await freshPage(browser, testInfo)
    const response = await page.request.get("/email/enzo.jpg")
    expect(response.status()).toBe(200)
    expect(response.headers()["content-type"]).toContain("image/jpeg")
  })
})
