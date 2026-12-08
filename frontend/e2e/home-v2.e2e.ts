import { expect, test, type Locator, type Page } from "@playwright/test"

import { loadGivingPacing } from "@/lib/pacing/service"
import { logTouchpoint } from "@/lib/meter/log-touchpoint"
import { setMeterCapacity } from "@/lib/meter/service"

import { admin, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Home against the local stack. The suite inserts its own donors
 * (named "E2E Home ...") and everything under them, and removes them again;
 * `experience_v2` is switched off afterwards, the other switches stay on as the
 * other suites expect. The server computes "today" from the real clock, so no
 * fake browser clock is used here.
 */

const PREFIX = "E2E Home"
const READY = `${PREFIX} Ready`
const DUE = `${PREFIX} Due`
const GIFT = `${PREFIX} Gift`
const LAPSED = `${PREFIX} Lapsed`
const SUBJECT = "E2E Home follow-up"
const NUMBER_WORDS = ["", "One", "Two", "Three", "Four", "Five", "Six"]

let orgId = ""
let ownerId = ""
const ids = { ready: "", due: "", gift: "", giftDonation: "", task: "", lapsed: "" }

const homeLocal = (d = new Date()) => d.toLocaleDateString("en-CA") // YYYY-MM-DD in the machine's zone

const money = (n: number) => {
  const whole = Math.round(n * 100) % 100 === 0
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
}

/** Removes everything this suite inserted, found by name so a dead earlier run is cleaned up too. */
async function cleanup() {
  if (!orgId) return
  const { data } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX}%`)
  const donorIds = (data ?? []).map((d) => d.id)
  if (donorIds.length) {
    for (const table of ["interactions", "donations", "meter_asks", "donor_meters"] as const) {
      const { error } = await admin.from(table).delete().in("donor_id", donorIds)
      if (error) throw new Error(`${table}: ${error.message}`)
    }
    const { error } = await admin.from("donors").delete().in("id", donorIds)
    if (error) throw new Error(`donors: ${error.message}`)
  }
}

async function insertDonor(name: string): Promise<string> {
  const { data, error } = await admin.from("donors").insert({ org_id: orgId, display_name: name }).select("id").single()
  if (error || !data) throw new Error(error?.message ?? "donor insert failed")
  return data.id
}

test.beforeAll(async () => {
  orgId = await sampleOrgId()
  ensureReviewDir()
  await cleanup()
  for (const key of ["experience_v2", "touchpoint_meter", "quick_log", "giving_pacing"]) {
    await setFeature(orgId, key, true)
  }

  const email = process.env.SEED_OWNER_EMAIL
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (usersError) throw new Error(usersError.message)
  const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
  if (!owner) throw new Error("Sample owner not found")
  ownerId = owner.id

  // (a) a full meter: capacity 5, one coffee (50 points)
  ids.ready = await insertDonor(READY)
  const cap = await setMeterCapacity(admin, { orgId, donorId: ids.ready, userId: null, capacity: 5 })
  if (!cap.ok) throw new Error(cap.message)
  const coffee = await logTouchpoint(admin, { orgId, userId: null, donorId: ids.ready, kind: "coffee" })
  if (!coffee.ok) throw new Error(coffee.message)

  // (b) a pending task due now, plus one touchpoint this week by the owner
  ids.due = await insertDonor(DUE)
  const task = await logTouchpoint(admin, {
    orgId,
    userId: ownerId,
    donorId: ids.due,
    type: "task",
    subject: SUBJECT,
    content: "",
    date: new Date().toISOString(),
  })
  if (!task.ok) throw new Error(task.message)
  ids.task = task.interaction.id
  const text = await logTouchpoint(admin, { orgId, userId: ownerId, donorId: ids.due, kind: "text", content: "E2E Home text" })
  if (!text.ok) throw new Error(text.message)

  // (c) one unacknowledged $5,000 gift dated today
  ids.gift = await insertDonor(GIFT)
  const { data: gift, error } = await admin
    .from("donations")
    .insert({ org_id: orgId, donor_id: ids.gift, amount: 5000, date: homeLocal() })
    .select("id")
    .single()
  if (error || !gift) throw new Error(error?.message ?? "donation insert failed")
  ids.giftDonation = gift.id
})

test.afterAll(async () => {
  await removeHomeTeammate()
  await cleanup()
  await setFeature(orgId, "experience_v2", false)
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
})

const home = (page: Page) => page.getByTestId("home-v2")
const needs = (page: Page) => page.getByTestId("needs-you")
const week = (page: Page) => page.getByTestId("week-touchpoints")

async function openHome(page: Page) {
  await page.goto("/dashboard")
  await expect(home(page)).toBeVisible()
  await expect(home(page)).not.toHaveAttribute("aria-busy", "true")
  await expect(page.getByTestId("home-headline")).toBeVisible()
}

/** The donor's row: in the main list, else after opening the "more" buttons. */
async function findRow(page: Page, name: string): Promise<Locator> {
  const row = needs(page).getByTestId("need-row").filter({ hasText: name })
  if ((await row.count()) === 0) {
    const buttons = needs(page).locator("button[aria-expanded]")
    for (const button of await buttons.all()) {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click()
      if ((await row.count()) > 0) break
    }
  }
  await expect(row).toHaveCount(1)
  return row
}

/** Gifts' sum and count in a date range, paged: a plain select stops at 1,000 rows. */
async function sumGifts(start: string, end: string) {
  let total = 0
  let count = 0
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("donations")
      .select("amount")
      .eq("org_id", orgId)
      .gte("date", start)
      .lte("date", end)
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const r of data ?? []) {
      total += Math.round((Number(r.amount) || 0) * 100)
      count += 1
    }
    if (!data || data.length < 1000) break
  }
  return { total: total / 100, count }
}

/** Non-task touchpoints this week (Monday on) written by the owner. */
async function ownerWeekCount() {
  const since = new Date()
  since.setHours(0, 0, 0, 0)
  since.setDate(since.getDate() - ((since.getDay() + 6) % 7))
  let count = 0
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("interactions")
      .select("id")
      .eq("org_id", orgId)
      .eq("created_by", ownerId)
      .neq("type", "task")
      .gte("created_at", since.toISOString())
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    count += data?.length ?? 0
    if (!data || data.length < 1000) break
  }
  return count
}

const taskStatus = async () =>
  (await admin.from("interactions").select("status").eq("id", ids.task).single()).data?.status
const acknowledged = async () =>
  (await admin.from("donations").select("acknowledgment_sent_at").eq("id", ids.giftDonation).single()).data
    ?.acknowledgment_sent_at

test.describe.configure({ mode: "serial" })

test("Home shows the v2 screen with a headline that counts the main list", async ({ page }) => {
  await openHome(page)
  const headline = page.getByTestId("home-headline")
  await expect(headline).toHaveText(/^Good (morning|afternoon|evening)/)
  await expect(headline).toHaveText(/needs? you today\.$/)
  const rows = (await needs(page).getByTestId("need-row").count()) + (await needs(page).getByTestId("need-resolved").count())
  expect(rows).toBeGreaterThanOrEqual(1)
  expect(rows).toBeLessThanOrEqual(6)
  await expect(headline).toContainText(rows === 1 ? "One person needs you today." : `${NUMBER_WORDS[rows]} people need you today.`)
})

test("Needs you lists the ready donor, the due follow-up and the new gift", async ({ page }) => {
  await openHome(page)

  const ready = await findRow(page, READY)
  await expect(ready).toHaveAttribute("data-reason", "ready_to_ask")
  await expect(ready).toContainText("Ready")

  const due = await findRow(page, DUE)
  await expect(due).toHaveAttribute("data-reason", "follow_up_due")
  await expect(due).toContainText("Due today.")
  await expect(due).toContainText(SUBJECT)

  const gift = await findRow(page, GIFT)
  await expect(gift).toHaveAttribute("data-reason", "thank_them")
  await expect(gift.getByText(/^Their \$5,000 gift arrived today/)).toBeVisible()
})

test("at most one filled primary button is on the screen", async ({ page }) => {
  await openHome(page)
  expect(await home(page).locator("button.bg-indigo, a.bg-indigo").count()).toBeLessThanOrEqual(1)
})

test("Giving this year equals the database's fiscal year to date", async ({ page }) => {
  await openHome(page)
  const pacing = await loadGivingPacing(admin as never, orgId)
  const { total } = await sumGifts(pacing.thisYear.start, pacing.thisYear.end)
  await expect(page.getByTestId("giving-this-year")).toBeVisible()
  await expect(page.getByTestId("giving-total")).toHaveText(money(total))
})

test("Arrived in the last 7 days equals the database's last 7 local days", async ({ page }) => {
  await openHome(page)
  const start = new Date()
  start.setDate(start.getDate() - 6)
  const { total, count } = await sumGifts(homeLocal(start), homeLocal())
  expect(count).toBeGreaterThanOrEqual(1) // the $5,000 gift
  await expect(page.getByTestId("recent-gifts")).toContainText(
    `${count} ${count === 1 ? "gift" : "gifts"} · ${money(total)}`
  )
})

test("marking a follow-up done confirms, saves, and Undo brings it back", async ({ page }) => {
  await openHome(page)
  expect(await taskStatus()).toBe("pending")
  await findRow(page, DUE)
  await needs(page).getByRole("button", { name: `Mark follow-up with ${DUE} done` }).click()

  const done = needs(page).getByTestId("need-resolved").filter({ hasText: DUE })
  await expect(done).toContainText("Marked done.")
  await expect.poll(taskStatus).toBe("completed")

  await done.getByRole("button", { name: "Undo" }).click()
  await expect(needs(page).getByTestId("need-resolved")).toHaveCount(0)
  await expect(needs(page).getByTestId("need-row").filter({ hasText: DUE })).toHaveCount(1)
  await expect.poll(taskStatus).toBe("pending")
})

test("marking a gift thanked confirms, saves, and Undo brings it back", async ({ page }) => {
  await openHome(page)
  expect(await acknowledged()).toBeNull()
  const row = await findRow(page, GIFT)
  await row.getByRole("button", { name: "Mark thanked" }).click()

  const done = needs(page).getByTestId("need-resolved").filter({ hasText: GIFT })
  await expect(done).toContainText("Marked as thanked.")
  await expect.poll(acknowledged).not.toBeNull()

  await done.getByRole("button", { name: "Undo" }).click()
  await expect(needs(page).getByTestId("need-resolved")).toHaveCount(0)
  await expect(needs(page).getByTestId("need-row").filter({ hasText: GIFT })).toHaveCount(1)
  await expect.poll(acknowledged).toBeNull()
})

test("a gift thanked elsewhere shows the toast, no confirmation, and leaves the marks alone", async ({ page }) => {
  await openHome(page)
  const row = await findRow(page, GIFT)
  const yesterday = new Date(Date.now() - 86_400_000).toISOString()
  const read = async () =>
    (await admin.from("donations").select("acknowledgment_sent_at, acknowledgment_sent_by").eq("id", ids.giftDonation).single())
      .data
  try {
    const { error } = await admin
      .from("donations")
      .update({ acknowledgment_sent_at: yesterday, acknowledgment_sent_by: "Teammate" })
      .eq("id", ids.giftDonation)
    if (error) throw new Error(error.message)
    const before = await read()

    await row.getByRole("button", { name: "Mark thanked" }).click()
    await expect(page.getByText("Already marked as thanked.")).toBeVisible()
    await expect(needs(page).getByTestId("need-resolved")).toHaveCount(0)
    expect(await read()).toEqual(before)
    expect(new Date(before?.acknowledgment_sent_at ?? "").toISOString()).toBe(yesterday)
    expect(before?.acknowledgment_sent_by).toBe("Teammate")
  } finally {
    await admin
      .from("donations")
      .update({ acknowledgment_sent_at: null, acknowledgment_sent_by: null })
      .eq("id", ids.giftDonation)
  }
})

test("a follow-up done elsewhere shows the toast and stays done", async ({ page }) => {
  await openHome(page)
  await findRow(page, DUE)
  try {
    await admin.from("interactions").update({ status: "completed" }).eq("id", ids.task)
    await needs(page).getByRole("button", { name: `Mark follow-up with ${DUE} done` }).click()
    await expect(page.getByText("That follow-up was already done.")).toBeVisible()
    await expect(needs(page).getByTestId("need-resolved")).toHaveCount(0)
    expect(await taskStatus()).toBe("completed")
  } finally {
    await admin.from("interactions").update({ status: "pending" }).eq("id", ids.task)
  }
})

test("Slipping away lists a donor who gave two years running and stopped", async ({ page }) => {
  const monthsAgo = (n: number) => {
    const d = new Date()
    d.setDate(15)
    d.setMonth(d.getMonth() - n)
    return d
  }
  const older = homeLocal(monthsAgo(30))
  const newer = monthsAgo(18)
  try {
    ids.lapsed = await insertDonor(LAPSED)
    const { error } = await admin.from("donations").insert([
      { org_id: orgId, donor_id: ids.lapsed, amount: 5_000_000, date: older },
      { org_id: orgId, donor_id: ids.lapsed, amount: 5_000_000, date: homeLocal(newer) },
    ])
    if (error) throw new Error(error.message)
    await admin
      .from("donors")
      .update({ last_donation_date: homeLocal(newer), last_donation_amount: 5_000_000, total_lifetime_value: 10_000_000 })
      .eq("id", ids.lapsed)

    await openHome(page)
    const row = await findRow(page, LAPSED)
    await expect(row).toHaveAttribute("data-reason", "slipping_away")
    const when = newer.toLocaleString("en-US", { month: "long", year: "numeric" })
    await expect(row).toContainText(`Gave two years running. Nothing has arrived since ${when}.`)
    await expect(row.getByRole("link", { name: "See what happened" })).toHaveAttribute(
      "href",
      `/dashboard/donors/${ids.lapsed}`
    )
  } finally {
    // Only this test runs with the lapsed donor: its large gifts would distort the giving chart.
    if (ids.lapsed) {
      await admin.from("donations").delete().eq("donor_id", ids.lapsed)
      await admin.from("donors").delete().eq("id", ids.lapsed)
      ids.lapsed = ""
    }
  }
})

test("an open Marked done confirmation survives a background reload, and Undo works", async ({ page }) => {
  await openHome(page)
  const before = await ownerWeekCount()
  await findRow(page, DUE)
  await needs(page).getByRole("button", { name: `Mark follow-up with ${DUE} done` }).click()
  const done = needs(page).getByTestId("need-resolved").filter({ hasText: DUE })
  await expect(done).toContainText("Marked done.")

  // Log a touchpoint from the capture bar: that reloads Home quietly.
  await page.getByRole("button", { name: "Tell Scout what happened, or ask anything" }).click()
  await page.getByRole("dialog").getByRole("option", { name: "Log a touchpoint" }).click()
  const dialog = page.getByRole("dialog", { name: "Log a touchpoint" })
  await dialog.getByLabel("Donor").fill(READY)
  await dialog.getByRole("button", { name: new RegExp(READY) }).first().click()
  await dialog.getByRole("radio", { name: /^Text/ }).click()
  await dialog.getByLabel("Note (optional)").fill("E2E Home reload")
  await dialog.getByRole("button", { name: "Log touchpoint" }).click()

  // Home holds the reload back while the confirmation is open (the undo window is 8 seconds).
  await expect(dialog).toBeHidden()
  await expect(done).toContainText("Marked done.")
  await expect(done.getByRole("button", { name: "Undo" })).toBeVisible()

  await done.getByRole("button", { name: "Undo" }).click()
  await expect(needs(page).getByTestId("need-resolved")).toHaveCount(0)
  await expect(needs(page).getByTestId("need-row").filter({ hasText: DUE })).toHaveCount(1)
  await expect.poll(taskStatus).toBe("pending")
  // The held reload runs once the confirmation is closed: the new touchpoint shows.
  await expect(week(page)).toContainText(new RegExp(`(?<!\\d)${before + 1} touchpoints?`))
})

for (const [width, height] of [
  [768, 1024],
  [1440, 900],
] as const) {
  test(`Home loads without page errors or console errors at ${width}x${height}`, async ({ page }) => {
    const problems: string[] = []
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.split("\n")[0]}`))
    page.on("console", (m) => {
      if (m.type() === "error") problems.push(`console.error: ${m.text().split("\n")[0]}`)
    })
    await page.setViewportSize({ width, height })
    await openHome(page)
    await page.waitForLoadState("networkidle")
    expect(problems).toEqual([])
  })
}

