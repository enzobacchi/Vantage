import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"

import { pickBestMembership } from "@/lib/auth"
import { GATE_COOKIE_NAME, GATE_COOKIE_TTL_MS, signGateCookie } from "@/lib/gate-cookie"
import { admin, assertLocalStack } from "./v2-helpers"

/**
 * The request gate's database function against the rule the rest of the app uses.
 *
 * `gate_org_subscription` (migration 20261216000000_request_gate) answers, in one round trip,
 * what frontend/proxy.ts used to ask in three: which organisation plan gating applies to, and
 * its subscription. It must choose the same organisation as pickBestMembership() in
 * lib/auth.ts for every login, or someone could be gated on one organisation and shown
 * another. This compares the two for every login on the local stack. Runs in Node (no
 * browser), reads only, and adds nothing.
 */

type GateRow = { org_id: string; status: string | null; trial_ends_at: string | null }

async function gate(userId: string): Promise<GateRow[]> {
  const { data, error } = await admin.rpc("gate_org_subscription", { p_user_id: userId })
  if (error) throw new Error(`gate_org_subscription: ${error.message}`)
  return (data ?? []) as GateRow[]
}

async function everyMemberUserId(): Promise<string[]> {
  const ids = new Set<string>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("organization_members")
      .select("user_id")
      .order("user_id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const row of data ?? []) ids.add(row.user_id as string)
    if (!data || data.length < 1000) break
  }
  return [...ids]
}

test.beforeAll(() => {
  assertLocalStack()
})

test("the gate chooses the same organisation as the app, for every login", async () => {
  const userIds = await everyMemberUserId()
  expect(userIds.length).toBeGreaterThan(0)

  const { data: subs, error } = await admin.from("subscriptions").select("org_id, status, trial_ends_at")
  if (error) throw new Error(error.message)
  const subByOrg = new Map((subs ?? []).map((s) => [s.org_id as string, s]))

  for (const userId of userIds) {
    const expected = await pickBestMembership(userId)
    const rows = await gate(userId)
    expect(rows.length, `one row for ${userId}`).toBe(1)
    expect(rows[0].org_id, `organisation for ${userId}`).toBe(expected?.organization_id)

    const sub = subByOrg.get(rows[0].org_id)
    expect(rows[0].status, `status for ${userId}`).toBe(sub?.status ?? null)
    const gateEnds = rows[0].trial_ends_at ? new Date(rows[0].trial_ends_at).getTime() : null
    const subEnds = sub?.trial_ends_at ? new Date(sub.trial_ends_at as string).getTime() : null
    expect(gateEnds, `trial end for ${userId}`).toBe(subEnds)
  }
})

test("someone with no membership gets no row", async () => {
  expect(await gate(randomUUID())).toEqual([])
})

test("signed-in and signed-out visitors cannot call it", async () => {
  const { createClient } = await import("@supabase/supabase-js")
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  test.skip(!anonKey, "needs the local stack's anon key")
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", anonKey ?? "", {
    auth: { persistSession: false },
  })
  const { data, error } = await anon.rpc("gate_org_subscription", { p_user_id: randomUUID() })
  expect(data).toBeNull()
  expect(error).not.toBeNull()
})

/**
 * `current_membership` (migration 20261216000001_current_membership) is getSessionContext's
 * one-trip lookup in lib/auth.ts: the same organisation rule again, plus the role, name, logo
 * and feature switches. Four copies of one rule (pickBestMembership, proxy.ts pickGatingOrgId,
 * gate_org_subscription and this), so it is compared with the others for every login.
 */
type MembershipRow = {
  org_id: string
  role: string
  org_name: string | null
  org_logo_url: string | null
  features: Array<{ feature_key: string; enabled: boolean }>
}

async function membership(userId: string): Promise<MembershipRow[]> {
  const { data, error } = await admin.rpc("current_membership", { p_user_id: userId })
  if (error) throw new Error(`current_membership: ${error.message}`)
  return (data ?? []) as MembershipRow[]
}

