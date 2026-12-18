import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Address fixes go to QuickBooks, slice 1 (docs/superpowers/specs/2026-12-18-quickbooks-address-writeback-design.md),
 * against the local stack.
 *
 * Covers the switch on Connections (owner turns it on and off, audit-logged; a member does not
 * see it) and what saving an address in the v2 edit window says and marks: a linked donor's
 * zip with the switch on is marked waiting and says "QuickBooks will get it on the next sync";
 * a phone-only change, a donor with no QuickBooks customer, and any save with the switch off
 * say "Saved" and mark nothing. A second organisation's donor is never touched.
 *
 * QuickBooks itself is never reached: the sample organisation is "connected" with placeholder
 * tokens (the status route only checks the columns are filled), `/api/sync` is answered by the
 * test, and the frame's once-per-session auto-sync is marked done. The inline send then fails
 * before or at QuickBooks (no QuickBooks keys in a worktree's dev server: before), so the fix
 * stays waiting, which is what a real outage looks like. A real send is proved in the sandbox
 * (scripts/prove-qb-address-writeback.ts), not here.
 *
 * Fixture: donors named "Zz27 …", a member "zz27-member@example.test", a second organisation
 * "Zz27 Other Organisation". The QuickBooks columns of the sample organisation are read first
 * and written back afterwards, also after a failure.
 */

const PREFIX = "Zz27"
const REALM = "9341027027"
const PLACEHOLDER_TOKEN = "zz27-placeholder-not-a-token"
const MEMBER_EMAIL = "zz27-member@example.test"
const OTHER_ORG = `${PREFIX} Other Organisation`
const QB_COLUMNS = [
  "qb_realm_id",
  "qb_access_token",
  "qb_refresh_token",
  "qb_address_writeback_enabled",
  "qb_needs_reconnect",
  "last_synced_at",
] as const

const WAITING = "Saved. QuickBooks will get it on the next sync."
const SWITCH = "Also send address fixes to QuickBooks"

let orgId = ""
let otherOrgId = ""
let memberId = ""
let qbSnapshot: Record<string, unknown> = {}
let priorV2: boolean | null = null
const startedAt = new Date().toISOString()
const ids = { linked: "", unlinked: "", other: "" }

async function cleanup() {
  await admin.from("donors").delete().like("display_name", `${PREFIX} %`)
  const { data: others } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  for (const o of (others ?? []) as { id: string }[]) await admin.from("organizations").delete().eq("id", o.id)
  const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 })
  for (const u of users?.users ?? []) {
    if (u.email === MEMBER_EMAIL) {
      await admin.from("organization_members").delete().eq("user_id", u.id)
      await admin.auth.admin.deleteUser(u.id)
    }
  }
}

async function setSwitch(on: boolean) {
  const { error } = await admin.from("organizations").update({ qb_address_writeback_enabled: on }).eq("id", orgId)
  if (error) throw new Error(`switch: ${error.message}`)
}

async function donorRow(id: string) {
  const { data, error } = await admin
    .from("donors")
    .select("zip,phone,qb_address_status,qb_address_parts,qb_address_changed_by,qb_address_realm_id,qb_address_before")
    .eq("id", id)
    .single()
  if (error) throw new Error(error.message)
  return data as Record<string, unknown>
}

async function clearMark(id: string) {
  await admin
    .from("donors")
    .update({
      qb_address_status: null,
      qb_address_error: null,
      qb_address_attempts: 0,
      qb_address_changed_at: null,
      qb_address_changed_by: null,
      qb_address_parts: null,
      qb_address_realm_id: null,
      qb_address_before: null,
    })
    .eq("id", id)
}

