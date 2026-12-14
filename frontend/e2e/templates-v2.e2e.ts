import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, loaded, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2, Settings release 3c, part one (`design-system/vantage/pages/settings.md` →
 * "Templates" and "Blanks are always filled"), against the local stack: the Templates tab on
 * Mailings as owner and as member, the old Settings address, an unknown blank refused in the sheet,
 * in the Write window and by both Gmail send routes, and review screenshots in light and dark at
 * 1440px and 375px.
 *
 * Needs migration 20261221000000_template_limit applied to the local database (an organisation may
 * then hold more than three templates), and the dev server started with
 * `NEXT_PUBLIC_EMAIL_ENABLED=true` (the Write window is hidden without it). No email is sent: the
 * Gmail status is answered here, and every send in this file is one the server must refuse.
 *
 * Writes: templates and one person named "Zz3c ...", a temporary teammate with the `member` role,
 * and a temporary second organisation for the scoping check. All of it is removed afterwards, also
 * after a failure. `experience_v2` is left off at the end, as every other suite expects.
 */

const PREFIX = "Zz3c"
const MEMBER = { email: "zz3c-member@example.test", fullName: `${PREFIX} Mira Member` }
const OTHER_ORG = `${PREFIX} Other Organisation`
const DORA = { name: `${PREFIX} Dora Donor`, email: "zz3c-dora@example.test" }

let orgId = ""
let otherOrgId = ""
let memberId = ""
let doraId = ""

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

/** Everything this file makes, in both organisations. Safe to run when nothing is there. */
async function cleanUp() {
  const { data: others } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  for (const row of (others ?? []) as { id: string }[]) {
    await admin.from("receipt_templates").delete().eq("org_id", row.id)
    await admin.from("organizations").delete().eq("id", row.id)
  }
  if (!orgId) return
  await admin.from("receipt_templates").delete().eq("org_id", orgId).like("name", `${PREFIX} %`)
  await admin.from("donors").delete().eq("org_id", orgId).like("display_name", `${PREFIX} %`)
  await admin.from("audit_logs").delete().eq("org_id", orgId).like("summary", `%${PREFIX} %`)
}

async function insertTemplate(org: string, name: string, subject: string, body: string, sortOrder: number) {
  const { error } = await admin
    .from("receipt_templates")
    .insert({ org_id: org, category: "standard", name, subject, body, sort_order: sortOrder })
  if (error) throw new Error(`template ${name}: ${error.message}`)
}

async function templatesNamed(pattern: string) {
  const { data, error } = await admin
    .from("receipt_templates")
    .select("name, subject, body, category")
    .eq("org_id", orgId)
    .like("name", pattern)
    .order("name")
  if (error) throw new Error(error.message)
  return data
}

const tab = (page: Page) => page.getByTestId("templates-tab")
const sheet = (page: Page) => page.getByTestId("template-sheet")
const row = (page: Page, name: string) =>
  tab(page)
    .getByTestId("template-row")
    .filter({ has: page.getByTestId("template-name").getByText(name, { exact: true }) })

async function openTemplates(page: Page) {
  await loaded(page, "/dashboard/mailings?tab=templates")
  await expect(tab(page).getByTestId("template-list")).toBeVisible()
}

async function chooseAction(page: Page, name: string, action: "edit" | "delete") {
  await row(page, name).getByTestId("row-menu").click()
  await page.getByTestId(`row-action-${action}`).click()
}

/** Lets the sheet finish sliding in before a picture. */
async function settledShot(page: Page, name: string) {
  await page.waitForTimeout(400)
  await reviewShot(page, name)
}

/** The Write window asks whether Gmail is connected; no Gmail account exists on the local stack. */
async function answerGmailStatus(page: Page) {
  await page.route("**/api/gmail/status", (route) =>
    route.fulfill({ json: { connected: true, email: "owner@example.test", needsReauth: false } })
  )
}

async function openWrite(page: Page) {
  await answerGmailStatus(page)
  await loaded(page, `/dashboard/donors/${doraId}`)
  await page.getByTestId("profile-write").click()
  const dialog = page.getByRole("dialog", { name: "Send Email" })
  await expect(dialog.getByLabel("Subject")).toBeVisible()
  return dialog
}

