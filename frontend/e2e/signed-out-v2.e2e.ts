import { randomBytes, randomUUID } from "node:crypto"
import { mkdirSync } from "node:fs"

import { expect, test, type Page } from "@playwright/test"

import {
  confirmSignupEmailHtml,
  teamInviteEmailHtml,
} from "@/lib/signed-out/email-layout"
import {
  milestoneEmailHtml,
  newDonationEmailHtml,
  passwordResetEmailHtml,
  systemAlertEmailHtml,
  teamActivityEmailHtml,
  trialEndingEmailHtml,
  weeklyDigestEmailHtml,
  welcomeTrialEmailHtml,
} from "@/lib/email-templates"
import { quickBooksNotice } from "@/lib/signed-out/messages"

import { BASE_URL, SAMPLE_ORG_NAME } from "./env"
import { admin, assertLocalStack, REVIEW_DIR, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * The signed-out pages in the new look: sign-in, sign-up, forgot and reset password,
 * invitation, not found, and the emails.
 *
 * Local stack only. Makes its own organisation "Zz21 Old Look" (no `experience_v2`) with one
 * login, a second login in the sample organisation, and one invitation; removes all of it
 * afterwards. Never creates an account (team-invite.e2e.ts does). Turns the sample
 * organisation's `experience_v2` on only inside the one test that needs it.
 */

test.use({ storageState: { cookies: [], origins: [] } }) // signed out

const STAMP = randomBytes(4).toString("hex")
const OLD_ORG_NAME = "Zz21 Old Look"
const V1_EMAIL = `zz21-v1-${STAMP}@sample.local`
const V2_EMAIL = `zz21-v2-${STAMP}@sample.local`
const INVITED_EMAIL = `zz21-invited-${STAMP}@sample.local`
const NOBODY_EMAIL = `zz21-nobody-${STAMP}@sample.local`
let v1Password = `Pw-${randomBytes(12).toString("base64url")}`
const V2_PASSWORD = `Pw-${randomBytes(12).toString("base64url")}`
const INVITE_TOKEN = randomUUID()

let sampleId = ""
let oldOrgId = ""
const userIds: string[] = []

async function createLogin(email: string, password: string, orgId: string, role: "owner" | "member") {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true })
  if (error || !data.user) throw new Error(`createUser: ${error?.message ?? "no user"}`)
  userIds.push(data.user.id)
  const { error: memberError } = await admin.from("organization_members").insert({
    user_id: data.user.id,
    organization_id: orgId,
    role,
    tos_accepted_at: new Date().toISOString(), // otherwise the terms window covers the page
  })
  if (memberError) throw new Error(`organization_members: ${memberError.message}`)
}

/** Signs in through the form and waits for the dashboard (only the address is checked after). */
async function signInThroughForm(page: Page, email: string, password: string) {
  await page.goto("/login")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(password)
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 })
}

test.beforeAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  sampleId = await sampleOrgId()

  const { data: org, error } = await admin
    .from("organizations")
    .insert({ name: OLD_ORG_NAME, onboarding_completed_at: new Date().toISOString() })
    .select("id")
    .single()
  if (error || !org) throw new Error(`organizations: ${error?.message ?? "no row"}`)
  oldOrgId = (org as { id: string }).id

  await createLogin(V1_EMAIL, v1Password, oldOrgId, "owner")
  await createLogin(V2_EMAIL, V2_PASSWORD, sampleId, "member")

  const { error: inviteError } = await admin.from("invitations").insert({
    organization_id: sampleId,
    email: INVITED_EMAIL,
    role: "member",
    token: INVITE_TOKEN,
    expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
  })
  if (inviteError) throw new Error(`invitations: ${inviteError.message}`)
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  const errors: string[] = []
  const step = async (label: string, run: () => PromiseLike<{ error: { message: string } | null }>) => {
    try {
      const { error } = await run()
      if (error) errors.push(`${label}: ${error.message}`)
    } catch (e) {
      errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  await step("invitations", () => admin.from("invitations").delete().eq("token", INVITE_TOKEN))
  if (oldOrgId) {
    // Opening the dashboard may have made rows of its own for the temporary organisation.
    for (const table of ["subscription_usage", "subscriptions", "org_features", "audit_logs"]) {
      await step(table, () => admin.from(table).delete().eq("org_id", oldOrgId))
    }
    await step("members (old look)", () => admin.from("organization_members").delete().eq("organization_id", oldOrgId))
    await step("organizations", () => admin.from("organizations").delete().eq("id", oldOrgId))
  }
  for (const id of userIds) {
    await step("members", () => admin.from("organization_members").delete().eq("user_id", id))
    await step("auth user", () => admin.auth.admin.deleteUser(id))
  }
  if (errors.length) throw new Error(`Cleanup left something behind:\n${errors.join("\n")}`)
})

