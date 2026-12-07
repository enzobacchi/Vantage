import { expect, test, type Locator, type Page } from "@playwright/test"

import { SAMPLE_ORG_NAME } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, setFeature } from "./v2-helpers"

/**
 * Experience v2 Tasks (`/dashboard?view=tasks`) against the LOCAL stack only.
 *
 * Covers: the three groups and their wording, agreement with Home's "Needs you",
 * mark done and Undo (follow-ups and to-dos, the eight-second window and the done
 * list), adding a task with and without a person, the add window's errors, a task
 * a teammate finished first, another organisation's tasks never showing, the
 * "Added by me" pill, keyboard use, no sideways scroll at four widths, review
 * screenshots, and the v1 screen with the switch off.
 *
 * It runs in the sample organisation named by E2E_ORG_NAME ("Sample Outreach (Home)"
 * for this slice, port 3110; never "Sample Outreach (Local)"), inserts
 * its own people and tasks, all text starting "Zz16 ", and removes them again
 * (and at the start, in case an earlier run died). `experience_v2` is switched
 * off at the end, as `global-setup` expects.
 *
 * The signed-in user is the organisation's own owner: `global-setup` signs them in
 * and sets SEED_OWNER_EMAIL to their address.
 */

const HOME_ORG = SAMPLE_ORG_NAME
const OTHER_ORG = "Zz16 Other Organisation"
const TEAMMATE_EMAIL = "zz16-teammate@example.test"
const TASKS_URL = "/dashboard?view=tasks"
const P = "Zz16"

const NAMES = {
  overdue: `${P} Overdue Donor`,
  today: `${P} Today Donor`,
  next: `${P} Next Donor`,
  search: `${P} Searchable Donor`,
  elsewhere: `${P} Elsewhere Donor`,
  team: `${P} Team Donor`,
} as const
type DonorKey = keyof typeof NAMES

const T = {
  overdue: `${P} overdue follow-up`,
  today: `${P} due today follow-up`,
  todayTodo: `${P} due today todo`,
  next: `${P} next week follow-up`,
  doneTodo: `${P} todo for the done list`,
  added: `${P} call about pledge`,
  addedTodo: `${P} order receipt paper`,
  elsewhere: `${P} finished elsewhere`,
  otherFollowUp: `${P} other org follow-up`,
  otherTodo: `${P} other org todo`,
  otherDone: `${P} other org done todo`,
  teammate: `${P} teammate follow-up`,
  ownerTodo: `${P} owner todo`,
} as const

let orgId = ""
let ownerId = ""
let skipReason = ""
const donors = {} as Record<DonorKey, string>
const ids = { overdue: "", today: "", todayTodo: "", next: "" }

/** A local calendar day ("YYYY-MM-DD", in the machine's time zone) `offset` days from today. */
function dayFromToday(offset: number): string {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return d.toLocaleDateString("en-CA")
}

const noonUtc = (day: string) => `${day}T12:00:00.000Z`

/* ───────── Database set-up and clean-up ───────── */

async function mustSingleId(table: "donors" | "interactions" | "org_todos", row: Record<string, unknown>): Promise<string> {
  const { data, error } = await admin.from(table).insert(row).select("id").single()
  if (error || !data) throw new Error(`${table}: ${error?.message ?? "insert failed"}`)
  return (data as { id: string }).id
}

function insertDonor(name: string, org = orgId) {
  return mustSingleId("donors", { org_id: org, donor_type: "individual", display_name: name })
}

function insertFollowUp(
  donorId: string,
  text: string,
  day: string,
  opts: { org?: string; createdBy?: string | null; status?: "pending" | "completed" } = {}
) {
  return mustSingleId("interactions", {
    org_id: opts.org ?? orgId,
    donor_id: donorId,
    type: "task",
    status: opts.status ?? "pending",
    subject: text,
    content: text,
    date: noonUtc(day),
    created_by: opts.createdBy === undefined ? ownerId : opts.createdBy,
  })
}

function insertTodo(
  text: string,
  day: string,
  opts: { org?: string; createdBy?: string | null; doneAt?: string | null } = {}
) {
  return mustSingleId("org_todos", {
    org_id: opts.org ?? orgId,
    title: text,
    due_on: day,
    created_by: opts.createdBy === undefined ? ownerId : opts.createdBy,
    done_at: opts.doneAt ?? null,
  })
}