test("the team panel counts this week's touchpoints and moves when one is logged", async ({ page }) => {
  await openHome(page)
  const before = await ownerWeekCount()
  expect(before).toBeGreaterThanOrEqual(1)
  const count = (n: number) => new RegExp(`(?<!\\d)${n} touchpoints?`)
  await expect(week(page)).toContainText(count(before))

  const due = await findRow(page, DUE)
  await due.getByRole("button", { name: "Log it" }).click()
  const dialog = page.getByRole("dialog", { name: "Log a touchpoint" })
  await expect(dialog.getByText(DUE)).toBeVisible()
  await dialog.getByRole("radio", { name: /^Text/ }).click()
  await dialog.getByLabel("Note (optional)").fill("E2E Home quick log")
  await dialog.getByRole("button", { name: "Log touchpoint" }).click()

  await expect(week(page)).toContainText(count(before + 1)) // no reload
  expect(await ownerWeekCount()).toBe(before + 1)
})

const HOME_TEAMMATE_EMAIL = "e2e-home-teammate@example.test"

/** Removes the teammate login this file makes (its membership first; leaving clears its task owners). */
async function removeHomeTeammate() {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  const user = data.users.find((u) => u.email?.toLowerCase() === HOME_TEAMMATE_EMAIL)
  if (!user) return
  await admin.from("organization_members").delete().eq("user_id", user.id)
  await admin.from("interactions").update({ created_by: null }).eq("created_by", user.id)
  const r = await admin.auth.admin.deleteUser(user.id)
  if (r.error) throw new Error(r.error.message)
}