const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

test("the sign-in page wears the new look", async ({ page }) => {
  await page.goto("/login")
  await expect(page.locator("html")).toHaveAttribute("data-ui", "v2")
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  const family = await page.locator("h1").evaluate((el) => getComputedStyle(el).fontFamily)
  expect(family).toMatch(/Jakarta/i)
  const signIn = page.getByRole("button", { name: "Sign in", exact: true })
  await expect(signIn).toHaveCSS("background-color", "rgb(49, 46, 129)")

  const gradients = await page.evaluate(() =>
    [...document.querySelectorAll("*")]
      .filter((el) => getComputedStyle(el).backgroundImage.includes("gradient"))
      .map((el) => el.tagName)
  )
  expect(gradients, "no gradients on the page").toEqual([])

  await expect(page.getByText("See who needs you.")).toBeVisible()
  await expect(page.locator('img[src*="vantage-wordmark"]')).toHaveCount(0)
  await expect(page.getByRole("link", { name: "Forgot your password?" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Start a free trial" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Terms", exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Privacy", exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Sign in with QuickBooks" })).toHaveAttribute("href", "/api/quickbooks/auth")
})

test("a wrong password says so in plain words", async ({ page }) => {
  await page.goto("/login")
  await page.getByLabel("Email").fill(V1_EMAIL)
  await page.getByLabel("Password").fill("not-the-password")
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await expect(page.getByText("That email and password don't match. Try again, or reset your password.")).toBeVisible()
})

test("the QuickBooks notices show their sentences", async ({ page }) => {
  const cases: Array<[string, string | null, string | null]> = [
    ["?error=qb_not_configured", null, "qb_not_configured"],
    ["?error=qb_state", null, "qb_state"],
    ["?error=qb_realm_claimed", null, "qb_realm_claimed"],
    ["?error=qb_error", null, "qb_error"],
    ["?qb=1", "1", null],
  ]
  for (const [query, qb, error] of cases) {
    const notice = quickBooksNotice(qb, error)
    expect(notice, query).not.toBeNull()
    await page.goto(`/login${query}`)
    await expect(page.getByText(notice!.text), query).toBeVisible()
  }
})

test("Show / Hide on the password", async ({ page }) => {
  await page.goto("/login")
  await expect(page.getByLabel("Password")).toHaveCount(1)
  const input = page.locator("#password")
  await expect(input).toHaveAttribute("type", "password")
  await page.getByRole("button", { name: "Show" }).click()
  await expect(input).toHaveAttribute("type", "text")
  const hide = page.getByRole("button", { name: "Hide" })
  await expect(hide).toHaveAttribute("aria-pressed", "true")
  await hide.click()
  await expect(input).toHaveAttribute("type", "password")
})

test("an old-look organisation stays old after sign-in", async ({ page }) => {
  await signInThroughForm(page, V1_EMAIL, v1Password)
  await page.waitForLoadState("networkidle")
  const ui = await page.evaluate(() => document.documentElement.dataset.ui)
  expect(ui).toBeUndefined()

  // The not-found page wears the new look for everyone; leaving it must take the look off again.
  await page.goto("/dashboard/zz21-no-such-page")
  await expect(page.getByText("We couldn't find that page")).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("data-ui", "v2")
  await page.getByRole("link", { name: "Go to Vantage" }).click()
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 60_000 })
  await page.waitForLoadState("networkidle")
  expect(await page.evaluate(() => document.documentElement.dataset.ui)).toBeUndefined()
})

test("a new-look organisation gets the new look after sign-in", async ({ page }) => {
  await setFeature(sampleId, "experience_v2", true)
  try {
    await signInThroughForm(page, V2_EMAIL, V2_PASSWORD)
    await expect(page.locator('html[data-ui="v2"]')).toHaveCount(1)
  } finally {
    await setFeature(sampleId, "experience_v2", false)
  }
})

test("sign-up checks, without making an account", async ({ page }) => {
  const fill = async (password: string, confirm: string) => {
    await page.locator("#name").fill("Zz21 Checker")
    if (await page.locator("#org-name").count()) await page.locator("#org-name").fill("Zz21 Not Made")
    await page.locator("#email").fill(`zz21-never-${STAMP}@sample.local`)
    await page.locator("#password").fill(password)
    await page.locator("#confirm-password").fill(confirm)
  }

  await page.goto("/signup")
  await expect(page.getByRole("radio", { name: /Small/ })).toHaveAttribute("aria-checked", "true")
  await fill("short", "short")
  await page.getByRole("button", { name: "Create account" }).click()
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible()
  await expect(page.locator("#password")).toBeFocused()

  await fill("long-enough-1", "long-enough-2")
  await page.getByRole("button", { name: "Create account" }).click()
  await expect(page.getByText("The two passwords don't match.")).toBeVisible()
  await expect(page.locator("#confirm-password")).toBeFocused()

  await page.goto("/signup?plan=growth")
  await expect(page.getByRole("radio", { name: /Medium/ })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByRole("radio", { name: /Small/ })).toHaveAttribute("aria-checked", "false")

  await page.goto("/signup?next=%2Fjoin%3Ftoken%3Dabc")
  await expect(page.locator("#org-name")).toHaveCount(0)
  await expect(page.getByText("Then you can join the team.")).toBeVisible()
})

