import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"

import { buildFundLookup } from "../lib/sync/fund-lookup"
import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, loaded, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2, Settings release 3b (`design-system/vantage/pages/settings.md`), against the local
 * stack: "Funds and categories" on Giving and "Fields and tags" on Donors, as owner and as member,
 * the old Settings addresses, and review screenshots in light and dark at 1440px and 375px.
 *
 * Needs migration 20261220000000_donor_setup applied to the local database.
 *
 * Writes: funds, categories, tags, custom fields, people, gifts, a saved report and a draft email,
 * all named "Zz3b ..."; a temporary teammate with the `member` role; a temporary second
 * organisation for the scoping checks. All of it is removed afterwards, also after a failure.
 * `experience_v2` is left off at the end, as every other suite expects.
 */

const PREFIX = "Zz3b"
const MEMBER = { email: "zz3b-member@example.test", fullName: `${PREFIX} Mira Member` }
const OTHER_ORG = `${PREFIX} Other Organisation`

let orgId = ""
let otherOrgId = ""
let memberId = ""

const ids = {
  giver: "",
  general: "",
  building: "",
  missions: "",
  tithe: "",
  otherFund: "",
  anna: "",
  ben: "",
  board: "",
  members: "",
  lonely: "",
  otherTag: "",
  report: "",
  draft: "",
}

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
    await admin.from("organizations").delete().eq("id", row.id)
  }
  if (!orgId) return
  const { data: people } = await admin.from("donors").select("id").eq("org_id", orgId).like("display_name", `${PREFIX} %`)
  const donorIds = ((people ?? []) as { id: string }[]).map((d) => d.id)
  if (donorIds.length > 0) {
    await admin.from("donations").delete().eq("org_id", orgId).in("donor_id", donorIds)
    await admin.from("donor_tags").delete().in("donor_id", donorIds)
    await admin.from("donors").delete().eq("org_id", orgId).in("id", donorIds)
  }
  await admin.from("org_donation_options").delete().eq("org_id", orgId).like("name", `${PREFIX} %`)
  await admin.from("tags").delete().eq("organization_id", orgId).like("name", `${PREFIX} %`)
  await admin.from("custom_field_definitions").delete().eq("org_id", orgId).like("label", `${PREFIX} %`)
  await admin.from("saved_reports").delete().eq("organization_id", orgId).like("title", `${PREFIX} %`)
  await admin.from("mailings").delete().eq("org_id", orgId).like("subject", `${PREFIX} %`)
  await admin.from("audit_logs").delete().eq("org_id", orgId).like("summary", `%${PREFIX} %`)
}

async function insertOption(org: string, type: "fund" | "category" | "campaign", name: string, sortOrder: number) {
  const { data, error } = await admin
    .from("org_donation_options")
    .insert({ org_id: org, type, name, sort_order: sortOrder })
    .select("id")
    .single()
  if (error || !data) throw new Error(`option ${name}: ${error?.message}`)
  return (data as { id: string }).id
}

async function seedFunds() {
  const donor = await admin
    .from("donors")
    .insert({ org_id: orgId, display_name: `${PREFIX} Greta Giver` })
    .select("id")
    .single()
  if (donor.error || !donor.data) throw new Error(`donor: ${donor.error?.message}`)
  ids.giver = (donor.data as { id: string }).id
  // Sort orders far above the sample organisation's own, so these stay together at the end of each list.
  ids.general = await insertOption(orgId, "fund", `${PREFIX} General`, 9001)
  ids.building = await insertOption(orgId, "fund", `${PREFIX} Building`, 9002)
  ids.missions = await insertOption(orgId, "fund", `${PREFIX} Missions`, 9003)
  ids.tithe = await insertOption(orgId, "category", `${PREFIX} Tithe`, 9001)
  ids.otherFund = await insertOption(otherOrgId, "fund", `${PREFIX} General`, 0)
  const gifts = await admin.from("donations").insert([
    { org_id: orgId, donor_id: ids.giver, amount: 100, date: "2026-03-01", fund_id: ids.general, payment_method: "check" },
    { org_id: orgId, donor_id: ids.giver, amount: 50, date: "2026-03-02", fund_id: ids.general, category_id: ids.tithe, payment_method: "cash" },
  ])
  if (gifts.error) throw new Error(`gifts: ${gifts.error.message}`)
}

