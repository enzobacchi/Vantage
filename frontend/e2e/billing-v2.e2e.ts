import { createServerClient } from "@supabase/ssr"
import { expect, test, type Browser, type BrowserContext, type Page, type Route } from "@playwright/test"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * v2 Settings → Billing (`design-system/vantage/pages/billing.md`).
 *
 * Covers: a trial sees the plans and Choose starts Checkout for the plan and
 * interval picked; a subscriber's toggle opens on their own interval, a switch
 * is previewed in place and confirmed with the previewed proration date, a
 * declined card leaves a message, and cancel asks first; a plan set up by hand
 * (or Enterprise) shows usage and a note, no plans or Stripe buttons; a member
 * sees no buttons and the routes answer 403.
 *
 * Every route that would reach Stripe (details, change, cancel, checkout,
 * portal) is answered here, so nothing leaves the machine. `/api/stripe/status`
 * is real: it reads the subscriptions row, which each test sets on the sample
 * organisation and puts back afterwards. Local stack only. Makes and removes
 * one teammate login ("zz-billing-member-…").
 */

const STAMP = Date.now()
const MEMBER_EMAIL = `zz-billing-member-${STAMP}@example.test`
const PERIOD_END = "2027-12-08T17:00:00.000Z"
const PRORATION_DATE = 1_796_774_786

type SubRow = {
  plan_id: string
  status: string
  stripe_subscription_id: string | null
  trial_ends_at: string | null
  trial_tier: string | null
  cancel_at_period_end: boolean | null
  current_period_end: string | null
}

let orgId = ""
let savedRow: SubRow | null = null
let memberId = ""
const contexts: BrowserContext[] = []

async function setRow(patch: Partial<SubRow>) {
  const { error } = await admin.from("subscriptions").update(patch).eq("org_id", orgId)
  if (error) throw new Error(`subscriptions: ${error.message}`)
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })

const NO_DETAILS = { subscription: null, card: null, creditCents: 0, invoices: [] }

const SUBSCRIBED_DETAILS = {
  subscription: {
    plan: "essentials",
    interval: "annual",
    renewalCents: 59_000,
    status: "active",
    cancelAtPeriodEnd: false,
    currentPeriodEnd: PERIOD_END,
  },
  card: { brand: "visa", last4: "4242", expMonth: 12, expYear: 2030 },
  creditCents: 0,
  invoices: [
    { id: "in_zz_1", createdAt: "2026-12-08T17:00:00.000Z", amountCents: 59_000, status: "paid", hostedUrl: null, pdfUrl: null },
    { id: "in_zz_2", createdAt: "2026-11-08T17:00:00.000Z", amountCents: -90_000, status: "paid", hostedUrl: null, pdfUrl: null },
  ],
}

async function openBilling(page: Page) {
  await page.goto("/settings?tab=billing")
  await expect(page.getByTestId("billing-summary")).toBeVisible({ timeout: 30_000 })
}

