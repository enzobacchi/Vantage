import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, loaded, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Settings, release 3a (`design-system/vantage/pages/settings.md`), against the local
 * stack: the one frame shared with the dashboard, the side list, every page as owner and as member,
 * the old addresses, and review screenshots of every page in light and dark at 1440px and 375px.
 *
 * Writes: a temporary teammate with the `member` role ("zz3a-member@example.test"); the owner's
 * notification choices (read first and put back); nothing on the organisation (a bad tax ID is
 * refused before any write). All of it is undone afterwards, also after a failure.
 * `experience_v2` is left off at the end, as every other suite expects.
 */

const PREFIX = "Zz3a"
const MEMBER = { email: "zz3a-member@example.test", fullName: `${PREFIX} Mira Member` }

const TABS = [
  ["profile", "Profile"],
  ["notifications", "Notifications"],
  ["organization", "Organisation"],
  ["team", "Team"],
  ["billing", "Billing"],
  ["api-keys", "API keys"],
  ["audit-log", "Activity log"],
  ["donation-options", "Funds and categories"],
  ["custom-fields", "Custom fields"],
  ["email-templates", "Email templates"],
  ["year-end", "Year-end statements"],
] as const

let orgId = ""
let ownerId = ""
let memberId = ""
let priorV2: boolean | null = null
let notifySnapshot: Record<string, unknown> | null = null

const settingsNav = (page: Page) => page.getByRole("navigation", { name: "Settings" })
const title = (page: Page) => page.locator("[data-settings-title], [data-testid=settings-page] h1").first()

async function memberContext(browser: Browser): Promise<BrowserContext> {
  assertLocalStack()
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) throw new Error("Set NEXT_PUBLIC_SUPABASE_ANON_KEY (the local stack's) to sign the member in")
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: MEMBER.email })
  const tokenHash = link?.properties?.hashed_token
  if (linkError || !tokenHash) throw new Error(`Could not make a one-time link: ${linkError?.message ?? "no token"}`)
  const jar = new Map<string, string>()
  const client = createServerClient(supabaseUrl, anonKey, {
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
  const { error } = await client.auth.verifyOtp({ type: "email", token_hash: tokenHash })
  if (error) throw new Error(`One-time sign-in failed: ${error.message}`)
  const expires = Math.floor(Date.now() / 1000) + 60 * 60
  return browser.newContext({
    baseURL: BASE_URL,
    storageState: {
      cookies: [...jar].map(([name, value]) => ({
        name,
        value,
        domain: new URL(BASE_URL).hostname,
        path: "/",
        expires,
        httpOnly: false,
        secure: false,
        sameSite: "Lax" as const,
      })),
      origins: [],
    },
  })
}

async function removeMember() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = data.users.find((u) => u.email?.toLowerCase() === MEMBER.email)
  if (!user) return
  await admin.from("organization_members").delete().eq("user_id", user.id)
  await admin.from("notification_preferences").delete().eq("user_id", user.id)
  await admin.auth.admin.deleteUser(user.id)
}

