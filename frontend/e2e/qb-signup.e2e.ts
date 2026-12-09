import { randomBytes } from "node:crypto"

import { expect, test, type BrowserContext } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { encrypt } from "@/lib/encryption"

import { BASE_URL } from "./env"
import { admin, assertLocalStack } from "./v2-helpers"

/**
 * Signing up after "Sign in with QuickBooks" (signed out). The QuickBooks callback leaves a
 * cookie naming an unclaimed "Default Organization" holding the company; the new login must end
 * up in that one organisation, renamed to what they typed, on the trial at the size they picked.
 *
 * Covers both ways a new sign-up gets a session:
 * - the signup form, when no email confirmation is needed (the form claims it before the dashboard);
 * - an emailed link through /auth/callback, as after email confirmation. The dashboard used to make
 *   the login its own organisation before the claim, leaving it in two.
 *
 * The QuickBooks sign-in itself cannot run locally: the waiting organisation is made directly and
 * the cookie sealed with the app's own key, as the callback does. The welcome emails are
 * unit-tested (app/api/auth/link-pending-org/route.test.ts); these addresses end in .test.
 *
 * Local stack only (it reads the confirmation email from the stack's Mailpit). Makes its own
 * logins and organisations ("Zz QB signup <time>", realms "zz-realm-<time>-...") and removes them
 * afterwards, also after a failure. Touches no sample data.
 */

const STAMP = Date.now()
const FORM_ORG = `Zz QB signup form ${STAMP}`
const LINK_ORG = `Zz QB signup link ${STAMP}`
const FORM_EMAIL = `zz-qb-signup-form-${STAMP}@example.test`
const LINK_EMAIL = `zz-qb-signup-link-${STAMP}@example.test`
const FORM_REALM = `zz-realm-${STAMP}-form`
const LINK_REALM = `zz-realm-${STAMP}-link`
// Generated per run, kept in memory only.
const PASSWORD = randomBytes(18).toString("base64url")
const MAILPIT = "http://127.0.0.1:55324"

const contexts: BrowserContext[] = []

/** A "Default Organization" as the signed-out QuickBooks callback leaves it: a realm, no members. */
async function makePendingOrg(realm: string): Promise<string> {
  const { data, error } = await admin
    .from("organizations")
    .insert({ name: "Default Organization", qb_realm_id: realm })
    .select("id")
    .single()
  if (error || !data) throw new Error(`organizations: ${error?.message ?? "no row"}`)
  return (data as { id: string }).id
}

function pendingCookie(orgId: string) {
  return {
    name: "qb_pending_org_id",
    value: encrypt(orgId),
    // Host-only, as the QuickBooks callback sets it (a domain cookie would not match its removal).
    url: BASE_URL,
    expires: Math.floor(Date.now() / 1000) + 900,
    httpOnly: true,
    secure: false,
    sameSite: "Lax" as const,
  }
}

async function findUser(email: string) {
  const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) throw new Error(`listUsers: ${error.message}`)
  return data.users.find((u) => u.email === email) ?? null
}

async function membershipsOf(userId: string) {
  const { data, error } = await admin
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", userId)
  if (error) throw new Error(`organization_members: ${error.message}`)
  return (data ?? []) as { organization_id: string; role: string }[]
}

async function orgName(orgId: string) {
  const { data } = await admin.from("organizations").select("name").eq("id", orgId).single()
  return (data as { name: string } | null)?.name
}

async function subscriptionOf(orgId: string) {
  const { data } = await admin
    .from("subscriptions")
    .select("plan_id, status, trial_tier")
    .eq("org_id", orgId)
    .maybeSingle()
  return data as { plan_id: string; status: string; trial_tier: string | null } | null
}