/** A browser signed in as the temporary member, with a one-time link (as `e2e/global-setup.ts` does for the owner). */
async function memberContext(browser: Browser): Promise<BrowserContext> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) throw new Error("Set NEXT_PUBLIC_SUPABASE_ANON_KEY (the local stack's) to sign the member in")
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: MEMBER_EMAIL })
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
  const context = await browser.newContext({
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
  contexts.push(context)
  return context
}

test.describe("Billing v2", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    assertLocalStack()
    ensureReviewDir()
    orgId = await sampleOrgId()
    const { data, error } = await admin
      .from("subscriptions")
      .select("plan_id, status, stripe_subscription_id, trial_ends_at, trial_tier, cancel_at_period_end, current_period_end")
      .eq("org_id", orgId)
      .single()
    if (error || !data) throw new Error(`subscriptions: ${error?.message ?? "no row"}`)
    savedRow = data as SubRow
    await setFeature(orgId, "experience_v2", true)

    const { data: user, error: userError } = await admin.auth.admin.createUser({ email: MEMBER_EMAIL, email_confirm: true })
    if (userError || !user.user) throw new Error(`createUser: ${userError?.message}`)
    memberId = user.user.id
    const { error: memberError } = await admin
      .from("organization_members")
      .insert({ user_id: memberId, organization_id: orgId, role: "member", tos_accepted_at: new Date().toISOString() })
    if (memberError) throw new Error(`organization_members: ${memberError.message}`)
  })

  test.afterAll(async () => {
    for (const c of contexts) await c.close().catch(() => {})
    if (savedRow) await setRow(savedRow).catch((e) => console.log(`[billing-v2] restore failed: ${e}`))
    if (orgId) await setFeature(orgId, "experience_v2", false).catch(() => {})
    if (memberId) {
      await admin.from("organization_members").delete().eq("user_id", memberId)
      await admin.auth.admin.deleteUser(memberId)
    }
  })

  test("a trial sees the plans, and Choose starts Checkout for the plan and interval picked", async ({ page }) => {
    await setRow({
      plan_id: "trial",
      status: "trialing",
      stripe_subscription_id: null,
      trial_tier: "growth",
      trial_ends_at: new Date(Date.now() + 9 * 86_400_000 - 60_000).toISOString(),
      cancel_at_period_end: false,
    })
    await page.route("**/api/stripe/details", (r) => json(r, NO_DETAILS))
    let checkoutBody: unknown = null
    await page.route("**/api/stripe/checkout", async (r) => {
      checkoutBody = r.request().postDataJSON()
      await json(r, { url: `${BASE_URL}/settings?tab=billing` })
    })

    await openBilling(page)
    await expect(page.getByTestId("billing-summary")).toContainText("with Growth limits. 9 days are left in your trial.")
    // The trial's own size is the one suggested, so it is the page's one filled button.
    await expect(page.getByTestId("billing-choose-growth")).toBeVisible()
    await expect(page.getByTestId("billing-plan-growth")).toContainText("$149")
    await page.getByTestId("billing-interval-annual").click()
    await expect(page.getByTestId("billing-plan-growth")).toContainText("$1,490")
    await reviewShot(page, "billing-v2-trial", true)

    await page.getByTestId("billing-choose-growth").click()
    await expect.poll(() => checkoutBody).toEqual({ plan: "growth", interval: "annual" })
  })

  test("a subscriber previews a switch in place and confirms it at the previewed date", async ({ page }) => {
    await setRow({
      plan_id: "essentials",
      status: "active",
      stripe_subscription_id: "sub_zz_billing_e2e",
      trial_ends_at: null,
      cancel_at_period_end: false,
      current_period_end: PERIOD_END,
    })
    await page.route("**/api/stripe/details", (r) => json(r, SUBSCRIBED_DETAILS))
    const changes: Record<string, unknown>[] = []
    let decline = true
    await page.route("**/api/stripe/change", async (r) => {
      const body = r.request().postDataJSON() as Record<string, unknown>
      changes.push(body)
      if (!body.confirm) {
        return json(r, {
          preview: {
            amountDueCents: 99_999,
            creditCents: 0,
            creditUsedCents: 90_000,
            renewalCents: 149_000,
            renewsOn: PERIOD_END,
            prorationDate: PRORATION_DATE,
          },
        })
      }
      if (decline) {
        decline = false
        return json(r, { error: "Your card was declined, so nothing changed. Update your card and try again.", code: "card_declined" }, 402)
      }
      return json(r, { ok: true })
    })

    await openBilling(page)
    await expect(page.getByTestId("billing-summary")).toContainText("You're on Starter, billed yearly. Your next charge is $590")
    // Their own interval comes first, so Starter yearly reads as the current plan.
    await expect(page.getByTestId("billing-interval-annual")).toHaveAttribute("aria-checked", "true")
    await expect(page.getByTestId("billing-plan-essentials")).toContainText("Current plan")
    await expect(page.getByTestId("billing-card")).toContainText("Visa ending 4242")
    const invoices = page.getByTestId("billing-invoice-list")
    await expect(invoices).toContainText("$900")
    await expect(invoices).toContainText("Credit")
    await expect(invoices).not.toContainText("-$900")

    await page.getByTestId("billing-switch-growth").click()
    const panel = page.getByTestId("billing-change-growth")
    await expect(panel.getByTestId("billing-change-sentence")).toHaveText(
      "You'll pay $999.99 today, after $900 of your credit. After that, $1,490 a year, next on December 8, 2027."
    )
    await reviewShot(page, "billing-v2-switch-preview", true)

    await panel.getByRole("button", { name: "Switch to Growth" }).click()
    await expect(panel.getByRole("alert")).toContainText("Your card was declined, so nothing changed.")
    await panel.getByRole("button", { name: "Switch to Growth" }).click()
    await expect(panel).toBeHidden()
    const confirmed = changes.filter((c) => c.confirm)
    expect(confirmed.at(-1)).toEqual({ plan: "growth", interval: "annual", confirm: true, prorationDate: PRORATION_DATE })
  })

  test("cancelling asks first, then says when the plan ends", async ({ page }) => {
    await page.route("**/api/stripe/details", (r) => json(r, SUBSCRIBED_DETAILS))
    let cancelBody: unknown = null
    await page.route("**/api/stripe/cancel", async (r) => {
      cancelBody = r.request().postDataJSON()
      await json(r, { ok: true })
    })
    await openBilling(page)
    await page.getByTestId("billing-cancel").click()
    await expect(page.getByTestId("billing-cancel-confirm")).toContainText("You keep everything until December 8, 2027.")
    await reviewShot(page, "billing-v2-cancel", true)
    await page.getByTestId("billing-cancel-yes").click()
    await expect.poll(() => cancelBody).toEqual({ action: "cancel" })
  })

  test("a plan set up by hand shows its usage and a note, with nothing to buy", async ({ page }) => {
    await setRow({ plan_id: "pro", status: "active", stripe_subscription_id: null, trial_ends_at: null })
    await page.route("**/api/stripe/details", (r) => json(r, NO_DETAILS))
    await openBilling(page)
    await expect(page.getByTestId("billing-summary")).toHaveText(/You're on Pro, arranged directly with Vantage\./)
    await expect(page.getByText("set up directly with Vantage, so there's nothing to pay here")).toBeVisible()
    await expect(page.getByTestId("billing-plan-list")).toHaveCount(0)
    await expect(page.getByTestId("billing-update-card")).toHaveCount(0)
    await expect(page.getByTestId("billing-cancel")).toHaveCount(0)
    await expect(page.getByTestId("billing-locked")).toHaveCount(0)

    await setRow({ plan_id: "enterprise" })
    await page.reload()
    await expect(page.getByTestId("billing-summary")).toHaveText(/You're on Enterprise, billed by invoice\./)
    await reviewShot(page, "billing-v2-enterprise", true)
  })

  test("a member sees the plan but no buttons, and the routes say no", async ({ browser }) => {
    await setRow({
      plan_id: "essentials",
      status: "active",
      stripe_subscription_id: "sub_zz_billing_e2e",
      trial_ends_at: null,
      cancel_at_period_end: false,
      current_period_end: PERIOD_END,
    })
    const context = await memberContext(browser)
    const page = await context.newPage()
    await page.route("**/api/stripe/details", (r) => json(r, SUBSCRIBED_DETAILS))
    await openBilling(page)
    await expect(page.getByText("Only owners and admins can change billing.")).toBeVisible()
    await expect(page.locator('[data-testid^="billing-switch-"], [data-testid^="billing-choose-"]')).toHaveCount(0)
    await expect(page.getByTestId("billing-update-card")).toHaveCount(0)
    await expect(page.getByTestId("billing-cancel")).toHaveCount(0)

    // The real routes, unanswered here: the role check comes before any Stripe call.
    for (const [path, body] of [
      ["/api/stripe/change", { plan: "pro", interval: "annual" }],
      ["/api/stripe/cancel", { action: "cancel" }],
      ["/api/stripe/checkout", { plan: "pro", interval: "annual" }],
      ["/api/stripe/portal", {}],
    ] as const) {
      const status = await page.evaluate(
        async ({ path, body }) => (await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status,
        { path, body }
      )
      expect(status, path).toBe(403)
    }
  })
})