test.describe("Settings v2", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    assertLocalStack()
    ensureReviewDir()
    orgId = await sampleOrgId()
    const { data: feature } = await admin
      .from("org_features")
      .select("enabled")
      .eq("org_id", orgId)
      .eq("feature_key", "experience_v2")
      .maybeSingle()
    priorV2 = (feature as { enabled: boolean } | null)?.enabled ?? null
    const { data: owner } = await admin
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", orgId)
      .eq("role", "owner")
      .order("created_at", { ascending: true })
      .limit(1)
      .single()
    ownerId = (owner as { user_id: string }).user_id
    const { data: prefs } = await admin
      .from("notification_preferences")
      .select("*")
      .eq("org_id", orgId)
      .eq("user_id", ownerId)
      .maybeSingle()
    notifySnapshot = prefs as Record<string, unknown> | null

    await removeMember()
    const { data, error } = await admin.auth.admin.createUser({
      email: MEMBER.email,
      email_confirm: true,
      user_metadata: { full_name: MEMBER.fullName },
    })
    if (error || !data.user) throw new Error(`auth user: ${error?.message}`)
    memberId = data.user.id
    const row = await admin.from("organization_members").insert({
      user_id: memberId,
      organization_id: orgId,
      role: "member",
      tos_accepted_at: new Date().toISOString(),
    })
    if (row.error) throw new Error(`organization_members: ${row.error.message}`)
    await setFeature(orgId, "experience_v2", true)
  })

  test.afterAll(async () => {
    test.setTimeout(60_000)
    assertLocalStack()
    if (!orgId) return
    try {
      await removeMember()
      if (notifySnapshot) {
        await admin.from("notification_preferences").upsert(notifySnapshot, { onConflict: "org_id,user_id" })
      } else {
        await admin.from("notification_preferences").delete().eq("org_id", orgId).eq("user_id", ownerId)
      }
    } finally {
      await setFeature(orgId, "experience_v2", false)
      void priorV2
    }
  })

  test("from 1024px the list sits beside the page, and no tab opens Profile", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/settings")
    await expect(settingsNav(page)).toBeVisible()
    await expect(title(page)).toHaveText("Profile")
    await expect(settingsNav(page).getByRole("link", { name: "Profile" })).toHaveAttribute("aria-current", "page")
    // Connections is in the main menu, not this list; the main menu lights Settings here.
    await expect(settingsNav(page).getByRole("link", { name: "Connections" })).toHaveCount(0)
    await expect(page.getByTestId("profile-role")).toContainText("Owner —")
  })

  test("choosing a row opens its page and moves focus to its title", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/settings?tab=profile")
    for (const [tab, label] of TABS) {
      if (tab === "profile") continue
      await settingsNav(page).getByRole("link", { name: label, exact: true }).click()
      await expect(page).toHaveURL(new RegExp(`tab=${tab}$`))
      await expect(title(page)).toHaveText(label === "Billing" ? /Billing/ : label)
      await expect(title(page)).toBeFocused()
    }
  })

  test("the frame stays mounted between Settings and the dashboard", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/settings?tab=team")
    // Mark the frame's sidebar element; a remounted frame would be a new element without the mark.
    await page.locator('[data-slot="sidebar-container"]').evaluate((el) => el.setAttribute("data-zz3a", "kept"))
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Giving" }).click()
    await expect(page).toHaveURL(/view=donations/)
    await expect(page.locator('[data-slot="sidebar-container"][data-zz3a="kept"]')).toHaveCount(1)
    await page.getByRole("navigation", { name: "Setup" }).getByRole("link", { name: "Settings" }).click()
    await expect(page).toHaveURL(/\/settings$/)
    await expect(page.locator('[data-slot="sidebar-container"][data-zz3a="kept"]')).toHaveCount(1)
  })

  test("on a phone, no tab is the list and a tab is its page with a back link", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await loaded(page, "/settings")
    await expect(settingsNav(page)).toBeVisible()
    await expect(page.getByTestId("settings-page")).toBeHidden()
    await settingsNav(page).getByRole("link", { name: "Team", exact: true }).click()
    await expect(page).toHaveURL(/tab=team$/)
    await expect(settingsNav(page)).toBeHidden()
    const back = page.getByTestId("settings-page").getByRole("link", { name: "Settings" })
    await expect(back).toBeVisible()
    await back.click()
    await expect(page).toHaveURL(/\/settings$/)
    await expect(settingsNav(page)).toBeVisible()
  })

  test("old addresses still land where they should", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/settings?tab=integrations")
    await expect(settingsNav(page)).toHaveCount(0)
    await expect(page.getByRole("heading", { level: 1, name: "Connections" })).toBeVisible()

    await loaded(page, "/settings?tab=billing&card=updated")
    await expect(page.getByTestId("billing-v2")).toBeVisible()
    await expect(settingsNav(page).getByRole("link", { name: "Billing" })).toHaveAttribute("aria-current", "page")

    await loaded(page, "/settings?tab=notifications")
    await expect(title(page)).toHaveText("Notifications")

    await page.goto("/dashboard?view=settings")
    await expect(page).toHaveURL(/\/settings$/)

    await loaded(page, "/settings?tab=nonsense")
    await expect(title(page)).toHaveText("Profile")
  })

  test("My profile in the account menu opens Settings → Profile", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/dashboard")
    await page.locator('[data-slot="sidebar-footer"] button').last().click()
    await page.getByRole("menuitem", { name: "My Profile" }).click()
    await expect(page).toHaveURL(/tab=profile$/)
    await expect(title(page)).toHaveText("Profile")
  })

  test("a notification switch saves on its own and stays after a reload", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/settings?tab=notifications")
    const sw = page.getByRole("switch", { name: "The Monday summary" })
    await expect(sw).toBeVisible()
    const before = (await sw.getAttribute("aria-checked")) === "true"
    await sw.click()
    await expect(sw).toHaveAttribute("aria-checked", String(!before))
    await expect(sw).toContainText(before ? "Off" : "On")
    await page.waitForLoadState("networkidle")
    await loaded(page, "/settings?tab=notifications")
    await expect(page.getByRole("switch", { name: "The Monday summary" })).toHaveAttribute("aria-checked", String(!before))
    // No in-app switches any more.
    await expect(page.getByRole("switch")).toHaveCount(5)
  })

  test("Organisation refuses a tax ID in the wrong shape, before saving anything", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/settings?tab=organization")
    const field = page.getByLabel("Tax ID")
    await expect(field).toBeVisible()
    const was = await field.inputValue()
    await field.fill("123456789")
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.getByText("Write the tax ID as 12-3456789.")).toBeVisible()
    const { data } = await admin.from("organizations").select("tax_id").eq("id", orgId).single()
    expect((data as { tax_id: string | null }).tax_id ?? "").toBe(was)
  })

  test("a member sees only what they can use, with no control that would fail", async ({ browser }) => {
    const context = await memberContext(browser)
    const page = await context.newPage()
    try {
      await page.setViewportSize({ width: 1440, height: 900 })
      await loaded(page, "/settings")
      await expect(settingsNav(page).getByRole("link", { name: "API keys" })).toHaveCount(0)
      await expect(settingsNav(page).getByRole("link", { name: "Activity log" })).toBeVisible()
      await expect(page.getByTestId("profile-role")).toContainText("Member —")

      await loaded(page, "/settings?tab=api-keys")
      await expect(title(page)).toHaveText("Profile")

      await loaded(page, "/settings?tab=organization")
      await expect(page.getByText("Only owners can change these.")).toBeVisible()
      await expect(page.getByRole("button", { name: "Save" })).toHaveCount(0)
      await expect(page.getByRole("button", { name: /Delete this organisation/ })).toHaveCount(0)

      await loaded(page, "/settings?tab=team")
      await expect(page.getByText("Only owners and admins can invite people.")).toBeVisible()
      await expect(page.getByRole("button", { name: "Invite someone" })).toHaveCount(0)
      await expect(page.getByText(/Gmail/)).toHaveCount(0)

      await loaded(page, "/settings?tab=audit-log")
      await expect(page.getByText("Your own changes. Owners and admins see everyone's.")).toBeVisible()
      await reviewShot(page, "settings-member-team-1440")
    } finally {
      await context.close()
    }
  })

  for (const scheme of ["light", "dark"] as const) {
    test(`review screenshots, ${scheme}`, async ({ page }) => {
      test.setTimeout(240_000)
      await page.emulateMedia({ colorScheme: scheme })
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      for (const width of [1440, 375]) {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
        if (width === 375) {
          await loaded(page, "/settings")
          await reviewShot(page, `settings-list-${scheme}-${width}`, true)
        }
        for (const [tab] of TABS) {
          await loaded(page, `/settings?tab=${tab}`)
          await expect(title(page)).toBeVisible()
          await page.waitForTimeout(300)
          await reviewShot(page, `settings-${tab}-${scheme}-${width}`, true)
        }
      }
    })
  }
})