/** Never let the page start a real sync with the placeholder tokens. */
async function guard(page: Page) {
  await page.addInitScript(() => window.sessionStorage.setItem("qb_auto_sync_done", "1"))
  await page.route("**/api/sync**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }))
}

async function editAddress(page: Page, donorId: string, name: string, change: { zip?: string; phone?: string }) {
  await page.goto(`/dashboard/donors/${donorId}`)
  await expect(page.getByTestId("profile-v2")).toBeVisible()
  await page.getByTestId("reach-edit").click()
  const dialog = page.getByRole("dialog", { name: `Edit ${name}` })
  if (change.zip !== undefined) await dialog.getByLabel("ZIP code").first().fill(change.zip)
  if (change.phone !== undefined) await dialog.getByLabel("Phone").fill(change.phone)
  await dialog.getByRole("button", { name: "Save", exact: true }).click()
  await expect(dialog).toBeHidden()
}

/** A browser signed in as the temporary member, with a one-time link. */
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

test.describe("Address fixes go to QuickBooks (v2)", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    assertLocalStack()
    orgId = await sampleOrgId()
    await cleanup()

    const { data: snap, error: snapError } = await admin.from("organizations").select(QB_COLUMNS.join(",")).eq("id", orgId).single()
    if (snapError) throw new Error(`snapshot: ${snapError.message} (is the migration applied to the local stack?)`)
    qbSnapshot = snap as unknown as Record<string, unknown>

    const { data: v2 } = await admin.from("org_features").select("enabled").eq("org_id", orgId).eq("feature_key", "experience_v2").maybeSingle()
    priorV2 = (v2 as { enabled?: boolean } | null)?.enabled ?? null

    const { error: qbError } = await admin
      .from("organizations")
      .update({
        qb_realm_id: REALM,
        qb_access_token: PLACEHOLDER_TOKEN,
        qb_refresh_token: PLACEHOLDER_TOKEN,
        qb_needs_reconnect: false,
        last_synced_at: new Date().toISOString(),
        qb_address_writeback_enabled: false,
      })
      .eq("id", orgId)
    if (qbError) throw new Error(`connect: ${qbError.message}`)
    await setFeature(orgId, "experience_v2", true)

    const base = {
      org_id: orgId,
      donor_type: "individual",
      billing_address: "12 Oak St, Fargo, ND, 58102, USA",
      city: "Fargo",
      state: "ND",
      zip: "58102",
      phone: "555-0127",
    }
    const { data: donors, error: donorsError } = await admin
      .from("donors")
      .insert([
        { ...base, display_name: `${PREFIX} Lena Linked`, first_name: `${PREFIX} Lena`, last_name: "Linked", qb_customer_id: "zz27-77" },
        { ...base, display_name: `${PREFIX} Uma Unlinked`, first_name: `${PREFIX} Uma`, last_name: "Unlinked" },
      ])
      .select("id,display_name")
    if (donorsError || !donors) throw new Error(`donors: ${donorsError?.message}`)
    for (const d of donors as { id: string; display_name: string }[]) {
      if (d.display_name.endsWith("Linked") && !d.display_name.includes("Unlinked")) ids.linked = d.id
      else ids.unlinked = d.id
    }

    const { data: other, error: otherError } = await admin.from("organizations").insert({ name: OTHER_ORG }).select("id").single()
    if (otherError || !other) throw new Error(`other org: ${otherError?.message}`)
    otherOrgId = (other as { id: string }).id
    const { data: od, error: odError } = await admin
      .from("donors")
      .insert({ ...base, org_id: otherOrgId, display_name: `${PREFIX} Otto Other`, qb_customer_id: "zz27-77" })
      .select("id")
      .single()
    if (odError || !od) throw new Error(`other donor: ${odError?.message}`)
    ids.other = (od as { id: string }).id

    const { data: user, error: userError } = await admin.auth.admin.createUser({ email: MEMBER_EMAIL, email_confirm: true })
    if (userError || !user.user) throw new Error(`member: ${userError?.message}`)
    memberId = user.user.id
    const member = await admin.from("organization_members").insert({
      user_id: memberId,
      organization_id: orgId,
      role: "member",
      tos_accepted_at: new Date().toISOString(),
    })
    if (member.error) throw new Error(`member row: ${member.error.message}`)
  })

  test.afterAll(async () => {
    assertLocalStack()
    if (!orgId) return
    try {
      await cleanup()
      await admin
        .from("audit_logs")
        .delete()
        .eq("org_id", orgId)
        .in("action", ["quickbooks.address_writeback_on", "quickbooks.address_writeback_off"])
        .gte("created_at", startedAt)
    } finally {
      try {
        await admin.from("organizations").update(qbSnapshot).eq("id", orgId)
      } finally {
        if (priorV2 === null) await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", "experience_v2")
        await setFeature(orgId, "experience_v2", false)
      }
    }
  })

  test("an owner turns the switch on and off on Connections, and each change is in the audit log", async ({ page }) => {
    await guard(page)
    await page.goto("/settings?tab=integrations")
    await page.getByRole("button", { name: "Manage QuickBooks", exact: true }).click()
    const sw = page.getByRole("switch", { name: new RegExp(SWITCH) })
    await expect(sw).toHaveAttribute("aria-checked", "false")

    await sw.click()
    await expect(sw).toHaveAttribute("aria-checked", "true")
    await expect(sw).toBeEnabled()
    ensureReviewDir()
    await sw.scrollIntoViewIfNeeded()
    await reviewShot(page, "qb-address-switch")
    await expect
      .poll(async () => (await admin.from("organizations").select("qb_address_writeback_enabled").eq("id", orgId).single()).data?.qb_address_writeback_enabled)
      .toBe(true)

    await sw.click()
    await expect(sw).toHaveAttribute("aria-checked", "false")
    await expect
      .poll(async () => (await admin.from("organizations").select("qb_address_writeback_enabled").eq("id", orgId).single()).data?.qb_address_writeback_enabled)
      .toBe(false)

    const { data: audit } = await admin
      .from("audit_logs")
      .select("action")
      .eq("org_id", orgId)
      .in("action", ["quickbooks.address_writeback_on", "quickbooks.address_writeback_off"])
      .gte("created_at", startedAt)
      .order("created_at")
    expect((audit ?? []).map((a: { action: string }) => a.action)).toEqual([
      "quickbooks.address_writeback_on",
      "quickbooks.address_writeback_off",
    ])
  })

  test("a member does not see the switch", async ({ browser }) => {
    const context = await memberContext(browser)
    try {
      const page = await context.newPage()
      await guard(page)
      await page.goto("/settings?tab=integrations")
      await page.getByRole("button", { name: "Manage QuickBooks", exact: true }).click()
      await expect(page.getByRole("group", { name: "Manage QuickBooks" })).toBeVisible()
      await expect(page.getByText(SWITCH)).toHaveCount(0)
    } finally {
      await context.close()
    }
  })

  test("with the switch on, a linked donor's new zip is saved, marked waiting and says so", async ({ page }) => {
    await setSwitch(true)
    await clearMark(ids.linked)
    await guard(page)
    await editAddress(page, ids.linked, `${PREFIX} Lena Linked`, { zip: "58103" })
    await expect(page.getByText(WAITING)).toBeVisible()

    const row = await donorRow(ids.linked)
    expect(row.zip).toBe("58103")
    expect(["pending", "failed"]).toContain(row.qb_address_status)
    expect(row.qb_address_parts).toEqual(["billing"])
    expect(row.qb_address_realm_id).toBe(REALM)
    expect(row.qb_address_before).toEqual({ billing: { city: "Fargo", state: "ND", zip: "58102" } })
    expect(row.qb_address_changed_by).toBeTruthy()

    // The other organisation's donor with the same QuickBooks id is untouched.
    const other = await donorRow(ids.other)
    expect(other.zip).toBe("58102")
    expect(other.qb_address_status).toBeNull()
  })

  test("a phone-only change and a donor with no QuickBooks customer say Saved and mark nothing", async ({ page }) => {
    await setSwitch(true)
    await clearMark(ids.linked)
    await guard(page)

    await editAddress(page, ids.linked, `${PREFIX} Lena Linked`, { phone: "555-0128" })
    await expect(page.getByText("Saved", { exact: true })).toBeVisible()
    expect((await donorRow(ids.linked)).qb_address_status).toBeNull()

    await editAddress(page, ids.unlinked, `${PREFIX} Uma Unlinked`, { zip: "58104" })
    await expect(page.getByText("Saved", { exact: true }).last()).toBeVisible()
    const unlinked = await donorRow(ids.unlinked)
    expect(unlinked.zip).toBe("58104")
    expect(unlinked.qb_address_status).toBeNull()
  })

  test("with the switch off, an address change says Saved and marks nothing", async ({ page }) => {
    await setSwitch(false)
    await clearMark(ids.linked)
    await guard(page)
    await editAddress(page, ids.linked, `${PREFIX} Lena Linked`, { zip: "58105" })
    await expect(page.getByText("Saved", { exact: true })).toBeVisible()
    const row = await donorRow(ids.linked)
    expect(row.zip).toBe("58105")
    expect(row.qb_address_status).toBeNull()
  })
})
