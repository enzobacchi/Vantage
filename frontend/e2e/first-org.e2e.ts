import { randomBytes } from "node:crypto"

import { expect, test, type BrowserContext } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { BASE_URL } from "./env"
import { admin, assertLocalStack } from "./v2-helpers"

/**
 * A brand-new login gets exactly one organisation on its first sign-in.
 *
 * The first page load asks several server calls in parallel "which organisation is this?" (the
 * dashboard frame, /api/stripe/status, the billing lookups). Each used to find no membership and
 * create its own organisation, so a new login could start in two or more. Covers: many parallel
 * first requests from one login, and a real first sign-in through /login.
 *
 * Local stack only. Makes its own logins and organisations ("Zz First org <time>") and removes them
 * afterwards, also after a failure. Touches no sample data.
 */

const STAMP = Date.now()
const RACE_ORG = `Zz First org race ${STAMP}`
const LOGIN_ORG = `Zz First org login ${STAMP}`
const RACE_EMAIL = `zz-first-org-race-${STAMP}@example.test`
const LOGIN_EMAIL = `zz-first-org-login-${STAMP}@example.test`
// Generated per run, kept in memory only.
const PASSWORD = randomBytes(18).toString("base64url")
const PARALLEL = 8

const contexts: BrowserContext[] = []

async function makeLogin(email: string, orgName: string): Promise<string> {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: "Zz First Org", org_name: orgName },
  })
  if (error || !data.user) throw new Error(`createUser: ${error?.message ?? "no user"}`)
  return data.user.id
}

/** The login's session as the app's cookies, signed in with the password (no page load). */
async function sessionCookies(email: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? ""
  if (!anonKey) throw new Error("Set NEXT_PUBLIC_SUPABASE_ANON_KEY (the local stack's)")
  const jar = new Map<string, string>()
  const client = createServerClient(url, anonKey, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => {
        for (const { name, value } of list) {
          if (value) jar.set(name, value)
          else jar.delete(name)
        }
      },
    },
  })
  const { error } = await client.auth.signInWithPassword({ email, password: PASSWORD })
  if (error) throw new Error(`signInWithPassword: ${error.message}`)
  const domain = new URL(BASE_URL).hostname
  return [...jar].map(([name, value]) => ({
    name,
    value,
    domain,
    path: "/",
    expires: Math.floor(Date.now() / 1000) + 3600,
    httpOnly: false,
    secure: false,
    sameSite: "Lax" as const,
  }))
}

async function membershipsOf(userId: string): Promise<string[]> {
  const { data, error } = await admin
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userId)
  if (error) throw new Error(`organization_members: ${error.message}`)
  return ((data ?? []) as { organization_id: string }[]).map((r) => r.organization_id)
}

async function findUser(email: string) {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error(`listUsers: ${error.message}`)
  return data.users.find((u) => u.email === email) ?? null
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
  // Found by address and name, not by what the tests recorded, so a run that fails halfway
  // still leaves nothing behind.
  const users = (await Promise.all([findUser(RACE_EMAIL), findUser(LOGIN_EMAIL)])).filter((u) => u !== null)
  const orgIds = new Set<string>()
  for (const user of users) for (const id of await membershipsOf(user.id)) orgIds.add(id)
  const { data: named } = await admin.from("organizations").select("id").in("name", [RACE_ORG, LOGIN_ORG])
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

test.describe.serial("a new login's first organisation", () => {
  test.beforeAll(() => {
    assertLocalStack()
  })

  test.afterAll(async () => {
    await cleanup()
  })

  test("parallel first requests make one organisation", async ({ browser }) => {
    test.setTimeout(90_000)
    const userId = await makeLogin(RACE_EMAIL, RACE_ORG)
    const context = await browser.newContext({
      baseURL: BASE_URL,
      storageState: { cookies: await sessionCookies(RACE_EMAIL), origins: [] },
    })
    contexts.push(context)

    // No page has loaded for this login yet, so these parallel calls are its very first.
    const responses = await Promise.all(
      Array.from({ length: PARALLEL }, () => context.request.get("/api/stripe/status"))
    )
    for (const r of responses) expect(r.status(), await r.text()).toBe(200)

    const orgIds = await membershipsOf(userId)
    expect(orgIds, "memberships after the first requests").toHaveLength(1)
    const { data: named } = await admin.from("organizations").select("id").eq("name", RACE_ORG)
    expect(named ?? [], "organisations made for the login").toHaveLength(1)

    // The organisation is set up as a first organisation: owner, on the trial.
    const { data: member } = await admin
      .from("organization_members")
      .select("role")
      .eq("user_id", userId)
      .single()
    expect(member?.role).toBe("owner")
    const { data: sub } = await admin.from("subscriptions").select("plan_id, status").eq("org_id", orgIds[0]).single()
    expect(sub).toMatchObject({ plan_id: "trial", status: "trialing" })
  })

  test("first sign-in through /login lands in one organisation", async ({ browser }) => {
    test.setTimeout(120_000)
    const userId = await makeLogin(LOGIN_EMAIL, LOGIN_ORG)
    const context = await browser.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } })
    contexts.push(context)
    const page = await context.newPage()

    await page.goto("/login")
    await page.getByLabel("Email").fill(LOGIN_EMAIL)
    await page.getByLabel("Password").fill(PASSWORD)
    await page.getByRole("button", { name: "Sign in", exact: true }).click()
    await page.waitForURL("**/dashboard**", { timeout: 60_000 })
    await page.waitForLoadState("networkidle")

    await expect.poll(() => membershipsOf(userId), { timeout: 15_000 }).not.toHaveLength(0)
    expect(await membershipsOf(userId), "memberships after the first sign-in").toHaveLength(1)
    const { data: named } = await admin.from("organizations").select("id").eq("name", LOGIN_ORG)
    expect(named ?? [], "organisations made for the login").toHaveLength(1)

    // Every new organisation starts on v2, and its frame has the v2 look. With the terms accepted,
    // the old v1 setup wizard does not open over it; Home's "Getting set up" is the guide instead.
    // (Opened by address: on a cold dev server the very first load can land on /login?next=…,
    // which the waitForURL above also matches.)
    const { error: tosError } = await admin
      .from("organization_members")
      .update({ tos_accepted_at: new Date().toISOString() })
      .eq("user_id", userId)
    expect(tosError).toBeNull()
    await page.goto("/dashboard")
    await page.waitForLoadState("networkidle")
    expect(new URL(page.url()).pathname).toBe("/dashboard")
    await expect(page.locator('main [data-ui="v2"], [data-ui="v2"] main').first()).toBeAttached()
    await expect(page.getByRole("heading", { name: "Getting set up" })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await page.screenshot({ path: "e2e/.v2-review/first-screen-new-account.png" })
  })
})