/** The sign-in link the stack emailed to this address (Mailpit), waiting for it to arrive. */
async function emailedLink(email: string): Promise<string> {
  for (let i = 0; i < 50; i++) {
    const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    const { messages } = (await search.json()) as { messages: { ID: string }[] }
    if (messages.length > 0) {
      const message = (await (await fetch(`${MAILPIT}/api/v1/message/${messages[0].ID}`)).json()) as {
        HTML: string
        Text: string
      }
      const found = `${message.Text}\n${message.HTML}`.match(/https?:\/\/[^\s"'<>]*\/auth\/v1\/verify[^\s"'<>)]*/)
      if (!found) throw new Error("no sign-in link in the email")
      return found[0].replace(/&amp;/g, "&")
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error(`no email arrived for ${email}`)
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
  // Found by address, realm and name, so a run that fails halfway still leaves nothing behind.
  const users = (await Promise.all([findUser(FORM_EMAIL), findUser(LINK_EMAIL)])).filter((u) => u !== null)
  const orgIds = new Set<string>()
  for (const user of users) for (const m of await membershipsOf(user.id)) orgIds.add(m.organization_id)
  const { data: byRealm } = await admin.from("organizations").select("id").in("qb_realm_id", [FORM_REALM, LINK_REALM])
  for (const row of (byRealm ?? []) as { id: string }[]) orgIds.add(row.id)
  const { data: byName } = await admin.from("organizations").select("id").in("name", [FORM_ORG, LINK_ORG])
  for (const row of (byName ?? []) as { id: string }[]) orgIds.add(row.id)
  for (const id of orgIds) {
    await step("subscriptions", () => admin.from("subscriptions").delete().eq("org_id", id))
    await step("org_features", () => admin.from("org_features").delete().eq("org_id", id))
    await step("audit_logs", () => admin.from("audit_logs").delete().eq("org_id", id))
    await step("organization_members", () => admin.from("organization_members").delete().eq("organization_id", id))
    await step("organizations", () => admin.from("organizations").delete().eq("id", id))
  }
  for (const user of users) await step("auth user", () => admin.auth.admin.deleteUser(user.id))
  for (const email of [FORM_EMAIL, LINK_EMAIL]) {
    await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`, { method: "DELETE" }).catch(
      () => {}
    )
  }
  if (errors.length) throw new Error(`Cleanup left something behind:\n${errors.join("\n")}`)
}

test.describe.serial("signing up after Sign in with QuickBooks", () => {
  test.beforeAll(() => {
    assertLocalStack()
    if (!process.env.ENCRYPTION_KEY) throw new Error("Set ENCRYPTION_KEY (the same one the dev server uses)")
  })

  test.afterAll(async () => {
    await cleanup()
  })

  test("the signup form claims the QuickBooks organisation: one organisation, renamed, on the trial", async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const pendingOrgId = await makePendingOrg(FORM_REALM)
    const context = await browser.newContext({
      baseURL: BASE_URL,
      storageState: { cookies: [], origins: [] },
    })
    contexts.push(context)
    await context.addCookies([pendingCookie(pendingOrgId)])
    const page = await context.newPage()

    await page.goto("/signup")
    await page.getByLabel("Your name").fill("Zz QB Signup")
    await page.getByLabel("Organisation or ministry name").fill(FORM_ORG)
    await page.getByLabel("Email").fill(FORM_EMAIL)
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD)
    await page.getByLabel("Confirm password").fill(PASSWORD)
    await page.getByRole("button", { name: "Create account" }).click()
    await page.waitForURL("**/dashboard**", { timeout: 60_000 })
    await page.waitForLoadState("networkidle")

    const user = await findUser(FORM_EMAIL)
    expect(user, "the new login").not.toBeNull()
    expect(await membershipsOf(user!.id)).toEqual([{ organization_id: pendingOrgId, role: "owner" }])
    expect(await orgName(pendingOrgId)).toBe(FORM_ORG)
    const sub = await subscriptionOf(pendingOrgId)
    expect(sub).toMatchObject({ plan_id: "trial", status: "trialing" })
    expect(sub?.trial_tier).toBe(user!.user_metadata?.trial_tier)
    expect(sub?.trial_tier, "the size picked at signup").not.toBeNull()
    expect((await context.cookies()).some((c) => c.name === "qb_pending_org_id"), "pending cookie dropped").toBe(false)
  })

  test("an emailed link through /auth/callback claims it before the dashboard: one organisation", async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const pendingOrgId = await makePendingOrg(LINK_REALM)
    // A confirmed sign-up that has never been signed in, so it has no organisation yet.
    const { data: made, error: makeError } = await admin.auth.admin.createUser({
      email: LINK_EMAIL,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { full_name: "Zz QB Signup", org_name: LINK_ORG, trial_tier: "growth" },
    })
    if (makeError || !made.user) throw new Error(`createUser: ${makeError?.message ?? "no user"}`)
    const userId = made.user.id

    // Ask for an emailed link the way the browser does (PKCE): the code verifier lands in this jar
    // and goes into the browser, which is what lets /auth/callback exchange the code.
    const jar = new Map<string, string>()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "",
      {
        cookies: {
          getAll: () => [...jar].map(([name, value]) => ({ name, value })),
          setAll: (list) => {
            for (const { name, value } of list) {
              if (value) jar.set(name, value)
              else jar.delete(name)
            }
          },
        },
      }
    )
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email: LINK_EMAIL,
      options: { shouldCreateUser: false, emailRedirectTo: `${BASE_URL}/auth/callback` },
    })
    if (otpError) throw new Error(`signInWithOtp: ${otpError.message}`)

    // Follow the link only as far as the code: the stack may send it to its own site address.
    const verify = await fetch(await emailedLink(LINK_EMAIL), { redirect: "manual" })
    const code = new URL(verify.headers.get("location") ?? "", "http://unset").searchParams.get("code")
    expect(code, "the code in the link's redirect").toBeTruthy()

    const domain = new URL(BASE_URL).hostname
    const context = await browser.newContext({
      baseURL: BASE_URL,
      storageState: {
        cookies: [
          ...[...jar].map(([name, value]) => ({
            name,
            value,
            domain,
            path: "/",
            expires: Math.floor(Date.now() / 1000) + 3600,
            httpOnly: false,
            secure: false,
            sameSite: "Lax" as const,
          })),
        ],
        origins: [],
      },
    })
    contexts.push(context)
    await context.addCookies([pendingCookie(pendingOrgId)])
    const page = await context.newPage()

    await page.goto(`/auth/callback?code=${encodeURIComponent(code!)}`)
    await page.waitForURL("**/dashboard**", { timeout: 60_000 })
    await page.waitForLoadState("networkidle")
    // Give anything the dashboard starts after loading (PendingOrgLinker) time to land.
    await page.waitForTimeout(2_000)

    expect(await membershipsOf(userId), "memberships after confirming").toEqual([
      { organization_id: pendingOrgId, role: "owner" },
    ])
    expect(await orgName(pendingOrgId)).toBe(LINK_ORG)
    expect(await subscriptionOf(pendingOrgId)).toMatchObject({
      plan_id: "trial",
      status: "trialing",
      trial_tier: "growth",
    })
    expect((await context.cookies()).some((c) => c.name === "qb_pending_org_id"), "pending cookie dropped").toBe(false)
  })
})