async function insertTag(org: string, name: string): Promise<string> {
  const { data, error } = await admin.from("tags").insert({ organization_id: org, name, color: "gray" }).select("id").single()
  if (error || !data) throw new Error(`tag ${name}: ${error?.message}`)
  return (data as { id: string }).id
}

async function seedTags() {
  const people = await admin
    .from("donors")
    .insert([
      { org_id: orgId, display_name: `${PREFIX} Anna Both` },
      { org_id: orgId, display_name: `${PREFIX} Ben Board` },
    ])
    .select("id, display_name")
  if (people.error || !people.data) throw new Error(`people: ${people.error?.message}`)
  const rows = people.data as { id: string; display_name: string }[]
  ids.anna = rows.find((r) => r.display_name.includes("Anna"))?.id ?? ""
  ids.ben = rows.find((r) => r.display_name.includes("Ben"))?.id ?? ""
  ids.board = await insertTag(orgId, `${PREFIX} Board`)
  ids.members = await insertTag(orgId, `${PREFIX} Board members`)
  ids.lonely = await insertTag(orgId, `${PREFIX} Lonely`)
  ids.otherTag = await insertTag(otherOrgId, `${PREFIX} Board`)
  const joins = await admin.from("donor_tags").insert([
    { donor_id: ids.anna, tag_id: ids.board },
    { donor_id: ids.anna, tag_id: ids.members },
    { donor_id: ids.ben, tag_id: ids.board },
  ])
  if (joins.error) throw new Error(`donor_tags: ${joins.error.message}`)
  const report = await admin
    .from("saved_reports")
    .insert({
      organization_id: orgId,
      title: `${PREFIX} Board report`,
      query: "",
      type: "CSV",
      filter_criteria: { filters: [{ field: "tags", operator: "in", value: [ids.board] }] },
    })
    .select("id")
    .single()
  if (report.error || !report.data) throw new Error(`report: ${report.error?.message}`)
  ids.report = (report.data as { id: string }).id
  const draft = await admin
    .from("mailings")
    .insert({
      org_id: orgId,
      status: "draft",
      subject: `${PREFIX} draft`,
      audience: { group: { kind: "tag", tagId: ids.board }, excludedDonorIds: [], extraEmails: [] },
    })
    .select("id")
    .single()
  if (draft.error || !draft.data) throw new Error(`draft: ${draft.error?.message}`)
  ids.draft = (draft.data as { id: string }).id
}

const setupSheet = (page: Page) => page.getByTestId("fields-tags-sheet")
const tagRow = (page: Page, name: string) =>
  setupSheet(page)
    .getByTestId("tag-row")
    .filter({ has: page.getByTestId("tag-name").getByText(name, { exact: true }) })
const fieldRow = (page: Page, label: string) =>
  setupSheet(page)
    .getByTestId("field-row")
    .filter({ has: page.getByTestId("field-name").getByText(label, { exact: true }) })

async function openSetup(page: Page) {
  await loaded(page, "/dashboard?view=donor-crm")
  await page.getByTestId("open-fields-tags").click()
  await expect(setupSheet(page).getByTestId("tag-list")).toBeVisible()
}

/** Lets the sheet finish sliding in before a picture. */
async function settledShot(page: Page, name: string) {
  await page.waitForTimeout(400)
  await reviewShot(page, name)
}

const fundsSheet = (page: Page) => page.getByTestId("funds-sheet")
const fundRow = (page: Page, name: string) =>
  fundsSheet(page).getByTestId("fund-row").filter({ hasText: name })

async function openFunds(page: Page) {
  await loaded(page, "/dashboard?view=donations")
  await page.getByTestId("open-funds").click()
  await expect(fundsSheet(page)).toBeVisible()
  await expect(fundsSheet(page).getByTestId("fund-list")).toBeVisible()
}

async function chooseAction(page: Page, row: ReturnType<typeof fundRow>, action: string) {
  await row.getByTestId("row-menu").click()
  await page.getByTestId(`row-action-${action}`).click()
}