test("with a teammate, Needs you leaves out a follow-up that is theirs and keeps mine and nobody's", async ({ page }) => {
  test.setTimeout(90_000)
  // Same due moment for all three: Needs you orders follow-ups by due day, then name, so the
  // teammate's sits between the other two and cannot be missing for being past a cap.
  const names = { mine: `${PREFIX} Owner A Mine`, mate: `${PREFIX} Owner B Mate`, nobody: `${PREFIX} Owner C Nobody` }
  const donorIds: string[] = []
  await removeHomeTeammate()
  try {
    const created = await admin.auth.admin.createUser({
      email: HOME_TEAMMATE_EMAIL,
      password: `E2E-${crypto.randomUUID()}`,
      email_confirm: true,
      user_metadata: { full_name: "E2E Home Teammate" },
    })
    if (created.error || !created.data.user) throw new Error(created.error?.message ?? "teammate not created")
    const mateId = created.data.user.id
    const member = await admin.from("organization_members").insert({ user_id: mateId, organization_id: orgId, role: "member" })
    if (member.error) throw new Error(`organization_members: ${member.error.message}`)

    const due = new Date().toISOString()
    for (const [key, assignedTo] of [
      ["mine", ownerId],
      ["mate", mateId],
      ["nobody", null],
    ] as const) {
      const donorId = await insertDonor(names[key])
      donorIds.push(donorId)
      const task = await logTouchpoint(admin, {
        orgId,
        userId: ownerId,
        donorId,
        type: "task",
        subject: `${PREFIX} owner follow-up ${key}`,
        content: "",
        date: due,
      })
      if (!task.ok) throw new Error(task.message)
      if (assignedTo) {
        const { error } = await admin.from("interactions").update({ assigned_to: assignedTo }).eq("id", task.interaction.id)
        if (error) throw new Error(error.message)
      }
    }

    await openHome(page)
    const mine = await findRow(page, names.mine)
    await expect(mine).toHaveAttribute("data-reason", "follow_up_due")
    const nobody = await findRow(page, names.nobody)
    await expect(nobody).toHaveAttribute("data-reason", "follow_up_due")
    // Every "more" list is open by now (findRow opened them looking for the rows above, or they were not needed);
    // open any still closed, then the teammate's follow-up is nowhere.
    for (const button of await needs(page).locator("button[aria-expanded]").all()) {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click()
    }
    await expect(needs(page).getByTestId("need-row").filter({ hasText: names.mate })).toHaveCount(0)
    await expect(home(page).getByText(`${PREFIX} owner follow-up mate`)).toHaveCount(0)
  } finally {
    await removeHomeTeammate()
    if (donorIds.length) {
      await admin.from("interactions").delete().in("donor_id", donorIds)
      await admin.from("donors").delete().in("id", donorIds)
    }
  }
})

