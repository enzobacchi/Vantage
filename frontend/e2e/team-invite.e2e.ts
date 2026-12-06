import { expect, test } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { admin, assertLocalStack, sampleOrgId } from "./v2-helpers"

// A person new to Vantage opens a team invitation, creates an account from it and
// joins the inviting organisation, without ending up in an organisation of their own.
// On 2026-12-04 this path sent new invitees to the sign-in page with no way to sign up.

test.use({ storageState: { cookies: [], origins: [] } }) // signed out, like an invitee

const email = `zz-invitee-${randomUUID().slice(0, 8)}@sample.local`
let orgId = ""
let token = ""

test.beforeAll(async () => {
  assertLocalStack()
  orgId = await sampleOrgId()
  token = randomUUID()
  const { error } = await admin.from("invitations").insert({
    organization_id: orgId,
    email,
    role: "member",
    token,
    expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
  })
  if (error) throw new Error(`invite insert failed: ${error.message}`)
})

test.afterAll(async () => {
  await admin.from("invitations").delete().eq("token", token)
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = data?.users.find((u) => u.email === email)
  if (!user) return
  const { data: rows } = await admin.from("organization_members").select("organization_id").eq("user_id", user.id)
  await admin.from("organization_members").delete().eq("user_id", user.id)
  for (const r of rows ?? []) {
    if (r.organization_id !== orgId) await admin.from("organizations").delete().eq("id", r.organization_id)
  }
  await admin.auth.admin.deleteUser(user.id)
})

// Runs first: joining uses up the invitation.
test("someone who already has a login can still choose to sign in", async ({ page }) => {
  await page.goto(`/join?token=${token}`)
  await expect(page.getByText(email)).toBeVisible()
  await page.getByRole("link", { name: "I already have an account" }).click()
  await expect(page).toHaveURL(/\/login\?next=%2Fjoin%3Ftoken%3D/)
})

test("a new person creates an account from an invitation and joins the team", async ({ page }) => {
  await page.goto(`/join?token=${token}`)
  await expect(page.getByText(email)).toBeVisible()
  // The page waits for a choice instead of bouncing to sign-in.
  await page.waitForTimeout(1500)
  await expect(page).toHaveURL(/\/join\?token=/)

  await page.getByRole("link", { name: "Create account" }).click()
  await expect(page).toHaveURL(/\/signup\?next=/)
  await expect(page.getByText(/join the team/i)).toBeVisible()
  await expect(page.locator("#org-name")).toHaveCount(0) // invitees don't name an organisation

  await page.locator("#name").fill("Zz Invitee")
  await page.locator("#email").fill(email)
  await page.locator("#password").fill(`Pw-${randomUUID()}`.slice(0, 20))
  await page.locator("#confirm-password").fill(await page.locator("#password").inputValue())
  await page.getByRole("button", { name: "Create Account" }).click()

  // Local email confirmation is off, so sign-up returns straight to the invitation.
  await expect(page).toHaveURL(/\/join\?token=/, { timeout: 20_000 })
  await page.getByRole("button", { name: "Join team" }).click()
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 20_000 })

  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const user = data?.users.find((u) => u.email === email)
  expect(user).toBeTruthy()
  const { data: memberships } = await admin
    .from("organization_members")
    .select("organization_id, role")
    .eq("user_id", user!.id)
  expect(memberships).toEqual([{ organization_id: orgId, role: "member" }])
})