test.describe("Templates v2 (on Mailings) and blanks", () => {
  test.describe.configure({ mode: "serial" })

  test.beforeAll(async () => {
    test.setTimeout(120_000)
    assertLocalStack()
    ensureReviewDir()
    orgId = await sampleOrgId()
    await cleanUp()
    await removeMember()

    const other = await admin.from("organizations").insert({ name: OTHER_ORG }).select("id").single()
    if (other.error || !other.data) throw new Error(`other organisation: ${other.error?.message}`)
    otherOrgId = (other.data as { id: string }).id

    const { data, error } = await admin.auth.admin.createUser({
      email: MEMBER.email,
      email_confirm: true,
      user_metadata: { full_name: MEMBER.fullName },
    })
    if (error || !data.user) throw new Error(`auth user: ${error?.message}`)
    memberId = data.user.id
    const member = await admin.from("organization_members").insert({
      user_id: memberId,
      organization_id: orgId,
      role: "member",
      tos_accepted_at: new Date().toISOString(),
    })
    if (member.error) throw new Error(`organization_members: ${member.error.message}`)

    const donor = await admin
      .from("donors")
      .insert({ org_id: orgId, display_name: DORA.name, email: DORA.email })
      .select("id")
      .single()
    if (donor.error || !donor.data) throw new Error(`donor: ${donor.error?.message}`)
    doraId = (donor.data as { id: string }).id

    // Sort orders far above the sample organisation's own, so these stay together at the end.
    await insertTemplate(orgId, `${PREFIX} Thank you`, "Thank you, {{donor_name}}", "Dear {{donor_name}},\n\nThank you from all of us at {{org_name}}.\n\n{{date}}", 9001)
    await insertTemplate(orgId, `${PREFIX} Welcome`, "Welcome to {{org_name}}", "Dear {{donor_name}},\n\nWelcome.", 9002)
    await insertTemplate(otherOrgId, `${PREFIX} Someone else's`, "Not yours", "Never shown.", 0)
    await setFeature(orgId, "experience_v2", true)
  })

  test.afterAll(async () => {
    test.setTimeout(60_000)
    assertLocalStack()
    if (!orgId) return
    try {
      await removeMember()
      await cleanUp()
    } finally {
      await setFeature(orgId, "experience_v2", false)
    }
  })

  test("Mailings has tabs; Templates lists this organisation's templates only", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await loaded(page, "/dashboard/mailings")
    const emailsTab = page.getByTestId("mailings-tab-emails")
    const templatesTab = page.getByTestId("mailings-tab-templates")
    await expect(page.getByRole("tablist", { name: "Mailings" })).toBeVisible()
    await expect(emailsTab).toHaveAttribute("aria-selected", "true")
    await expect(page.locator("#mailings-panel-emails")).toBeVisible()
    await expect(page.locator("#mailings-panel-templates")).toBeHidden()

    // Arrow keys move between tabs and choose as they go; Year-end statements sits between the two.
    const statementsTab = page.getByTestId("mailings-tab-statements")
    await emailsTab.focus()
    await page.keyboard.press("ArrowRight")
    await expect(statementsTab).toBeFocused()
    await expect(statementsTab).toHaveAttribute("aria-selected", "true")
    await page.keyboard.press("ArrowRight")
    await expect(templatesTab).toBeFocused()
    await expect(templatesTab).toHaveAttribute("aria-selected", "true")
    await expect(page.locator("#mailings-panel-emails")).toBeHidden()

    await expect(tab(page).getByTestId("template-list")).toBeVisible()
    await expect(row(page, `${PREFIX} Thank you`)).toContainText("Thank you, {{donor_name}}")
    await expect(row(page, `${PREFIX} Thank you`)).toContainText(/Edited [A-Z][a-z]+ \d{1,2}/)
    await expect(row(page, `${PREFIX} Welcome`)).toBeVisible()
    await expect(tab(page)).not.toContainText("Someone else's")
    await expect(tab(page)).not.toContainText("Only owners and admins can change these.")
    await reviewShot(page, "templates-tab-owner-light-1440")

    await page.keyboard.press("ArrowLeft")
    await expect(statementsTab).toHaveAttribute("aria-selected", "true")
    await page.keyboard.press("ArrowLeft")
    await expect(emailsTab).toHaveAttribute("aria-selected", "true")
    await expect(page.locator("#mailings-panel-emails")).toBeVisible()
  })

  test("New template: what is missing, a taken name, an unknown blank, a blank at the cursor, then saved", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openTemplates(page)
    await tab(page).getByTestId("template-add").click()
    const s = sheet(page)
    await expect(s.getByRole("heading", { name: "New template" })).toBeVisible()
    await expect(s.getByLabel("Name")).toBeFocused()

    await s.getByTestId("template-save").click()
    await expect(s).toContainText("Give the template a name.")
    await expect(s).toContainText("Add a subject.")
    await expect(s).toContainText("Write the message.")
    await expect(s.getByLabel("Name")).toBeFocused()

    // A name is taken without regard to case; nothing is sent to the server for it.
    await s.getByLabel("Name").fill(`${PREFIX} thank you`)
    await s.getByLabel("Subject").fill("A note from {{org_name}}")
    await s.getByLabel("Message").fill("Dear {{donor_nam}}, thank you.")
    await s.getByTestId("template-save").click()
    await expect(s).toContainText(`There's already a template called ${PREFIX} thank you.`)

    await s.getByLabel("Name").fill(`${PREFIX} Year-end note`)
    await s.getByTestId("template-save").click()
    await expect(s).toContainText("This template has a blank Vantage doesn't know: {{donor_nam}}.")
    await expect(s.getByLabel("Message")).toBeFocused()
    await settledShot(page, "template-sheet-unknown-blank-light-1440")
    expect(await templatesNamed(`${PREFIX} Year-end%`)).toEqual([])

    // The button puts the blank where the cursor is, not at the end.
    const message = s.getByLabel("Message")
    await message.fill("Dear , thank you.")
    await message.evaluate((el: HTMLTextAreaElement) => {
      el.focus()
      el.setSelectionRange(5, 5)
    })
    await s.getByTestId("template-blank-donor_name").click()
    await expect(message).toHaveValue("Dear {{donor_name}}, thank you.")
    await expect(message).toBeFocused()

    await s.getByTestId("template-save").click()
    await expect(page.getByText("Template saved")).toBeVisible()
    await expect(s).toBeHidden()
    await expect(row(page, `${PREFIX} Year-end note`)).toContainText("A note from {{org_name}}")
    // More than three templates, all stored as "standard": the old one-per-category limit is gone.
    expect(await templatesNamed(`${PREFIX} Year-end%`)).toEqual([
      { name: `${PREFIX} Year-end note`, subject: "A note from {{org_name}}", body: "Dear {{donor_name}}, thank you.", category: "standard" },
    ])
    const log = await admin.from("audit_logs").select("action").eq("org_id", orgId).eq("summary", `Added the email template ${PREFIX} Year-end note`)
    expect(log.data).toEqual([{ action: "template.created" }])
  })

  test("Edit: closing with changes asks first; saving changes the row", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openTemplates(page)
    await chooseAction(page, `${PREFIX} Welcome`, "edit")
    const s = sheet(page)
    await expect(s.getByRole("heading", { name: "Edit template" })).toBeVisible()
    await expect(s.getByLabel("Name")).toHaveValue(`${PREFIX} Welcome`)
    await expect(s.getByLabel("Message")).toHaveValue("Dear {{donor_name}},\n\nWelcome.")

    // A click on the page behind does not close it.
    await page.getByRole("heading", { level: 1, name: "Mailings" }).click({ force: true })
    await expect(s).toBeVisible()

    await s.getByLabel("Subject").fill("Welcome, {{donor_name}}")
    await page.keyboard.press("Escape")
    const unsaved = s.getByTestId("template-unsaved")
    await expect(unsaved).toContainText("You have changes that aren't saved.")
    await expect(unsaved.getByRole("button", { name: "Keep editing" })).toBeFocused()
    // Escape again keeps editing; the sheet is still open with what was typed.
    await page.keyboard.press("Escape")
    await expect(unsaved).toHaveCount(0)
    await expect(s.getByLabel("Subject")).toHaveValue("Welcome, {{donor_name}}")

    await s.getByTestId("template-save").click()
    await expect(page.getByText("Template saved")).toBeVisible()
    await expect(row(page, `${PREFIX} Welcome`)).toContainText("Welcome, {{donor_name}}")
    expect(await templatesNamed(`${PREFIX} Welcome`)).toEqual([
      { name: `${PREFIX} Welcome`, subject: "Welcome, {{donor_name}}", body: "Dear {{donor_name}},\n\nWelcome.", category: "standard" },
    ])

    // Closing without saving throws the change away.
    await chooseAction(page, `${PREFIX} Welcome`, "edit")
    await s.getByLabel("Subject").fill("Thrown away")
    await s.getByRole("button", { name: "Cancel" }).click()
    await s.getByTestId("template-close-anyway").click()
    await expect(s).toBeHidden()
    await expect(row(page, `${PREFIX} Welcome`)).toContainText("Welcome, {{donor_name}}")
  })

  test("Delete confirms in place, Cancel first", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openTemplates(page)
    await chooseAction(page, `${PREFIX} Year-end note`, "delete")
    const panel = tab(page).getByTestId("template-delete-panel")
    await expect(panel).toContainText(`Delete ${PREFIX} Year-end note? Emails already sent stay as they are. This can't be undone.`)
    await expect(panel.getByRole("button", { name: "Cancel" })).toBeFocused()
    await reviewShot(page, "templates-delete-light-1440")
    await page.keyboard.press("Escape")
    await expect(panel).toHaveCount(0)
    await expect(row(page, `${PREFIX} Year-end note`).getByTestId("row-menu")).toBeFocused()

    await chooseAction(page, `${PREFIX} Year-end note`, "delete")
    await panel.getByTestId("template-delete-confirm").click()
    await expect(page.getByText("Template deleted")).toBeVisible()
    await expect(row(page, `${PREFIX} Year-end note`)).toHaveCount(0)
    expect(await templatesNamed(`${PREFIX} Year-end%`)).toEqual([])
    const log = await admin.from("audit_logs").select("action").eq("org_id", orgId).eq("summary", `Deleted the email template ${PREFIX} Year-end note`)
    expect(log.data).toEqual([{ action: "template.deleted" }])
  })

  test("a member sees the list and can add a template, nothing else", async ({ browser }) => {
    const context = await memberContext(browser)
    try {
      const page = await context.newPage()
      await page.setViewportSize({ width: 1440, height: 900 })
      await openTemplates(page)
      await expect(tab(page)).toContainText("Only owners and admins can change these.")
      await expect(row(page, `${PREFIX} Thank you`)).toBeVisible()
      await expect(tab(page).getByTestId("row-menu")).toHaveCount(0)

      await tab(page).getByTestId("template-add").click()
      const s = sheet(page)
      await s.getByLabel("Name").fill(`${PREFIX} From a member`)
      await s.getByLabel("Subject").fill("Hello")
      await s.getByLabel("Message").fill("Hello {{donor_name}}")
      await s.getByTestId("template-save").click()
      await expect(row(page, `${PREFIX} From a member`)).toBeVisible()
      await expect(tab(page).getByTestId("row-menu")).toHaveCount(0)
      await reviewShot(page, "templates-tab-member-light-1440")
    } finally {
      await context.close()
    }
  })

  test("the old Settings address opens the tab, and Settings no longer lists it", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/settings?tab=email-templates")
    await expect(tab(page).getByTestId("template-list")).toBeVisible()
    await expect(page.getByTestId("mailings-tab-templates")).toHaveAttribute("aria-selected", "true")
    // The word is read once and taken out of the address.
    await expect(page).toHaveURL(/\/dashboard\/mailings$/)

    await loaded(page, "/settings?tab=profile")
    const list = page.getByTestId("settings-v2")
    await expect(list.getByRole("link", { name: "Email templates" })).toHaveCount(0)
    await expect(list.getByRole("link", { name: "Year-end statements" })).toHaveCount(0)
  })

  test("the Write window: a template, Manage templates, and an unknown blank stopped before anything is sent", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const sends: string[] = []
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("/api/email/")) sends.push(request.url())
    })
    const dialog = await openWrite(page)

    await dialog.getByRole("combobox").click()
    await page.getByRole("option", { name: `${PREFIX} Thank you` }).click()
    // The person's name is put in for reading; the organisation's is filled in by the server at send time.
    await expect(dialog.getByLabel("Subject")).toHaveValue(`Thank you, ${DORA.name}`)
    await expect(dialog.getByLabel("Message")).toHaveValue(
      new RegExp(`^Dear ${DORA.name},\\n\\nThank you from all of us at \\{\\{org_name\\}\\}\\.\\n\\n[A-Z][a-z]+ \\d{1,2}, \\d{4}$`)
    )
    await expect(dialog).toContainText("Blanks like {{org_name}} are filled in when it's sent.")
    await page.waitForTimeout(300)
    await reviewShot(page, "write-window-template-light-1440")

    await dialog.getByLabel("Message").fill("Dear {{donor_nam}}, thank you from {{org_name}}.")
    await dialog.getByRole("button", { name: "Send Email" }).click()
    await expect(dialog.getByTestId("email-blank-error")).toHaveText("This email has a blank Vantage doesn't know: {{donor_nam}}.")
    expect(sends).toEqual([])
    await page.waitForTimeout(300)
    await reviewShot(page, "write-window-unknown-blank-light-1440")

    // Typing clears the line.
    await dialog.getByLabel("Message").fill("Dear {{donor_name}},")
    await expect(dialog.getByTestId("email-blank-error")).toHaveCount(0)

    await dialog.getByTestId("manage-templates").click()
    await expect(tab(page).getByTestId("template-list")).toBeVisible()
    await expect(page).toHaveURL(/\/dashboard\/mailings$/)
  })

  test("both Gmail send routes refuse an unknown blank before any of the hourly allowance is used", async ({ page }) => {
    await loaded(page, "/dashboard/mailings")
    const used = async () => {
      const { count, error } = await admin.from("email_send_log").select("id", { count: "exact", head: true }).eq("org_id", orgId)
      if (error) throw new Error(error.message)
      return count
    }
    const before = await used()
    const post = (path: string, body: unknown) =>
      page.evaluate(
        async ([url, payload]) => {
          const res = await fetch(url as string, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
          return { status: res.status, body: (await res.json()) as { error?: string; code?: string; blanks?: string[] } }
        },
        [path, body] as const
      )

    const one = await post("/api/email/send", {
      donorId: doraId,
      donorEmail: DORA.email,
      subject: "Hello {{ org_name }}",
      message: "Dear {{donor_nam}},",
    })
    expect(one).toEqual({
      status: 400,
      body: { error: "This email has a blank Vantage doesn't know: {{donor_nam}}.", code: "unknown_blank", blanks: ["{{donor_nam}}"] },
    })

    const many = await post("/api/email/bulk-send", {
      recipients: [{ donorId: doraId, donorEmail: DORA.email, donorName: DORA.name }],
      subject: "Hello {{orgname}}",
      message: "Dear {{donor_name}},",
    })
    expect(many.status).toBe(400)
    expect(many.body.code).toBe("unknown_blank")
    expect(many.body.error).toBe("This email has a blank Vantage doesn't know: {{orgname}}.")

    expect(await used()).toBe(before)
  })

  for (const scheme of ["light", "dark"] as const) {
    test(`review screenshots, ${scheme}`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.emulateMedia({ colorScheme: scheme })
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      for (const width of [1440, 375]) {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
        await loaded(page, "/dashboard/mailings")
        await expect(page.getByRole("tablist", { name: "Mailings" })).toBeVisible()
        await reviewShot(page, `mailings-tabs-emails-${scheme}-${width}`)

        await openTemplates(page)
        await reviewShot(page, `templates-tab-${scheme}-${width}`)

        await chooseAction(page, `${PREFIX} Thank you`, "edit")
        await expect(sheet(page).getByLabel("Name")).toHaveValue(`${PREFIX} Thank you`)
        await settledShot(page, `template-sheet-${scheme}-${width}`)
        await sheet(page).getByRole("button", { name: "Cancel" }).click()
        await expect(sheet(page)).toBeHidden()

        await chooseAction(page, `${PREFIX} Welcome`, "delete")
        await expect(tab(page).getByTestId("template-delete-panel")).toBeVisible()
        await reviewShot(page, `templates-delete-${scheme}-${width}`)

        const dialog = await openWrite(page)
        await dialog.getByRole("combobox").click()
        await page.getByRole("option", { name: `${PREFIX} Thank you` }).click()
        await page.waitForTimeout(300)
        await reviewShot(page, `write-window-${scheme}-${width}`)
      }
    })
  }
})