test("the session lookup chooses the same organisation, role, name and switches as the app", async () => {
  const userIds = await everyMemberUserId()
  expect(userIds.length).toBeGreaterThan(0)

  for (const userId of userIds) {
    const expected = await pickBestMembership(userId)
    const [rows, gateRows] = await Promise.all([membership(userId), gate(userId)])
    expect(rows.length, `one row for ${userId}`).toBe(1)
    const row = rows[0]
    expect(row.org_id, `organisation for ${userId}`).toBe(expected?.organization_id)
    expect(row.org_id, `same as the gate for ${userId}`).toBe(gateRows[0]?.org_id)
    expect(row.role, `role for ${userId}`).toBe(expected?.role)

    const [{ data: org }, { data: switches }] = await Promise.all([
      admin.from("organizations").select("name, logo_url").eq("id", row.org_id).single(),
      admin.from("org_features").select("feature_key, enabled").eq("org_id", row.org_id),
    ])
    expect(row.org_name, `name for ${userId}`).toBe(org?.name ?? null)
    expect(row.org_logo_url, `logo for ${userId}`).toBe(org?.logo_url ?? null)
    const sortKeys = (list: Array<{ feature_key: string; enabled: boolean }>) =>
      [...list].sort((a, b) => a.feature_key.localeCompare(b.feature_key))
    expect(sortKeys(row.features), `switches for ${userId}`).toEqual(sortKeys(switches ?? []))
  }
})

test("the session lookup: no membership gets no row, and visitors cannot call it", async () => {
  expect(await membership(randomUUID())).toEqual([])

  const { createClient } = await import("@supabase/supabase-js")
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  test.skip(!anonKey, "needs the local stack's anon key")
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", anonKey ?? "", {
    auth: { persistSession: false },
  })
  const { data, error } = await anon.rpc("current_membership", { p_user_id: randomUUID() })
  expect(data).toBeNull()
  expect(error).not.toBeNull()
})

/**
 * The gate itself, in a browser. `proxy.ts` skips plan gating in `next dev`, so these run
 * only against a production build (`next build` + `next start`, as for e2e/speed) and only
 * when asked: GATE_BUILD=1. They change the sample organisation's subscription and put it
 * back, so run them on their own.
 */