async function deleteOrgContents(org: string) {
  const { data: found, error } = await admin.from("donors").select("id").eq("org_id", org).ilike("display_name", `${P} %`)
  if (error) throw new Error(`donors: ${error.message}`)
  const donorIds = ((found ?? []) as Array<{ id: string }>).map((d) => d.id)
  if (donorIds.length) {
    for (const table of ["interactions", "donations", "meter_asks", "donor_meters"] as const) {
      const r = await admin.from(table).delete().in("donor_id", donorIds)
      if (r.error) throw new Error(`${table}: ${r.error.message}`)
    }
    const r = await admin.from("donors").delete().in("id", donorIds)
    if (r.error) throw new Error(`donors: ${r.error.message}`)
  }
  const todos = await admin.from("org_todos").delete().eq("org_id", org).ilike("title", `${P} %`)
  if (todos.error) throw new Error(`org_todos: ${todos.error.message}`)
}

async function removeTeammate() {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  const user = data.users.find((u) => u.email?.toLowerCase() === TEAMMATE_EMAIL)
  if (!user) return
  await admin.from("organization_members").delete().eq("user_id", user.id)
  await admin.from("interactions").update({ created_by: null }).eq("created_by", user.id)
  const r = await admin.auth.admin.deleteUser(user.id)
  if (r.error) throw new Error(r.error.message)
}

async function removeOtherOrg() {
  const { data, error } = await admin.from("organizations").select("id").eq("name", OTHER_ORG)
  if (error) throw new Error(`organizations: ${error.message}`)
  for (const org of (data ?? []) as Array<{ id: string }>) {
    await deleteOrgContents(org.id)
    const r = await admin.from("organizations").delete().eq("id", org.id)
    if (r.error) throw new Error(`organizations: ${r.error.message}`)
  }
}

async function cleanup() {
  await removeTeammate()
  await removeOtherOrg()
  if (orgId) await deleteOrgContents(orgId)
}

test.beforeAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  ensureReviewDir()

  const { data: org } = await admin.from("organizations").select("id").eq("name", HOME_ORG).maybeSingle()
  if (!org) {
    skipReason = `Organisation "${HOME_ORG}" does not exist on the local stack`
    return
  }
  orgId = (org as { id: string }).id

  const email = process.env.SEED_OWNER_EMAIL
  const { data: users, error: usersError } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (usersError) throw new Error(usersError.message)
  const owner = users.users.find((u) => u.email?.toLowerCase() === email?.toLowerCase())
  if (!owner) throw new Error("Sample owner not found")
  ownerId = owner.id

  const { data: member } = await admin
    .from("organization_members")
    .select("id")
    .eq("organization_id", orgId)
    .eq("user_id", ownerId)
    .maybeSingle()
  if (!member) {
    skipReason = `The signed-in owner is not a member of "${HOME_ORG}"`
    return
  }

  await cleanup()
  await setFeature(orgId, "experience_v2", true)

  for (const key of Object.keys(NAMES) as DonorKey[]) donors[key] = await insertDonor(NAMES[key])
  ids.overdue = await insertFollowUp(donors.overdue, T.overdue, dayFromToday(-3))
  ids.today = await insertFollowUp(donors.today, T.today, dayFromToday(0))
  ids.todayTodo = await insertTodo(T.todayTodo, dayFromToday(0))
  ids.next = await insertFollowUp(donors.next, T.next, dayFromToday(7))
})

test.afterAll(async () => {
  test.setTimeout(120_000)
  try {
    await cleanup()
  } finally {
    if (orgId) await setFeature(orgId, "experience_v2", false)
  }
})

test.beforeEach(async ({ page }) => {
  test.skip(skipReason !== "", skipReason)
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
})

/* ───────── Page helpers ───────── */

const screen = (page: Page) => page.getByTestId("tasks-v2")
const group = (page: Page, state: "overdue" | "today" | "upcoming") =>
  page.locator(`[data-testid="task-group"][data-state="${state}"]`)
const rowOf = (page: Page, text: string): Locator => page.getByTestId("task-row").filter({ hasText: text })
const dialog = (page: Page) => page.getByTestId("add-task-dialog")