test.describe("Donor set-up v2 (funds, fields and tags)", () => {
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
    const row = await admin.from("organization_members").insert({
      user_id: memberId,
      organization_id: orgId,
      role: "member",
      tos_accepted_at: new Date().toISOString(),
    })
    if (row.error) throw new Error(`organization_members: ${row.error.message}`)

    await seedFunds()
    await seedTags()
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

  test("funds: the sheet opens from Giving and counts gifts", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openFunds(page)
    await expect(fundRow(page, `${PREFIX} General`)).toContainText("2 gifts")
    await expect(fundRow(page, `${PREFIX} Building`)).toContainText("No gifts")
    await expect(fundsSheet(page).getByTestId("category-row").filter({ hasText: `${PREFIX} Tithe` })).toContainText("1 gift")
    // Never another organisation's fund: exactly one row carries this name.
    await expect(fundRow(page, `${PREFIX} General`)).toHaveCount(1)
    // A click on the page behind does not close it.
    await page.getByRole("heading", { level: 1, name: "Giving" }).click({ force: true })
    await expect(fundsSheet(page)).toBeVisible()
    await reviewShot(page, "funds-sheet-owner-light-1440")
  })

  test("funds: rename keeps the QuickBooks name, and a taken name is refused", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openFunds(page)
    const row = fundRow(page, `${PREFIX} General`)
    await chooseAction(page, row, "rename")
    const input = fundsSheet(page).getByTestId("fund-rename-input")
    await expect(input).toBeFocused()

    await input.fill(`${PREFIX} building`)
    await fundsSheet(page).getByTestId("fund-rename-save").click()
    await expect(fundsSheet(page).getByRole("alert")).toHaveText(`There's already a fund called ${PREFIX} building.`)

    // Escape puts the row back and leaves the sheet open.
    await input.press("Escape")
    await expect(input).toHaveCount(0)
    await expect(fundsSheet(page)).toBeVisible()
    await expect(row).toBeVisible()

    await chooseAction(page, row, "rename")
    await input.fill(`${PREFIX} Unrestricted`)
    await input.press("Enter")
    await expect(fundRow(page, `${PREFIX} Unrestricted`)).toContainText("2 gifts")

    const { data } = await admin.from("org_donation_options").select("name, qb_name").eq("id", ids.general).single()
    expect(data).toEqual({ name: `${PREFIX} Unrestricted`, qb_name: `${PREFIX} General` })

    // What the QuickBooks sync would now do with a receipt that still says the old name.
    const { data: funds } = await admin.from("org_donation_options").select("id, name, qb_name").eq("org_id", orgId).eq("type", "fund")
    const lookup = buildFundLookup((funds ?? []) as { id: string; name: string; qb_name: string | null }[])
    expect(lookup.get(`${PREFIX} General`.toLowerCase())).toBe(ids.general)

    // A second rename never overwrites the kept name.
    await chooseAction(page, fundRow(page, `${PREFIX} Unrestricted`), "rename")
    await input.fill(`${PREFIX} Where needed`)
    await input.press("Enter")
    await expect(fundRow(page, `${PREFIX} Where needed`)).toBeVisible()
    const again = await admin.from("org_donation_options").select("name, qb_name").eq("id", ids.general).single()
    expect(again.data).toEqual({ name: `${PREFIX} Where needed`, qb_name: `${PREFIX} General` })

    // The other organisation's fund of the old name is untouched.
    const other = await admin.from("org_donation_options").select("name").eq("id", ids.otherFund).single()
    expect((other.data as { name: string }).name).toBe(`${PREFIX} General`)
  })

  test("funds: move up and down saves the order every picker uses", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openFunds(page)
    const names = async () =>
      (await fundsSheet(page).getByTestId("fund-list").getByTestId("fund-name").allTextContents()).filter((n) =>
        n.startsWith(PREFIX)
      )
    expect(await names()).toEqual([`${PREFIX} Where needed`, `${PREFIX} Building`, `${PREFIX} Missions`])

    await chooseAction(page, fundRow(page, `${PREFIX} Missions`), "up")
    await expect.poll(names).toEqual([`${PREFIX} Where needed`, `${PREFIX} Missions`, `${PREFIX} Building`])
    // The last row has no "Move down".
    await fundRow(page, `${PREFIX} Building`).getByTestId("row-menu").click()
    await expect(page.getByTestId("row-action-up")).toBeVisible()
    await expect(page.getByTestId("row-action-down")).toHaveCount(0)
    await page.keyboard.press("Escape")

    const { data } = await admin
      .from("org_donation_options")
      .select("name")
      .eq("org_id", orgId)
      .eq("type", "fund")
      .like("name", `${PREFIX} %`)
      .order("sort_order")
    expect(((data ?? []) as { name: string }[]).map((r) => r.name)).toEqual([
      `${PREFIX} Where needed`,
      `${PREFIX} Missions`,
      `${PREFIX} Building`,
    ])

    // The add-a-gift picker follows.
    await page.getByTestId("add-gift-by-hand").click()
    await expect(fundsSheet(page)).toHaveCount(0)
    await page.getByTestId("add-gift-fund").click()
    const options = (await page.getByRole("option").allTextContents()).filter((n) => n.startsWith(PREFIX))
    expect(options).toEqual([`${PREFIX} Where needed`, `${PREFIX} Missions`, `${PREFIX} Building`])
    await page.keyboard.press("Escape")
  })

  test("funds: add one at the foot, delete one with gifts", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openFunds(page)
    await fundsSheet(page).getByTestId("fund-add-input").fill(`${PREFIX} Roof`)
    await fundsSheet(page).getByTestId("fund-add-button").click()
    await expect(fundRow(page, `${PREFIX} Roof`)).toContainText("No gifts")
    await fundsSheet(page).getByTestId("fund-add-input").fill(`${PREFIX} roof`)
    await fundsSheet(page).getByTestId("fund-add-button").click()
    await expect(fundsSheet(page).getByRole("alert")).toHaveText(`There's already a fund called ${PREFIX} roof.`)

    const row = fundRow(page, `${PREFIX} Where needed`)
    await chooseAction(page, row, "delete")
    const panel = fundsSheet(page).getByTestId("fund-delete-panel")
    await expect(panel).toContainText(`2 gifts use ${PREFIX} Where needed. They'll show No fund yet. This can't be undone.`)
    // Cancel has the focus, not the red button.
    await expect(panel.getByRole("button", { name: "Cancel" })).toBeFocused()
    await reviewShot(page, "funds-sheet-delete-light-1440")
    await panel.getByTestId("fund-delete-confirm").click()
    await expect(fundRow(page, `${PREFIX} Where needed`)).toHaveCount(0)

    const gone = await admin.from("org_donation_options").select("id").eq("id", ids.general)
    expect(gone.data).toEqual([])
    const { data: gifts } = await admin.from("donations").select("fund_id, category_id").eq("donor_id", ids.giver).order("date")
    expect(gifts).toEqual([
      { fund_id: null, category_id: null },
      { fund_id: null, category_id: ids.tithe },
    ])
    const { data: log } = await admin
      .from("audit_logs")
      .select("summary")
      .eq("org_id", orgId)
      .eq("entity_type", "fund")
      .like("summary", `Deleted the fund ${PREFIX}%`)
    expect((log ?? []).length).toBe(1)
  })

  test("funds: a member sees text, can add, and the routes refuse edits", async ({ browser }) => {
    const context = await memberContext(browser)
    try {
      const page = await context.newPage()
      await page.setViewportSize({ width: 1440, height: 900 })
      await openFunds(page)
      await expect(fundsSheet(page)).toContainText("Only owners and admins can change these.")
      await expect(fundsSheet(page).getByTestId("row-menu")).toHaveCount(0)
      await expect(fundRow(page, `${PREFIX} Building`)).toBeVisible()

      await fundsSheet(page).getByTestId("fund-add-input").fill(`${PREFIX} Member made`)
      await fundsSheet(page).getByTestId("fund-add-button").click()
      await expect(fundRow(page, `${PREFIX} Member made`)).toBeVisible()
      await reviewShot(page, "funds-sheet-member-light-1440")

      // From the page itself, so the request carries the page's origin as the phone app's and the browser's do.
      const call = (method: string, path: string, body?: unknown) =>
        page.evaluate(
          async ([m, p, b]) => {
            const res = await fetch(p as string, {
              method: m as string,
              headers: b ? { "Content-Type": "application/json" } : undefined,
              body: b ? JSON.stringify(b) : undefined,
            })
            return { status: res.status, json: await res.json().catch(() => null) }
          },
          [method, path, body ?? null] as const
        )
      const patch = await call("PATCH", `/api/donations/options/${ids.building}`, { name: `${PREFIX} Hacked` })
      expect(patch).toEqual({ status: 403, json: { error: "Only owners and admins can change funds and categories." } })
      const del = await call("DELETE", `/api/donations/options/${ids.building}`)
      expect(del.status).toBe(403)
      const list = await call("GET", "/api/donations/options?type=fund")
      expect(list.status).toBe(200)
      const still = await admin.from("org_donation_options").select("name").eq("id", ids.building).single()
      expect((still.data as { name: string }).name).toBe(`${PREFIX} Building`)
    } finally {
      await context.close()
    }
  })

  test("tags: the sheet opens from Donors with counts, and a count shows those people", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openSetup(page)
    await expect(tagRow(page, `${PREFIX} Board`)).toContainText("2 people")
    await expect(tagRow(page, `${PREFIX} Board members`)).toContainText("1 person")
    await expect(tagRow(page, `${PREFIX} Lonely`)).toContainText("No one")
    await expect(tagRow(page, `${PREFIX} Board`)).toHaveCount(1)
    await settledShot(page, "fields-tags-owner-light-1440")

    await tagRow(page, `${PREFIX} Board`).getByTestId("tag-people").click()
    await expect(setupSheet(page)).toHaveCount(0)
    await expect(page.getByTestId("donor-row")).toHaveCount(2)
    await expect(page.getByTestId("donors-table")).toContainText(`${PREFIX} Anna Both`)
    await expect(page.getByTestId("donors-table")).toContainText(`${PREFIX} Ben Board`)
  })

  test("tags: rename, and a name taken in another case is refused", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openSetup(page)
    await chooseAction(page, tagRow(page, `${PREFIX} Lonely`), "rename")
    const input = setupSheet(page).getByTestId("tag-rename-input")
    await expect(input).toBeFocused()
    await input.fill(`${PREFIX} board`)
    await input.press("Enter")
    await expect(setupSheet(page).getByRole("alert")).toHaveText(`There's already a tag called ${PREFIX} board.`)
    await input.fill(`${PREFIX} Prayer team`)
    await input.press("Enter")
    await expect(tagRow(page, `${PREFIX} Prayer team`)).toBeVisible()
    const { data } = await admin.from("tags").select("name").eq("id", ids.lonely).single()
    expect((data as { name: string }).name).toBe(`${PREFIX} Prayer team`)
  })

  test("tags: delete warns about reports and drafts; merge moves people and repoints them", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openSetup(page)

    // Delete: the warning lines, then Cancel.
    await chooseAction(page, tagRow(page, `${PREFIX} Board`), "delete")
    const panel = setupSheet(page).getByTestId("tag-delete-panel")
    await expect(panel).toContainText("2 people lose this tag. This can't be undone.")
    await expect(panel).toContainText("1 saved report uses this tag and will come up empty.")
    await expect(panel).toContainText("1 draft email will ask for its group again.")
    await expect(panel.getByRole("button", { name: "Cancel" })).toBeFocused()
    await settledShot(page, "fields-tags-delete-light-1440")
    await panel.getByRole("button", { name: "Cancel" }).click()
    await expect(panel).toHaveCount(0)

    // Merge Board into Board members.
    await chooseAction(page, tagRow(page, `${PREFIX} Board`), "merge")
    const merge = setupSheet(page).getByTestId("tag-merge-panel")
    await expect(merge.getByTestId("tag-merge-confirm")).toHaveCount(0)
    await merge.getByTestId("tag-merge-select").selectOption({ label: `${PREFIX} Board members` })
    await expect(merge.getByTestId("tag-merge-lines")).toContainText(
      `Move 2 people from ${PREFIX} Board to ${PREFIX} Board members, then delete ${PREFIX} Board?`
    )
    await expect(merge.getByTestId("tag-merge-lines")).toContainText("People with both keep one.")
    await expect(merge.getByTestId("tag-merge-lines")).toContainText(
      `1 saved report and 1 draft email will use ${PREFIX} Board members instead.`
    )
    await settledShot(page, "fields-tags-merge-light-1440")
    await merge.getByTestId("tag-merge-confirm").click()
    await expect(tagRow(page, `${PREFIX} Board`)).toHaveCount(0)
    await expect(tagRow(page, `${PREFIX} Board members`)).toContainText("2 people")

    const gone = await admin.from("tags").select("id").eq("id", ids.board)
    expect(gone.data).toEqual([])
    const { data: joins } = await admin.from("donor_tags").select("donor_id, tag_id").in("donor_id", [ids.anna, ids.ben])
    expect((joins ?? []).map((j) => `${j.donor_id}:${j.tag_id}`).sort()).toEqual(
      [`${ids.anna}:${ids.members}`, `${ids.ben}:${ids.members}`].sort()
    )
    const report = await admin.from("saved_reports").select("filter_criteria").eq("id", ids.report).single()
    expect(JSON.stringify(report.data)).toContain(ids.members)
    expect(JSON.stringify(report.data)).not.toContain(ids.board)
    const draft = await admin.from("mailings").select("audience").eq("id", ids.draft).single()
    expect((draft.data as { audience: { group: { tagId: string } } }).audience.group.tagId).toBe(ids.members)
    // The other organisation's tag of the same name is still there.
    const other = await admin.from("tags").select("name").eq("id", ids.otherTag).single()
    expect((other.data as { name: string }).name).toBe(`${PREFIX} Board`)
    const { data: log } = await admin
      .from("audit_logs")
      .select("summary")
      .eq("org_id", orgId)
      .eq("action", "tag.merged")
      .like("summary", `%${PREFIX} Board%`)
    expect((log ?? []).length).toBe(1)

    // Delete the renamed one for good.
    await chooseAction(page, tagRow(page, `${PREFIX} Prayer team`), "delete")
    await expect(setupSheet(page).getByTestId("tag-delete-panel")).toContainText("No one has this tag.")
    await setupSheet(page).getByTestId("tag-delete-confirm").click()
    await expect(tagRow(page, `${PREFIX} Prayer team`)).toHaveCount(0)
    expect((await admin.from("tags").select("id").eq("id", ids.lonely)).data).toEqual([])
  })

  test("fields: add, edit and delete", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await openSetup(page)
    const sheet = setupSheet(page)

    await sheet.getByTestId("field-add-open").click()
    const add = sheet.getByTestId("field-add-panel")
    await expect(add.getByTestId("field-label-input")).toBeFocused()
    await add.getByTestId("field-save").click()
    await expect(add.getByRole("alert")).toHaveText("Type a label first.")
    await add.getByTestId("field-label-input").fill(`${PREFIX} Church`)
    await add.getByTestId("field-save").click()
    await expect(fieldRow(page, `${PREFIX} Church`)).toContainText("Text")

    await sheet.getByTestId("field-add-open").click()
    await add.getByTestId("field-label-input").fill(`${PREFIX} Newsletter`)
    await add.getByTestId("field-type-select").selectOption("select")
    await add.getByTestId("field-save").click()
    await expect(add.getByRole("alert")).toHaveText("Add at least one choice.")
    await add.getByTestId("field-choices-input").fill("Paper\nEmail\npaper")
    await settledShot(page, "fields-tags-add-field-light-1440")
    await add.getByTestId("field-save").click()
    await expect(fieldRow(page, `${PREFIX} Newsletter`)).toContainText("A choice of: Paper, Email")

    // Edit: the label and choices change, the type cannot.
    await chooseAction(page, fieldRow(page, `${PREFIX} Newsletter`), "rename")
    const edit = sheet.getByTestId("field-edit-panel")
    await expect(edit).toContainText("The type can't be changed.")
    await expect(edit.getByTestId("field-type-select")).toHaveCount(0)
    await edit.getByTestId("field-label-input").fill(`${PREFIX} church`)
    await edit.getByTestId("field-save").click()
    await expect(edit.getByRole("alert")).toHaveText(`There's already a field called ${PREFIX} church.`)
    await edit.getByTestId("field-label-input").fill(`${PREFIX} Letter by`)
    await edit.getByTestId("field-choices-input").fill("Paper\nEmail\nNone")
    await edit.getByTestId("field-save").click()
    await expect(fieldRow(page, `${PREFIX} Letter by`)).toContainText("A choice of: Paper, Email, None")
    const { data: saved } = await admin
      .from("custom_field_definitions")
      .select("label, field_type, options")
      .eq("org_id", orgId)
      .eq("label", `${PREFIX} Letter by`)
      .single()
    expect(saved).toEqual({ label: `${PREFIX} Letter by`, field_type: "select", options: ["Paper", "Email", "None"] })

    await chooseAction(page, fieldRow(page, `${PREFIX} Church`), "delete")
    const del = sheet.getByTestId("field-delete-panel")
    await expect(del).toContainText("The field disappears from profiles, imports and exports.")
    await del.getByTestId("field-delete-confirm").click()
    await expect(fieldRow(page, `${PREFIX} Church`)).toHaveCount(0)
    const { data: left } = await admin.from("custom_field_definitions").select("label").eq("org_id", orgId).like("label", `${PREFIX} %`)
    expect(left).toEqual([{ label: `${PREFIX} Letter by` }])
  })

  test("fields and tags: a member sees text and can add a tag, nothing else", async ({ browser }) => {
    const context = await memberContext(browser)
    try {
      const page = await context.newPage()
      await page.setViewportSize({ width: 1440, height: 900 })
      await openSetup(page)
      const sheet = setupSheet(page)
      await expect(sheet).toContainText("Only owners and admins can change these.")
      await expect(sheet.getByTestId("row-menu")).toHaveCount(0)
      await expect(sheet.getByTestId("field-add-open")).toHaveCount(0)
      await expect(fieldRow(page, `${PREFIX} Letter by`)).toBeVisible()
      await sheet.getByTestId("tag-add-input").fill(`${PREFIX} Volunteers`)
      await sheet.getByTestId("tag-add-button").click()
      await expect(tagRow(page, `${PREFIX} Volunteers`)).toContainText("No one")
      await settledShot(page, "fields-tags-member-light-1440")
    } finally {
      await context.close()
    }
  })

  test("the old Settings addresses open the sheets, and Settings no longer lists them", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/settings?tab=donation-options")
    await expect(fundsSheet(page).getByTestId("fund-list")).toBeVisible()
    await expect(page).toHaveURL(/\/dashboard\?view=donations$/)

    await page.goto("/settings?tab=custom-fields")
    await expect(setupSheet(page).getByTestId("tag-list")).toBeVisible()
    await expect(page).toHaveURL(/\/dashboard\?view=donor-crm$/)

    // The older rename path (v1 Settings and the phone app's route) keeps the QuickBooks name too.
    const renamed = await page.evaluate(async (path) => {
      const res = await fetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Zz3b Building fund" }),
      })
      return res.status
    }, `/api/donations/options/${ids.building}`)
    expect(renamed).toBe(200)
    const kept = await admin.from("org_donation_options").select("name, qb_name").eq("id", ids.building).single()
    expect(kept.data).toEqual({ name: `${PREFIX} Building fund`, qb_name: `${PREFIX} Building` })

    await loaded(page, "/settings?tab=profile")
    const list = page.getByTestId("settings-v2")
    await expect(list.getByRole("link", { name: "Funds and categories" })).toHaveCount(0)
    await expect(list.getByRole("link", { name: "Custom fields" })).toHaveCount(0)
    // Year-end statements moved to Mailings in 3c, so Settings lists none of the three.
    await expect(list.getByRole("link", { name: "Year-end statements" })).toHaveCount(0)
  })

  for (const scheme of ["light", "dark"] as const) {
    test(`review screenshots, ${scheme}`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.emulateMedia({ colorScheme: scheme })
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      for (const width of [1440, 375]) {
        await page.setViewportSize({ width, height: width === 375 ? 812 : 900 })
        await openFunds(page)
        await settledShot(page, `funds-sheet-${scheme}-${width}`)
        await openSetup(page)
        await settledShot(page, `fields-tags-${scheme}-${width}`)
        await chooseAction(page, tagRow(page, `${PREFIX} Board members`), "merge")
        await setupSheet(page).getByTestId("tag-merge-select").selectOption({ label: `${PREFIX} Volunteers` })
        await settledShot(page, `fields-tags-merge-${scheme}-${width}`)
      }
    })
  }
})