test.describe("the gate on a production build", () => {
  test.skip(process.env.GATE_BUILD !== "1", "opt-in: GATE_BUILD=1 against a production build")
  test.describe.configure({ mode: "serial" })

  type Sub = { status: string; trial_ends_at: string | null }
  let orgId = ""
  let original: Sub | null = null

  const setSub = async (sub: Sub) => {
    const { error } = await admin.from("subscriptions").update(sub).eq("org_id", orgId)
    if (error) throw new Error(error.message)
  }
  const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()

  test.beforeAll(async () => {
    const { sampleOrgId } = await import("./v2-helpers")
    orgId = await sampleOrgId()
    const { data, error } = await admin.from("subscriptions").select("status, trial_ends_at").eq("org_id", orgId).single()
    if (error || !data) throw new Error("The sample organisation has no subscription row")
    original = data as Sub
  })

  test.afterAll(async () => {
    if (original) await setSub(original)
  })

  const cases: { name: string; sub: Sub; blocked: boolean }[] = [
    { name: "active", sub: { status: "active", trial_ends_at: null }, blocked: false },
    { name: "a trial with days left", sub: { status: "trialing", trial_ends_at: inDays(5) }, blocked: false },
    { name: "a trial that has ended", sub: { status: "trialing", trial_ends_at: inDays(-1) }, blocked: true },
    { name: "canceled", sub: { status: "canceled", trial_ends_at: null }, blocked: true },
    { name: "past due", sub: { status: "past_due", trial_ends_at: null }, blocked: true },
  ]

  for (const c of cases) {
    test(`${c.name}: ${c.blocked ? "sent to billing, data refused" : "let through"}`, async ({ page }) => {
      await setSub(c.sub)
      await page.goto("/dashboard")
      const api = await page.request.get("/api/donors/states")
      const billingApi = await page.request.get("/api/stripe/status")
      if (c.blocked) {
        await expect(page).toHaveURL(/\/settings\?tab=billing/)
        expect(api.status()).toBe(402)
      } else {
        await expect(page).toHaveURL(/\/dashboard/)
        expect(api.status()).not.toBe(402)
      }
      // Billing stays reachable either way, so a locked-out organisation can still pay.
      expect(billingApi.status()).not.toBe(402)
    })
  }

  // ---------------------------------------------------------------------------------------
  // The five-minute memory (lib/gate-cookie.ts). The secret is the build's ENCRYPTION_KEY;
  // the test needs the same value in its environment to forge-check with the real key.
  // ---------------------------------------------------------------------------------------

  const gateCookie = async (page: import("@playwright/test").Page) =>
    (await page.context().cookies()).find((c) => c.name === GATE_COOKIE_NAME)

  test("let through once: remembered for five minutes, then asked again without it", async ({ page }) => {
    await setSub({ status: "active", trial_ends_at: null })
    await page.goto("/dashboard")
    const cookie = await gateCookie(page)
    expect(cookie, "an allowed visit leaves the signed cookie").toBeTruthy()
    expect(cookie?.httpOnly).toBe(true)

    // The plan lapses: still let through while the cookie lasts (the accepted delay)...
    await setSub({ status: "canceled", trial_ends_at: null })
    expect((await page.request.get("/api/donors/states")).status()).not.toBe(402)

    // ...and blocked as soon as it is gone.
    await page.context().clearCookies({ name: GATE_COOKIE_NAME })
    expect((await page.request.get("/api/donors/states")).status()).toBe(402)
  })

  test("a blocked answer is not remembered: paying unlocks on the next request", async ({ page }) => {
    await setSub({ status: "canceled", trial_ends_at: null })
    await page.goto("/dashboard")
    await expect(page).toHaveURL(/\/settings\?tab=billing/)
    expect(await gateCookie(page), "no cookie for a blocked person").toBeUndefined()

    await setSub({ status: "active", trial_ends_at: null })
    expect((await page.request.get("/api/donors/states")).status()).not.toBe(402)
  })

  test("a cookie we did not sign, for someone else, or expired, does not let anyone through", async ({ page, baseURL }) => {
    const secret = process.env.ENCRYPTION_KEY
    test.skip(!secret, "needs the build's ENCRYPTION_KEY in the test environment")
    await setSub({ status: "active", trial_ends_at: null })
    await page.goto("/dashboard")
    const real = await gateCookie(page)
    if (!real) throw new Error("expected the gate cookie after an allowed visit")
    const userId = real.value.split(".")[1]
    await setSub({ status: "canceled", trial_ends_at: null })

    const url = baseURL ?? "http://localhost:3000"
    const now = Date.now()

    // Control: a cookie signed here with the same secret is honoured, so the test's key is the
    // build's key and the refusals below are refusals of the forgery, not of a wrong key.
    await page.context().clearCookies({ name: GATE_COOKIE_NAME })
    await page.context().addCookies([{ name: GATE_COOKIE_NAME, value: await signGateCookie(userId, now, secret ?? ""), url }])
    expect((await page.request.get("/api/donors/states")).status(), "control: our own signature").not.toBe(402)

    const forgeries = [
      { name: "garbage", value: "v1.not.a.cookie" },
      { name: "another secret", value: await signGateCookie(userId, now, `${secret}-not-ours`) },
      { name: "another person", value: await signGateCookie(randomUUID(), now, secret ?? "") },
      { name: "expired", value: await signGateCookie(userId, now - GATE_COOKIE_TTL_MS - 1000, secret ?? "") },
      // Shortened, so it stays within the limit and only the signature can refuse it.
      { name: "edited expiry", value: real.value.replace(/\.(\d+)\./, (_, ms) => `.${Number(ms) - 1000}.`) },
    ]
    for (const forged of forgeries) {
      await page.context().clearCookies({ name: GATE_COOKIE_NAME })
      await page.context().addCookies([{ name: GATE_COOKIE_NAME, value: forged.value, url }])
      expect((await page.request.get("/api/donors/states")).status(), forged.name).toBe(402)
    }
  })
})