async function openTasks(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(TASKS_URL)
  await expect(screen(page)).toBeVisible()
  // The skeleton shares the screen's test id; the button shows only once the page has loaded.
  await expect(page.getByTestId("tasks-add")).toBeVisible()
  // The sample organisation has more than 25 in some groups; open them so every test row is on the page.
  const more = page.getByRole("button", { name: /^Show all \d+$/ })
  for (let n = await more.count(); n > 0; n--) {
    await more.first().click()
    await expect(more).toHaveCount(n - 1)
  }
}

const statusOf = async (id: string) =>
  ((await admin.from("interactions").select("status").eq("id", id).single()).data as { status: string | null } | null)?.status

const doneAtOf = async (id: string) =>
  ((await admin.from("org_todos").select("done_at").eq("id", id).single()).data as { done_at: string | null } | null)?.done_at

/** Home's row for a donor: in the main list, else after opening the "more" buttons. */
async function findHomeRow(page: Page, name: string): Promise<Locator> {
  const needs = page.getByTestId("needs-you")
  const row = needs.getByTestId("need-row").filter({ hasText: name })
  if ((await row.count()) === 0) {
    for (const button of await needs.locator("button[aria-expanded]").all()) {
      if ((await button.getAttribute("aria-expanded")) === "false") await button.click()
      if ((await row.count()) > 0) break
    }
  }
  await expect(row).toHaveCount(1)
  return row
}

test.describe.configure({ mode: "serial" })

/* ───────── Cases ───────── */

test("groups come in order, with the spec's wording and summary", async ({ page }) => {
  await openTasks(page)
  await expect(rowOf(page, T.overdue)).toBeVisible()

  const states = await page.getByTestId("task-group").evaluateAll((els) => els.map((e) => e.getAttribute("data-state")))
  const order = ["overdue", "today", "upcoming"]
  expect(states.length).toBeGreaterThanOrEqual(3)
  expect([...states].sort((a, b) => order.indexOf(a ?? "") - order.indexOf(b ?? ""))).toEqual(states)

  await expect(group(page, "overdue").getByTestId("task-row").filter({ hasText: T.overdue })).toContainText("Was due")
  await expect(group(page, "today").getByTestId("task-row").filter({ hasText: T.today })).toContainText("Due today")
  const todo = group(page, "today").getByTestId("task-row").filter({ hasText: T.todayTodo })
  await expect(todo).toHaveAttribute("data-kind", "todo")
  await expect(todo).toContainText("To-do")
  const next = group(page, "upcoming").getByTestId("task-row").filter({ hasText: T.next })
  await expect(next).toHaveAttribute("data-kind", "follow_up")
  await expect(next).toContainText(NAMES.next)

  await expect(page.getByTestId("tasks-summary")).toContainText("overdue")
  await expect(page.getByTestId("tasks-summary")).toContainText("due today")
})

test("an overdue follow-up shows on Home and under Overdue on Tasks", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/dashboard")
  await expect(page.getByTestId("home-v2")).toBeVisible()
  await expect(page.getByTestId("home-headline")).toBeVisible()
  const row = await findHomeRow(page, NAMES.overdue)
  await expect(row).toHaveAttribute("data-reason", "follow_up_due")
  await expect(row).toContainText("Due 3 days ago.")
  await expect(row).toContainText(T.overdue)

  await openTasks(page)
  await expect(group(page, "overdue").getByTestId("task-row").filter({ hasText: NAMES.overdue })).toHaveCount(1)
})

test("Home says how many to-dos are due, never as a Needs you row, and See tasks opens Tasks", async ({ page }) => {
  const { count } = await admin
    .from("org_todos")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .is("done_at", null)
    .lte("due_on", dayFromToday(0))
  const due = count ?? 0
  expect(due).toBeGreaterThanOrEqual(1)

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/dashboard")
  await expect(page.getByTestId("home-headline")).toBeVisible()
  const line = page.getByTestId("home-todos-due")
  await expect(line).toContainText(due === 1 ? "1 to-do is due too." : `${due} to-dos are due too.`)
  await expect(page.getByTestId("need-row").filter({ hasText: T.todayTodo })).toHaveCount(0)

  await line.getByRole("button", { name: "See tasks" }).click()
  await expect(page).toHaveURL(/view=tasks/)
  await expect(page.getByTestId("tasks-add")).toBeVisible()

  // With nothing due, the line is gone.
  await admin.from("org_todos").update({ done_at: new Date().toISOString() }).eq("id", ids.todayTodo)
  try {
    await page.goto("/dashboard")
    await expect(page.getByTestId("home-headline")).toBeVisible()
    if (due === 1) await expect(page.getByTestId("home-todos-due")).toHaveCount(0)
  } finally {
    await admin.from("org_todos").update({ done_at: null }).eq("id", ids.todayTodo)
  }
})