test("with the switch off the old Home is back", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    await page.goto("/dashboard")
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible()
    await expect(page.getByTestId("home-v2")).toHaveCount(0)
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})

/* ───────── Screenshots for a human to look at (not assertions) ───────── */

for (const scheme of ["light", "dark"] as const) {
  test.describe(`review screenshots, ${scheme}`, () => {
    test.use({ colorScheme: scheme })

    test(`Home, ${scheme}, four widths`, async ({ page }) => {
      test.setTimeout(180_000)
      await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
      for (const width of [375, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 })
        await openHome(page)
        await page.waitForLoadState("networkidle")
        // Home scrolls inside the app frame: make the window as tall as the content.
        for (let i = 0; i < 2; i++) {
          const extra = await page.evaluate(() => {
            let most = 0
            for (const el of document.querySelectorAll("*")) most = Math.max(most, el.scrollHeight - el.clientHeight)
            return most
          })
          if (extra <= 0) break
          await page.setViewportSize({ width, height: page.viewportSize()!.height + extra })
          await page.waitForTimeout(400)
        }
        await reviewShot(page, `home-${scheme}-${width}`)
      }
    })
  })
}

test("review: 768 wide, scrolled down, to see the side menu", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 })
  await openHome(page)
  await page.waitForLoadState("networkidle")
  await page.evaluate(() => {
    let best: Element | null = null
    for (const el of document.querySelectorAll("*")) {
      if (el.scrollHeight - el.clientHeight > 100 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) {
        if (!best || el.scrollHeight > best.scrollHeight) best = el
      }
    }
    if (best) best.scrollTop = 900
    else window.scrollTo(0, 900)
  })
  await page.waitForTimeout(500)
  await reviewShot(page, "home-light-768-scrolled")
})