test("forgot password for an address with no account", async ({ page }) => {
  await page.goto("/forgot-password")
  await page.locator("#email").fill(NOBODY_EMAIL)
  await page.getByRole("button", { name: "Send reset link" }).click()
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible()
  await expect(page.getByText("If there's a Vantage account for")).toBeVisible()
  await expect(page.getByText(NOBODY_EMAIL)).toBeVisible()
})

test("an expired reset link offers a new one", async ({ page }) => {
  await page.goto("/reset-password?error=expired")
  await expect(page.getByText("This link has expired")).toBeVisible()
  await expect(page.getByRole("link", { name: "Send a new link" })).toHaveAttribute("href", "/forgot-password")
})

test("a real reset link sets a new password", async ({ page }) => {
  const { data, error } = await admin.auth.admin.generateLink({
    type: "recovery",
    email: V1_EMAIL,
    options: { redirectTo: `${BASE_URL}/auth/callback?next=/reset-password` },
  })
  const link = data?.properties?.action_link
  if (error || !link) throw new Error(`generateLink: ${error?.message ?? "no link"}`)

  // The local Supabase stack only allows redirects to http://127.0.0.1:3000 (supabase/config.toml), so
  // the real verify step is done here without following its redirect; the browser then arrives at
  // the app's own callback with the token Supabase handed back (in the address's #fragment).
  const verified = await fetch(link, { redirect: "manual" })
  const fragment = new URL(verified.headers.get("location") ?? "http://none").hash
  expect(fragment, "Supabase handed back a session").toContain("access_token=")
  await page.goto(`/auth/callback?next=/reset-password${fragment}`)
  await expect(page).toHaveURL(/\/reset-password/)
  await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible()
  v1Password = `Pw-${randomBytes(12).toString("base64url")}`
  await page.locator("#password").fill(v1Password)
  await page.locator("#confirm-password").fill(v1Password)
  await page.getByRole("button", { name: "Save password" }).click()
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 30_000 })
})

test("invitation page: missing, unusable and real", async ({ page }) => {
  await page.goto(`/join?token=${randomUUID()}`)
  await expect(page.getByText("This invitation can't be used")).toBeVisible()
  await expect(page.getByText("Ask whoever invited you for a new one.")).toBeVisible()

  await page.goto("/join")
  await expect(page.getByText("This link is missing its invitation code.")).toBeVisible()

  await page.goto(`/join?token=${INVITE_TOKEN}`)
  await expect(page.getByRole("heading", { name: `Join ${SAMPLE_ORG_NAME}` })).toBeVisible()
  await expect(page.getByText(INVITED_EMAIL)).toBeVisible()
  await expect(page.getByRole("link", { name: "Create account" })).toBeVisible()
  await expect(page.getByRole("link", { name: "I already have an account" })).toBeVisible()
})

test("not found, signed out", async ({ page }) => {
  // A signed-out visitor gets the page itself (the proxy does not send them to sign-in).
  const response = await page.goto("/zz21-no-such-page")
  expect(response?.status()).toBe(404)
  await expect(page).toHaveURL(/zz21-no-such-page/)
  await expect(page.getByText("We couldn't find that page")).toBeVisible()
  await expect(page.getByRole("link", { name: "Go to Vantage" })).toBeVisible()
})

// ---------------------------------------------------------------------------
// Review pictures (not assertions, apart from "no sideways scroll")
// ---------------------------------------------------------------------------

type Shot = { name: string; open: (page: Page) => Promise<void> }

const SHOTS: Shot[] = [
  { name: "sign-in", open: async (p) => void (await p.goto("/login")) },
  { name: "sign-in-qb-state", open: async (p) => void (await p.goto("/login?error=qb_state")) },
  { name: "sign-up", open: async (p) => void (await p.goto("/signup")) },
  {
    name: "sign-up-invited",
    open: async (p) => void (await p.goto(`/signup?next=${encodeURIComponent(`/join?token=${INVITE_TOKEN}`)}`)),
  },
  { name: "forgot", open: async (p) => void (await p.goto("/forgot-password")) },
  {
    name: "forgot-sent",
    open: async (p) => {
      await p.goto("/forgot-password")
      await p.locator("#email").fill(NOBODY_EMAIL)
      await p.getByRole("button", { name: "Send reset link" }).click()
      await expect(p.getByRole("heading", { name: "Check your email" })).toBeVisible()
    },
  },
  { name: "reset", open: async (p) => void (await p.goto("/reset-password")) },
  { name: "reset-expired", open: async (p) => void (await p.goto("/reset-password?error=expired")) },
  {
    name: "join",
    open: async (p) => {
      await p.goto(`/join?token=${INVITE_TOKEN}`)
      await expect(p.getByRole("link", { name: "Create account" })).toBeVisible()
    },
  },
  {
    name: "join-unusable",
    open: async (p) => {
      await p.goto(`/join?token=${randomUUID()}`)
      await expect(p.getByText("This invitation can't be used")).toBeVisible()
    },
  },
  { name: "not-found", open: async (p) => void (await p.goto("/zz21-no-such-page")) },
]