test("mark done confirms in place, and Undo brings the row back", async ({ page }) => {
  await openTasks(page)
  const row = rowOf(page, T.today)
  await row.getByTestId("task-done").click()

  const resolved = page.getByTestId("task-resolved").filter({ hasText: T.today })
  await expect(resolved).toContainText("Done.")
  await expect(resolved.getByTestId("task-undo")).toBeVisible()
  // Mark done is gone, so focus moves to Undo (a keyboard user can still undo in time).
  await expect(resolved.getByTestId("task-undo")).toBeFocused()
  expect(await statusOf(ids.today)).toBe("completed")

  await resolved.getByTestId("task-undo").click()
  await expect(rowOf(page, T.today)).toBeVisible()
  await expect(page.getByTestId("task-resolved").filter({ hasText: T.today })).toHaveCount(0)
  expect(await statusOf(ids.today)).toBe("pending")
})

test("a to-do marked done leaves after eight seconds, shows under Show done, and Not done puts it back", async ({ page }) => {
  test.setTimeout(90_000)
  const todoId = await insertTodo(T.doneTodo, dayFromToday(0))
  await openTasks(page)

  await rowOf(page, T.doneTodo).getByTestId("task-done").click()
  const resolved = page.getByTestId("task-resolved").filter({ hasText: T.doneTodo })
  await expect(resolved).toContainText("Done.")
  expect(await doneAtOf(todoId)).not.toBeNull()

  // The undo window is eight seconds; a background reload never removes it earlier.
  await expect(resolved).toHaveCount(0, { timeout: 20_000 })
  await expect(rowOf(page, T.doneTodo)).toHaveCount(0)

  await page.getByTestId("tasks-show-done").click()
  const doneRow = page.getByTestId("done-row").filter({ hasText: T.doneTodo })
  await expect(doneRow).toHaveCount(1)

  await doneRow.getByTestId("done-undo").click()
  await expect(rowOf(page, T.doneTodo)).toBeVisible()
  await expect(doneRow).toHaveCount(0)
  expect(await doneAtOf(todoId)).toBeNull()
})

test("adding a task about a person writes a follow-up through logTouchpoint", async ({ page }) => {
  await openTasks(page)
  await page.getByTestId("tasks-add").click()
  await expect(dialog(page)).toBeVisible()

  await dialog(page).getByTestId("add-task-search").fill(NAMES.search)
  await dialog(page).getByRole("button", { name: new RegExp(NAMES.search) }).click()
  await expect(dialog(page).getByTestId("add-task-person")).toHaveText(NAMES.search)
  await dialog(page).getByTestId("add-task-text").fill(T.added)
  await dialog(page).getByTestId("add-task-save").click()

  await expect(page.getByText("Task added")).toBeVisible()
  const added = group(page, "upcoming").getByTestId("task-row").filter({ hasText: T.added })
  await expect(added).toHaveCount(1)
  await expect(added).toContainText("Due tomorrow")
  await expect(added).toContainText(NAMES.search)

  const { data, error } = await admin
    .from("interactions")
    .select("type, status, org_id, created_by, touchpoint_type, donor_id")
    .eq("org_id", orgId)
    .eq("subject", T.added)
  expect(error).toBeNull()
  const written = (data ?? []) as Array<{
    type: string
    status: string
    org_id: string
    created_by: string | null
    touchpoint_type: string | null
    donor_id: string
  }>
  expect(written).toHaveLength(1)
  expect(written[0].type).toBe("task")
  expect(written[0].status).toBe("pending")
  expect(written[0].donor_id).toBe(donors.search)
  // Set only by logTouchpoint(): the author and the kind.
  expect(written[0].created_by).toBe(ownerId)
  expect(written[0].touchpoint_type).not.toBeNull()
})

test("adding a task about no one writes a to-do", async ({ page }) => {
  await openTasks(page)
  await page.getByTestId("tasks-add").click()
  await dialog(page).getByTestId("add-task-who-none").click()
  await expect(dialog(page).getByTestId("add-task-search")).toHaveCount(0)
  await dialog(page).getByTestId("add-task-text").fill(T.addedTodo)
  await dialog(page).getByTestId("add-task-save").click()

  await expect(page.getByText("Task added")).toBeVisible()
  const added = rowOf(page, T.addedTodo)
  await expect(added).toHaveCount(1)
  await expect(added).toHaveAttribute("data-kind", "todo")
  await expect(added).toContainText("To-do")

  const { data, error } = await admin.from("org_todos").select("id, created_by, done_at").eq("org_id", orgId).eq("title", T.addedTodo)
  expect(error).toBeNull()
  const todos = (data ?? []) as Array<{ id: string; created_by: string | null; done_at: string | null }>
  expect(todos).toHaveLength(1)
  expect(todos[0].created_by).toBe(ownerId)
  expect(todos[0].done_at).toBeNull()
})

test("the add window names what is missing and moves focus there", async ({ page }) => {
  await openTasks(page)
  await page.getByTestId("tasks-add").click()
  await dialog(page).getByTestId("add-task-save").click()
  await expect(dialog(page).getByText("Choose who it is about.")).toBeVisible()
  await expect(dialog(page).getByTestId("add-task-search")).toBeFocused()

  await dialog(page).getByTestId("add-task-who-none").click()
  await dialog(page).getByTestId("add-task-save").click()
  await expect(dialog(page).getByText("Say what needs doing.")).toBeVisible()
  await expect(dialog(page).getByTestId("add-task-text")).toBeFocused()
  await expect(dialog(page).getByText("Choose who it is about.")).toHaveCount(0)

  await page.keyboard.press("Escape")
  await expect(dialog(page)).toHaveCount(0)
})

test("a task finished elsewhere shows the toast and is gone after the reload", async ({ page }) => {
  const id = await insertFollowUp(donors.elsewhere, T.elsewhere, dayFromToday(0))
  await openTasks(page)
  await expect(rowOf(page, T.elsewhere)).toBeVisible()

  const { error } = await admin.from("interactions").update({ status: "completed" }).eq("id", id)
  expect(error).toBeNull()

  await rowOf(page, T.elsewhere).getByTestId("task-done").click()
  await expect(page.getByText("That one was already done.")).toBeVisible()
  await expect(rowOf(page, T.elsewhere)).toHaveCount(0)
  await expect(page.getByTestId("task-resolved").filter({ hasText: T.elsewhere })).toHaveCount(0)
  expect(await statusOf(id)).toBe("completed")
})

test("another organisation's tasks never show, open or done", async ({ page }) => {
  let otherOrgId = ""
  try {
    const { data: org, error } = await admin
      .from("organizations")
      .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
      .select("id")
      .single()
    if (error || !org) throw new Error(`organizations: ${error?.message}`)
    otherOrgId = (org as { id: string }).id
    const donor = await insertDonor(`${P} Other Org Donor`, otherOrgId)
    await insertFollowUp(donor, T.otherFollowUp, dayFromToday(0), { org: otherOrgId, createdBy: null })
    await insertTodo(T.otherTodo, dayFromToday(0), { org: otherOrgId, createdBy: null })
    await insertTodo(T.otherDone, dayFromToday(-1), { org: otherOrgId, createdBy: null, doneAt: new Date().toISOString() })

    await openTasks(page)
    await expect(rowOf(page, T.next)).toBeVisible() // our own rows have loaded
    await page.getByTestId("tasks-show-done").click()
    // The list has opened and loaded: rows, or the empty sentence.
    await expect(
      page.getByTestId("done-row").first().or(page.getByText("Nothing has been marked done yet.")).first()
    ).toBeVisible()
    await page.waitForLoadState("networkidle")

    await expect(page.getByText(`${P} other org`, { exact: false })).toHaveCount(0)
    await expect(page.getByText(`${P} Other Org Donor`)).toHaveCount(0)
  } finally {
    await removeOtherOrg()
  }
})