test("review pictures at four widths in light and dark", async ({ page }) => {
  test.slow()
  const dir = `${REVIEW_DIR}/signed-out`
  mkdirSync(dir, { recursive: true })

  for (const shot of SHOTS) {
    await shot.open(page)
    await page.waitForLoadState("networkidle")
    for (const theme of ["light", "dark"] as const) {
      // next-themes owns the class on <html>; set it by hand and the colour scheme to match.
      await page.emulateMedia({ colorScheme: theme })
      await page.evaluate((dark) => {
        document.documentElement.classList.toggle("dark", dark)
        document.documentElement.style.colorScheme = dark ? "dark" : "light"
      }, theme === "dark")
      await expect(page.locator("html")).toHaveClass(theme === "dark" ? /\bdark\b/ : /^((?!\bdark\b).)*$/)
      await page.waitForTimeout(300) // colour fades finish before the picture
      for (const width of [375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 800 })
        expect(await noSidewaysScroll(page), `${shot.name}: no sideways scroll at ${width}px (${theme})`).toBe(true)
        await page.screenshot({ path: `${dir}/${shot.name}-${width}-${theme}.png`, fullPage: true })
      }
    }
  }
})

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

test("email pictures", async ({ page }) => {
  const link = "https://app.example.test/auth/callback?code=zz21-sample-code"
  const emails: Array<[string, string]> = [
    ["password-reset", passwordResetEmailHtml(link)],
    [
      "welcome-trial",
      welcomeTrialEmailHtml({
        firstName: "Zz21 Maria",
        trialEndsAt: "2026-12-21T00:00:00Z",
        trialDurationDays: 14,
        appUrl: "https://app.example.test/dashboard",
      }),
    ],
    [
      "trial-ending",
      trialEndingEmailHtml({ firstName: "Zz21 Maria", trialEndsAt: "2026-12-21T00:00:00Z", upgradeUrl: link }),
    ],
    ["new-donation", newDonationEmailHtml("Zz21 Ruth Alder", 250, "December 5, 2026", link)],
    ["milestone", milestoneEmailHtml("Zz21 Ruth Alder", 10000, 10250, link)],
    ["team-activity", teamActivityEmailHtml("Zz21 Sam Lee", "added 12 donors", "Imported from a spreadsheet.")],
    ["system-alert", systemAlertEmailHtml("QuickBooks needs reconnecting", "The connection for Zz21 Old Look stopped working.")],
    [
      "weekly-digest",
      weeklyDigestEmailHtml(
        "Zz21 Old Look",
        { donationCount: 12, donationTotal: 3450, newDonorCount: 3, milestoneDonors: ["Zz21 Ruth Alder"] },
        {
          givingOverview: "Giving was up on last week, led by three first-time givers.",
          notableActivity: ["Zz21 Ruth Alder crossed $10,000 in lifetime giving.", "Two monthly gifts arrived."],
          donorHealth: "Most donors are steady; four have gone quiet.",
          recommendedActions: ["Thank Zz21 Ruth Alder this week.", "Call the four who have gone quiet."],
        },
      ),
    ],
    [
      "team-invite",
      teamInviteEmailHtml({
        inviterName: "Zz21 Sam Lee",
        orgName: "Zz21 Old Look",
        roleLabel: "member",
        toEmail: INVITED_EMAIL,
        link,
        expiry: "48 hours",
      }),
    ],
    ["confirm-signup", confirmSignupEmailHtml(link)],
  ]

  const dir = `${REVIEW_DIR}/signed-out`
  mkdirSync(dir, { recursive: true })
  for (const [name, html] of emails) {
    for (const width of [375, 640]) {
      await page.setViewportSize({ width, height: 800 })
      await page.setContent(`<!doctype html><meta charset=utf-8><body style='margin:0'>${html}`)
      if (width === 375) expect(await noSidewaysScroll(page), `${name}: no sideways scroll at 375px`).toBe(true)
      await page.screenshot({ path: `${dir}/email-${name}-${width}.png`, fullPage: true })
    }
  }
})