test("keyboard: Tab reaches Add a task and a Mark done button, and Enter marks it done", async ({ page }) => {
  await openTasks(page)
  await expect(page.getByTestId("task-done").first()).toBeVisible()

  const focusedId = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "")
  let sawAdd = false
  let sawDone = false
  for (let i = 0; i < 120 && !sawDone; i++) {
    await page.keyboard.press("Tab")
    const id = await focusedId()
    if (id === "tasks-add") sawAdd = true
    if (id === "task-done") sawDone = true
  }
  expect(sawAdd).toBe(true)
  expect(sawDone).toBe(true)

  await page.keyboard.press("Enter")
  const resolved = page.getByTestId("task-resolved").first()
  await expect(resolved).toContainText("Done.")
  // Put it back, whichever row it was, so nothing outside this file's rows stays changed.
  await resolved.getByTestId("task-undo").click()
  await expect(page.getByTestId("task-resolved")).toHaveCount(0)
})

test("no sideways scroll at 375, 768, 1024 and 1440", async ({ page }) => {
  for (const width of [375, 768, 1024, 1440]) {
    await openTasks(page, width)
    await expect(rowOf(page, T.next)).toBeVisible()
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(scrollWidth, `width ${width}`).toBeLessThanOrEqual(clientWidth)
  }
})

test("review screenshots in light and dark at 375, 768, 1024 and 1440", async ({ page }) => {
  test.setTimeout(120_000)
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    // Registered after beforeEach's "light", so it wins on the next load.
    await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
    for (const width of [375, 768, 1024, 1440]) {
      await openTasks(page, width)
      await expect(rowOf(page, T.next)).toBeVisible()
      await page.waitForLoadState("networkidle")
      await reviewShot(page, `tasks-${scheme}-${width}`, true)
    }
    await openTasks(page, 1440)
    await page.getByTestId("tasks-add").click()
    await expect(dialog(page)).toBeVisible()
    await reviewShot(page, `tasks-add-${scheme}-1440`)
    await page.keyboard.press("Escape")
  }
})

test("Added by me shows only the signed-in user's tasks when the team has two people", async ({ page }) => {
  test.setTimeout(90_000)
  try {
    const created = await admin.auth.admin.createUser({
      email: TEAMMATE_EMAIL,
      password: `Zz16-${Date.now()}-pw`,
      email_confirm: true,
    })
    if (created.error || !created.data.user) throw new Error(created.error?.message ?? "teammate not created")
    const mateId = created.data.user.id
    const member = await admin.from("organization_members").insert({ user_id: mateId, organization_id: orgId, role: "member" })
    if (member.error) throw new Error(`organization_members: ${member.error.message}`)
    await insertFollowUp(donors.team, T.teammate, dayFromToday(1), { createdBy: mateId })
    await insertTodo(T.ownerTodo, dayFromToday(1), { createdBy: ownerId })

    await openTasks(page)
    await expect(page.getByTestId("tasks-filter-everyone")).toBeVisible()
    await expect(rowOf(page, T.teammate)).toBeVisible()
    await expect(rowOf(page, T.ownerTodo)).toBeVisible()

    await page.getByTestId("tasks-filter-mine").click()
    await expect(page.getByTestId("tasks-filter-mine")).toHaveAttribute("aria-pressed", "true")
    await expect(rowOf(page, T.teammate)).toHaveCount(0)
    await expect(rowOf(page, T.ownerTodo)).toBeVisible()

    // Every row still listed was added by the signed-in user.
    const keys = await page.getByTestId("task-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-key") ?? ""))
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      const [kind, id] = key.split(":")
      const table = kind === "todo" ? "org_todos" : "interactions"
      const { data } = await admin.from(table).select("created_by").eq("id", id).single()
      expect((data as { created_by: string | null } | null)?.created_by, key).toBe(ownerId)
    }

    await page.getByTestId("tasks-filter-everyone").click()
    await expect(rowOf(page, T.teammate)).toBeVisible()
  } finally {
    await removeTeammate()
  }
})

test("with the switch off, the v1 screen shows and the v2 one does not", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    await page.goto(TASKS_URL)
    await page.waitForLoadState("networkidle")
    await expect(page.locator("body")).toBeVisible()
    await expect(page.getByTestId("tasks-v2")).toHaveCount(0)
    await expect(page.getByTestId("tasks-add")).toHaveCount(0)
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})
