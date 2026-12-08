import { expect, test, type Locator, type Page, type Route } from "@playwright/test"

import { logTouchpoint } from "@/lib/meter/log-touchpoint"

import { SAMPLE_ORG_NAME } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, setFeature } from "./v2-helpers"

/**
 * Experience v2 Tasks (`/dashboard?view=tasks`) against the LOCAL stack only.
 *
 * Covers: the three groups and their wording, agreement with Home's "Needs you",
 * mark done and Undo (follow-ups and to-dos, the eight-second window and the done
 * list), adding a task with and without a person, the add window's errors, a task
 * a teammate finished first, another organisation's tasks never showing, keyboard
 * use, no sideways scroll at four widths, review screenshots, and the v1 screen
 * with the switch off.
 *
 * Task owners (slice 19): "Who will do it" in the add window, the "For …" / "Added
 * by …" wording, the Mine pill (and that it is remembered), Edit (and that a task
 * changed meanwhile is not overwritten, and that Save with nothing changed sends
 * nothing), Delete with its in-place question and the audit log, a teammate who
 * leaves, and the scoping rules: another organisation's tasks cannot be edited or
 * deleted and a task cannot be given to someone outside the team, by forged
 * server-action arguments and at the database.
 *
 * It runs in the sample organisation named by E2E_ORG_NAME (for this slice
 * "Sample Outreach (Owners)", port 3113; never "Sample Outreach (Local)"), inserts
 * its own people and tasks, all text starting "Zz16 ", logins "zz16-…@example.test"
 * and a second organisation "Zz16 Other Organisation", and removes them again (and
 * at the start, in case an earlier run died). `experience_v2` is switched off at
 * the end, as `global-setup` expects.
 *
 * The signed-in user is the organisation's own owner: `global-setup` signs them in
 * and sets SEED_OWNER_EMAIL to their address. Until a test calls `ensureTeammate()`
 * the owner is the whole team.
 */

const HOME_ORG = SAMPLE_ORG_NAME
const OTHER_ORG = "Zz16 Other Organisation"
const TEAMMATE_EMAIL = "zz16-teammate@example.test"
const TEAMMATE_NAME = "Zz16 Teammate"
/** A second teammate, so the team still has two people after the first one leaves. */
const SECOND_EMAIL = "zz16-second@example.test"
const SECOND_NAME = "Zz16 Second"
/** A member of the other organisation only. */
const OUTSIDER_EMAIL = "zz16-outsider@example.test"
const OUTSIDER_NAME = "Zz16 Outsider"
const LOGINS = [TEAMMATE_EMAIL, SECOND_EMAIL, OUTSIDER_EMAIL]
const TASKS_URL = "/dashboard?view=tasks"
const P = "Zz16"

const NAMES = {
  overdue: `${P} Overdue Donor`,
  today: `${P} Today Donor`,
  next: `${P} Next Donor`,
  search: `${P} Searchable Donor`,
  elsewhere: `${P} Elsewhere Donor`,
  team: `${P} Team Donor`,
  owners: `${P} Owners Donor`,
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
  otherAssigned: `${P} other org assigned follow-up`,
  otherAssignedTodo: `${P} other org assigned todo`,
  teammate: `${P} teammate follow-up`,
  ownerTodo: `${P} owner todo`,
  // Owners
  forMate: `${P} call for the teammate`,
  todoForMate: `${P} todo for the teammate`,
  forMe: `${P} call for me`,
  todoForNoOne: `${P} todo for no one`,
  mateForMe: `${P} teammate added for me`,
  meForMate: `${P} I added for the teammate`,
  edit: `${P} edit me follow-up`,
  edited: `${P} edited follow-up`,
  editTodo: `${P} edit me todo`,
  editedTodo: `${P} edited todo`,
  stale: `${P} stale follow-up`,
  staleByOther: `${P} changed by someone else`,
  staleMine: `${P} my overwrite attempt`,
  staleTodo: `${P} stale todo`,
  staleTodoByOther: `${P} todo changed by someone else`,
  del: `${P} delete me follow-up`,
  delTodo: `${P} delete me todo`,
  scoped: `${P} our scoped follow-up`,
  scopedTodo: `${P} our scoped todo`,
  forged: `${P} forged owner`,
  forgedAddTodo: `${P} forged owner todo`,
  forgedAddFollowUp: `${P} forged owner follow-up`,
  triggerTodo: `${P} trigger refused todo`,
  triggerFollowUp: `${P} trigger refused follow-up`,
  leaver: `${P} leaver follow-up`,
  leaverTodo: `${P} leaver todo`,
} as const

let orgId = ""
let ownerId = ""
/** The owner's name as the team list resolves it (full name, else name, else the start of the email). */
let ownerName = ""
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
  opts: { org?: string; createdBy?: string | null; status?: "pending" | "completed"; assignedTo?: string | null } = {}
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
    assigned_to: opts.assignedTo ?? null,
  })
}

function insertTodo(
  text: string,
  day: string,
  opts: { org?: string; createdBy?: string | null; doneAt?: string | null; assignedTo?: string | null } = {}
) {
  return mustSingleId("org_todos", {
    org_id: opts.org ?? orgId,
    title: text,
    due_on: day,
    created_by: opts.createdBy === undefined ? ownerId : opts.createdBy,
    done_at: opts.doneAt ?? null,
    assigned_to: opts.assignedTo ?? null,
  })
}

/** A follow-up written the way the app writes one (kind and points set), by the signed-in owner. */
async function logFollowUp(donorId: string, text: string, day: string): Promise<string> {
  const result = await logTouchpoint(admin, {
    orgId,
    userId: ownerId,
    donorId,
    type: "task",
    subject: text,
    content: text,
    status: "pending",
    date: noonUtc(day),
  })
  if (!result.ok) throw new Error(`logTouchpoint: ${result.message}`)
  return result.interaction.id
}

type FollowUpRow = {
  subject: string | null
  content: string | null
  date: string | null
  status: string | null
  assigned_to: string | null
  created_by: string | null
  created_at: string
  touchpoint_type: string | null
  points: number | null
  org_id: string
  donor_id: string
}
type TodoRow = {
  title: string
  due_on: string
  done_at: string | null
  assigned_to: string | null
  created_by: string | null
  created_at: string
  org_id: string
}

async function followUpRow(id: string): Promise<FollowUpRow | null> {
  const { data, error } = await admin
    .from("interactions")
    .select("subject, content, date, status, assigned_to, created_by, created_at, touchpoint_type, points, org_id, donor_id")
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(`interactions: ${error.message}`)
  return data as FollowUpRow | null
}

async function todoRow(id: string): Promise<TodoRow | null> {
  const { data, error } = await admin
    .from("org_todos")
    .select("title, due_on, done_at, assigned_to, created_by, created_at, org_id")
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(`org_todos: ${error.message}`)
  return data as TodoRow | null
}

/* ───────── Logins ───────── */

async function findLogin(email: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) throw new Error(error.message)
  return data.users.find((u) => u.email?.toLowerCase() === email)?.id ?? null
}

/** A login with this email and display name, made if it does not exist yet, and a member of `org`. */
async function ensureMember(email: string, name: string, org: string): Promise<string> {
  let userId = await findLogin(email)
  if (!userId) {
    const created = await admin.auth.admin.createUser({
      email,
      password: `Zz16-${crypto.randomUUID()}`,
      email_confirm: true,
      user_metadata: { full_name: name },
    })
    if (created.error || !created.data.user) throw new Error(created.error?.message ?? `${email} not created`)
    userId = created.data.user.id
  }
  const { data: member } = await admin
    .from("organization_members")
    .select("id")
    .eq("organization_id", org)
    .eq("user_id", userId)
    .maybeSingle()
  if (!member) {
    const r = await admin.from("organization_members").insert({ user_id: userId, organization_id: org, role: "member" })
    if (r.error) throw new Error(`organization_members: ${r.error.message}`)
  }
  return userId
}

/** The teammate, on the team. Idempotent: every test that needs a team of two calls it. */
const ensureTeammate = () => ensureMember(TEAMMATE_EMAIL, TEAMMATE_NAME, orgId)

async function removeLogin(email: string) {
  const userId = await findLogin(email)
  if (!userId) return
  await admin.from("organization_members").delete().eq("user_id", userId)
  await admin.from("interactions").update({ created_by: null }).eq("created_by", userId)
  await admin.from("org_todos").update({ created_by: null }).eq("created_by", userId)
  const r = await admin.auth.admin.deleteUser(userId)
  if (r.error) throw new Error(r.error.message)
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

async function removeLogins() {
  for (const email of LOGINS) await removeLogin(email)
}

/** The audit lines this file's deletes wrote (the audit log has no other writer for these). */
async function removeAuditLines() {
  if (!orgId) return
  const r = await admin
    .from("audit_logs")
    .delete()
    .eq("org_id", orgId)
    .eq("action", "task.deleted")
    .ilike("summary", `%${P} %`)
  if (r.error) throw new Error(`audit_logs: ${r.error.message}`)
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

/**
 * The other organisation, its member who is on no other team, and its tasks: a follow-up and a
 * to-do each with and without an owner. Removed by `removeOtherOrgAndOutsider()`.
 */
async function makeOtherOrg() {
  const { data: org, error } = await admin
    .from("organizations")
    .insert({ name: OTHER_ORG, onboarding_completed_at: new Date().toISOString(), fiscal_year_start_month: 1 })
    .select("id")
    .single()
  if (error || !org) throw new Error(`organizations: ${error?.message}`)
  const otherOrgId = (org as { id: string }).id
  const outsiderId = await ensureMember(OUTSIDER_EMAIL, OUTSIDER_NAME, otherOrgId)
  const donor = await insertDonor(`${P} Other Org Donor`, otherOrgId)
  const day = dayFromToday(0)
  return {
    otherOrgId,
    outsiderId,
    followUp: await insertFollowUp(donor, T.otherFollowUp, day, { org: otherOrgId, createdBy: null }),
    todo: await insertTodo(T.otherTodo, day, { org: otherOrgId, createdBy: null }),
    assignedFollowUp: await insertFollowUp(donor, T.otherAssigned, day, {
      org: otherOrgId,
      createdBy: outsiderId,
      assignedTo: outsiderId,
    }),
    assignedTodo: await insertTodo(T.otherAssignedTodo, day, {
      org: otherOrgId,
      createdBy: outsiderId,
      assignedTo: outsiderId,
    }),
  }
}

async function removeOtherOrgAndOutsider() {
  // The outsider's membership goes first: it points at the organisation.
  await removeLogin(OUTSIDER_EMAIL)
  await removeOtherOrg()
}

async function cleanup() {
  await removeLogins()
  await removeOtherOrg()
  await removeAuditLines()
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
  // Resolved the way the team list resolves it (lib/org-member-profiles.ts).
  const meta = owner.user_metadata as Record<string, unknown> | undefined
  const resolved = (meta?.full_name as string | undefined) ?? (meta?.name as string | undefined) ?? owner.email?.split("@")[0] ?? "—"
  ownerName = String(resolved).trim() || "—"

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
const editDialog = (page: Page) => page.getByTestId("edit-task-dialog")
const forMate = `For ${TEAMMATE_NAME}`

/** Picks `label` in a window's "Who will do it" list. */
async function chooseOwner(page: Page, scope: Locator, label: string) {
  await scope.getByLabel("Who will do it").click()
  await page.getByRole("option", { name: label, exact: true }).click()
  await expect(scope.getByLabel("Who will do it")).toHaveText(label)
}

/** Opens a row's More menu and chooses Edit or Delete. */
async function fromMenu(page: Page, text: string, item: "Edit" | "Delete") {
  await rowOf(page, text).getByRole("button", { name: `More for: ${text}` }).click()
  await page.getByRole("menuitem", { name: item }).click()
}

const isAction = (method: string, headers: Record<string, string>) => method === "POST" && Boolean(headers["next-action"])

/** Counts the server-action requests the page sends from now on. */
function countActions(page: Page): { readonly count: number } {
  const counter = { count: 0 }
  page.on("request", (r) => {
    if (isAction(r.method(), r.headers())) counter.count++
  })
  return counter
}

/**
 * Forged arguments: rewrites every server-action request whose body holds one of the `from`
 * values, replacing it with `to`, exactly as a hand-made request would. The body is React's
 * encoded argument list (plain JSON text for these actions), so an id is a plain string in it.
 * `rewritten` counts the requests changed, so a test can prove the forgery reached the server.
 */
async function forgeActions(page: Page, swaps: ReadonlyArray<readonly [string, string]>) {
  const state = { rewritten: 0 }
  const matches = (url: URL) => url.pathname === "/dashboard"
  const handler = async (route: Route) => {
    const request = route.request()
    const body = request.postData()
    if (isAction(request.method(), request.headers()) && body && swaps.some(([from]) => body.includes(from))) {
      let forged = body
      for (const [from, to] of swaps) forged = forged.split(from).join(to)
      state.rewritten++
      await route.continue({ postData: forged })
      return
    }
    await route.continue()
  }
  await page.route(matches, handler)
  return { state, stop: () => page.unroute(matches, handler) }
}

async function openTasks(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(TASKS_URL)
  await expect(screen(page)).toBeVisible()
  // The skeleton shares the screen's test id; the button shows only once the page has loaded.
  // The frame's own server actions run one at a time before the list's, which on a busy dev
  // server has taken over 15 seconds after a reload: wait longer than the default for the load.
  await expect(page.getByTestId("tasks-add")).toBeVisible({ timeout: 45_000 })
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

// Generous budgets: several tests load the page more than once, and a busy dev server is slow.
test.describe.configure({ mode: "serial", timeout: 120_000 })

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
  test.setTimeout(120_000)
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
  // The owner is the whole team: no "Who will do it", and the task is theirs.
  await expect(dialog(page).getByText("Who will do it")).toHaveCount(0)
  await dialog(page).getByTestId("add-task-save").click()

  await expect(page.getByText("Task added")).toBeVisible()
  const added = group(page, "upcoming").getByTestId("task-row").filter({ hasText: T.added })
  await expect(added).toHaveCount(1)
  await expect(added).toContainText("Due tomorrow")
  await expect(added).toContainText(NAMES.search)
  // With one person on the team, rows say nothing about whose they are.
  await expect(added).not.toContainText("For you")
  await expect(added).not.toContainText("Added by")

  const { data, error } = await admin
    .from("interactions")
    .select("type, status, org_id, created_by, touchpoint_type, donor_id, assigned_to")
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
    assigned_to: string | null
  }>
  expect(written).toHaveLength(1)
  expect(written[0].type).toBe("task")
  expect(written[0].status).toBe("pending")
  expect(written[0].donor_id).toBe(donors.search)
  // Set only by logTouchpoint(): the author and the kind.
  expect(written[0].created_by).toBe(ownerId)
  expect(written[0].touchpoint_type).not.toBeNull()
  expect(written[0].assigned_to).toBe(ownerId)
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

  const { data, error } = await admin
    .from("org_todos")
    .select("id, created_by, done_at, assigned_to")
    .eq("org_id", orgId)
    .eq("title", T.addedTodo)
  expect(error).toBeNull()
  const todos = (data ?? []) as Array<{ id: string; created_by: string | null; done_at: string | null; assigned_to: string | null }>
  expect(todos).toHaveLength(1)
  expect(todos[0].created_by).toBe(ownerId)
  expect(todos[0].done_at).toBeNull()
  // A team of one: the task is the owner's.
  expect(todos[0].assigned_to).toBe(ownerId)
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

test("another organisation's tasks never show, open, done or assigned", async ({ page }) => {
  try {
    const other = await makeOtherOrg()
    await insertTodo(T.otherDone, dayFromToday(-1), { org: other.otherOrgId, createdBy: null, doneAt: new Date().toISOString() })
    // The assigned ones really are there, with their owner.
    expect((await followUpRow(other.assignedFollowUp))?.assigned_to).toBe(other.outsiderId)
    expect((await todoRow(other.assignedTodo))?.assigned_to).toBe(other.outsiderId)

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
    await expect(page.getByText(`For ${OUTSIDER_NAME}`)).toHaveCount(0)
  } finally {
    await removeOtherOrgAndOutsider()
  }
})

test("Edit and Delete refuse another organisation's follow-ups and to-dos, even with forged ids", async ({ page }) => {
  test.setTimeout(120_000)
  try {
    const other = await makeOtherOrg()
    const ours = await logFollowUp(donors.owners, T.scoped, dayFromToday(2))
    const oursTodo = await insertTodo(T.scopedTodo, dayFromToday(2))
    const before = {
      followUp: await followUpRow(other.followUp),
      assignedFollowUp: await followUpRow(other.assignedFollowUp),
      todo: await todoRow(other.todo),
      assignedTodo: await todoRow(other.assignedTodo),
    }

    await openTasks(page)
    const refusedToast = page.getByText("That one was already changed.")
    for (const [mine, theirs, text] of [
      [ours, other.assignedFollowUp, T.scoped],
      [oursTodo, other.assignedTodo, T.scopedTodo],
      [ours, other.followUp, T.scoped],
      [oursTodo, other.todo, T.scopedTodo],
    ] as const) {
      // Edit: our own row's window, sent with the other organisation's id.
      await expect(refusedToast).toHaveCount(0, { timeout: 20_000 }) // the last round's toast has gone
      const edit = await forgeActions(page, [[mine, theirs]])
      try {
        await fromMenu(page, text, "Edit")
        await editDialog(page).getByTestId("edit-task-text").fill(`${text} forged`)
        await editDialog(page).getByTestId("edit-task-save").click()
        await expect(refusedToast).toBeVisible()
        expect(edit.state.rewritten).toBeGreaterThan(0)
      } finally {
        await edit.stop()
      }
      await expect(editDialog(page)).toHaveCount(0)
      await expect(rowOf(page, text)).toHaveCount(1) // reloaded, ours unchanged

      // Delete: the same, through the row's question.
      await expect(refusedToast).toHaveCount(0, { timeout: 20_000 })
      const del = await forgeActions(page, [[mine, theirs]])
      try {
        await fromMenu(page, text, "Delete")
        await page.getByTestId("task-delete-yes").click()
        await expect(refusedToast).toBeVisible()
        expect(del.state.rewritten).toBeGreaterThan(0)
      } finally {
        await del.stop()
      }
      await expect(page.getByTestId("task-delete-confirm")).toHaveCount(0)
      await expect(rowOf(page, text)).toHaveCount(1)
    }

    // Nothing in the other organisation changed or went, and ours are still there as they were.
    expect(await followUpRow(other.followUp)).toEqual(before.followUp)
    expect(await followUpRow(other.assignedFollowUp)).toEqual(before.assignedFollowUp)
    expect(await todoRow(other.todo)).toEqual(before.todo)
    expect(await todoRow(other.assignedTodo)).toEqual(before.assignedTodo)
    expect((await followUpRow(ours))?.subject).toBe(T.scoped)
    expect((await todoRow(oursTodo))?.title).toBe(T.scopedTodo)
    const { count } = await admin
      .from("audit_logs")
      .select("id", { count: "exact", head: true })
      .eq("action", "task.deleted")
      .in("entity_id", [other.followUp, other.assignedFollowUp, other.todo, other.assignedTodo])
    expect(count).toBe(0)
  } finally {
    await removeOtherOrgAndOutsider()
  }
})

test("a task cannot be given to someone outside the team: forged owner ids and the database both refuse", async ({ page }) => {
  test.setTimeout(120_000)
  try {
    const mateId = await ensureTeammate()
    const other = await makeOtherOrg()
    const ours = await logFollowUp(donors.owners, T.forged, dayFromToday(3))
    const before = await followUpRow(ours)

    await openTasks(page)
    // Edit: choose the teammate on screen; the request names the other organisation's member.
    const edit = await forgeActions(page, [[mateId, other.outsiderId]])
    try {
      await fromMenu(page, T.forged, "Edit")
      await editDialog(page).getByTestId("edit-task-text").fill(`${T.forged} changed`)
      await chooseOwner(page, editDialog(page), TEAMMATE_NAME)
      await editDialog(page).getByTestId("edit-task-save").click()
      await expect(editDialog(page).getByText("They are no longer on the team.")).toBeVisible()
      expect(edit.state.rewritten).toBeGreaterThan(0)
    } finally {
      await edit.stop()
    }
    await page.keyboard.press("Escape")
    await expect(editDialog(page)).toHaveCount(0)
    // Nothing was written: not the owner, not the new wording.
    expect(await followUpRow(ours)).toEqual(before)

    // Add, a to-do and a follow-up: refused before anything is written.
    for (const about of ["no one", "a person"] as const) {
      const text = about === "no one" ? T.forgedAddTodo : T.forgedAddFollowUp
      const add = await forgeActions(page, [[mateId, other.outsiderId]])
      try {
        await page.getByTestId("tasks-add").click()
        if (about === "no one") {
          await dialog(page).getByTestId("add-task-who-none").click()
        } else {
          await dialog(page).getByTestId("add-task-search").fill(NAMES.search)
          await dialog(page).getByRole("button", { name: new RegExp(NAMES.search) }).click()
        }
        await dialog(page).getByTestId("add-task-text").fill(text)
        await chooseOwner(page, dialog(page), TEAMMATE_NAME)
        await dialog(page).getByTestId("add-task-save").click()
        await expect(dialog(page).getByText("They are no longer on the team.")).toBeVisible()
        expect(add.state.rewritten).toBeGreaterThan(0)
      } finally {
        await add.stop()
      }
      await page.keyboard.press("Escape")
      await expect(dialog(page)).toHaveCount(0)
    }
    const todos = await admin.from("org_todos").select("id").eq("title", T.forgedAddTodo)
    expect(todos.data ?? []).toHaveLength(0)
    const followUps = await admin.from("interactions").select("id").eq("subject", T.forgedAddFollowUp)
    expect(followUps.data ?? []).toHaveLength(0)

    // The database's own check, for any writer that is not the app.
    const ourTodo = await insertTodo(T.scopedTodo, dayFromToday(3))
    const refusals = [
      await admin.from("interactions").update({ assigned_to: other.outsiderId }).eq("id", ours),
      await admin.from("org_todos").update({ assigned_to: other.outsiderId }).eq("id", ourTodo),
      await admin
        .from("org_todos")
        .insert({ org_id: orgId, title: T.triggerTodo, due_on: dayFromToday(3), created_by: ownerId, assigned_to: other.outsiderId }),
      await admin.from("interactions").insert({
        org_id: orgId,
        donor_id: donors.owners,
        type: "task",
        status: "pending",
        subject: T.triggerFollowUp,
        date: noonUtc(dayFromToday(3)),
        created_by: ownerId,
        assigned_to: other.outsiderId,
      }),
    ]
    for (const r of refusals) expect(r.error?.message ?? "").toContain("task_owner_not_member")
    expect(await followUpRow(ours)).toEqual(before)
    expect((await todoRow(ourTodo))?.assigned_to).toBeNull()
    expect((await admin.from("org_todos").select("id").eq("title", T.triggerTodo)).data ?? []).toHaveLength(0)
    expect((await admin.from("interactions").select("id").eq("subject", T.triggerFollowUp)).data ?? []).toHaveLength(0)
    // And a member of our team is accepted by the same check (so the refusals above are about membership).
    const accepted = await admin.from("org_todos").update({ assigned_to: mateId }).eq("id", ourTodo)
    expect(accepted.error).toBeNull()
    await admin.from("org_todos").delete().eq("id", ourTodo)
  } finally {
    await removeOtherOrgAndOutsider()
  }
})

test("with a teammate, the add window asks who will do it, starting on Me; a follow-up for them is theirs", async ({ page }) => {
  const mateId = await ensureTeammate()
  await openTasks(page)
  await page.getByTestId("tasks-add").click()
  const owner = dialog(page).getByLabel("Who will do it")
  await expect(owner).toBeVisible()
  await expect(owner).toHaveText("Me")

  // Me first, then teammates by name, then "No one yet".
  await owner.click()
  const options = await page.getByRole("option").allTextContents()
  expect(options[0]).toBe("Me")
  expect(options.at(-1)).toBe("No one yet")
  expect(options).toContain(TEAMMATE_NAME)
  expect(options).not.toContain(ownerName) // the viewer is listed once, as "Me"
  await page.keyboard.press("Escape")

  await dialog(page).getByTestId("add-task-search").fill(NAMES.search)
  await dialog(page).getByRole("button", { name: new RegExp(NAMES.search) }).click()
  await dialog(page).getByTestId("add-task-text").fill(T.forMate)
  await chooseOwner(page, dialog(page), TEAMMATE_NAME)
  await dialog(page).getByTestId("add-task-save").click()

  await expect(page.getByText("Task added")).toBeVisible()
  const row = rowOf(page, T.forMate)
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(forMate)

  const { data } = await admin
    .from("interactions")
    .select("type, status, created_by, touchpoint_type, points, assigned_to, donor_id")
    .eq("org_id", orgId)
    .eq("subject", T.forMate)
  const written = (data ?? []) as Array<{
    type: string
    status: string
    created_by: string | null
    touchpoint_type: string | null
    points: number | null
    assigned_to: string | null
    donor_id: string
  }>
  expect(written).toHaveLength(1)
  expect(written[0].assigned_to).toBe(mateId)
  expect(written[0].donor_id).toBe(donors.search)
  // Still written by logTouchpoint(): the signed-in owner is the author, with a kind and points.
  expect(written[0].created_by).toBe(ownerId)
  expect(written[0].type).toBe("task")
  expect(written[0].status).toBe("pending")
  expect(written[0].touchpoint_type).not.toBeNull()
  expect(written[0].points).not.toBeNull()
})

test("a to-do for the teammate, a follow-up for me and a to-do for no one say whose they are", async ({ page }) => {
  const mateId = await ensureTeammate()
  await openTasks(page)

  const add = async (text: string, owner: string, person: string | null) => {
    await page.getByTestId("tasks-add").click()
    if (person) {
      await dialog(page).getByTestId("add-task-search").fill(person)
      await dialog(page).getByRole("button", { name: new RegExp(person) }).click()
    } else {
      await dialog(page).getByTestId("add-task-who-none").click()
    }
    await dialog(page).getByTestId("add-task-text").fill(text)
    if (owner !== "Me") await chooseOwner(page, dialog(page), owner)
    await dialog(page).getByTestId("add-task-save").click()
    await expect(dialog(page)).toHaveCount(0)
    await expect(rowOf(page, text)).toHaveCount(1)
  }

  await add(T.todoForMate, TEAMMATE_NAME, null)
  await add(T.forMe, "Me", NAMES.owners)
  await add(T.todoForNoOne, "No one yet", null)

  await expect(rowOf(page, T.todoForMate)).toContainText(forMate)
  await expect(rowOf(page, T.forMe)).toContainText("For you")
  // No owner: who added it, when the name is known.
  await expect(rowOf(page, T.todoForNoOne)).toContainText(`Added by ${ownerName}`)
  await expect(rowOf(page, T.todoForNoOne)).not.toContainText("For ")

  const todo = (await admin.from("org_todos").select("assigned_to, created_by").eq("title", T.todoForMate).single()).data
  expect(todo).toEqual({ assigned_to: mateId, created_by: ownerId })
  const mine = (await admin.from("interactions").select("assigned_to, created_by").eq("subject", T.forMe).single()).data
  expect(mine).toEqual({ assigned_to: ownerId, created_by: ownerId })
  const nobody = (await admin.from("org_todos").select("assigned_to, created_by").eq("title", T.todoForNoOne).single()).data
  expect(nobody).toEqual({ assigned_to: null, created_by: ownerId })
})

test("Mine: tasks assigned to me and my unassigned ones, not mine for the teammate or theirs; remembered", async ({ page }) => {
  test.setTimeout(120_000)
  const mateId = await ensureTeammate()
  await insertFollowUp(donors.team, T.teammate, dayFromToday(1), { createdBy: mateId })
  await insertFollowUp(donors.team, T.mateForMe, dayFromToday(1), { createdBy: mateId, assignedTo: ownerId })
  await insertFollowUp(donors.team, T.meForMate, dayFromToday(1), { createdBy: ownerId, assignedTo: mateId })
  await insertTodo(T.ownerTodo, dayFromToday(1), { createdBy: ownerId })

  await openTasks(page)
  await expect(page.getByTestId("tasks-filter-everyone")).toHaveAttribute("aria-pressed", "true")
  for (const text of [T.teammate, T.mateForMe, T.meForMate, T.ownerTodo]) await expect(rowOf(page, text)).toBeVisible()
  await expect(rowOf(page, T.teammate)).toContainText(`Added by ${TEAMMATE_NAME}`)
  await expect(rowOf(page, T.mateForMe)).toContainText("For you")
  await expect(rowOf(page, T.meForMate)).toContainText(forMate)

  await page.getByTestId("tasks-filter-mine").click()
  const mineOnly = async () => {
    await expect(page.getByTestId("tasks-filter-mine")).toHaveAttribute("aria-pressed", "true")
    await expect(rowOf(page, T.mateForMe)).toBeVisible() // assigned to me, though the teammate added it
    await expect(rowOf(page, T.ownerTodo)).toBeVisible() // mine, with no owner
    await expect(rowOf(page, T.meForMate)).toHaveCount(0) // I added it, but it is the teammate's
    await expect(rowOf(page, T.teammate)).toHaveCount(0) // the teammate's, with no owner
  }
  await mineOnly()

  // Every row still listed is assigned to me, or is mine with no owner.
  const keys = await page.getByTestId("task-row").evaluateAll((els) => els.map((e) => e.getAttribute("data-key") ?? ""))
  expect(keys.length).toBeGreaterThan(0)
  for (const key of keys) {
    const [kind, id] = key.split(":")
    const table = kind === "todo" ? "org_todos" : "interactions"
    const { data } = await admin.from(table).select("created_by, assigned_to").eq("id", id).single()
    const row = data as { created_by: string | null; assigned_to: string | null }
    expect(row.assigned_to === ownerId || (row.assigned_to === null && row.created_by === ownerId), key).toBe(true)
  }

  // The choice is remembered in the browser.
  await openTasks(page)
  await mineOnly()

  await page.getByTestId("tasks-filter-everyone").click()
  await expect(rowOf(page, T.teammate)).toBeVisible()
  await expect(rowOf(page, T.meForMate)).toBeVisible()
})

test("Edit a follow-up: wording, day and owner are saved; nothing else changes; Save unchanged sends nothing", async ({ page }) => {
  const mateId = await ensureTeammate()
  const id = await logFollowUp(donors.owners, T.edit, dayFromToday(2))
  const before = await followUpRow(id)
  const actions = countActions(page)
  await openTasks(page)

  await fromMenu(page, T.edit, "Edit")
  const win = page.getByRole("dialog", { name: "Edit task" })
  await expect(win).toBeVisible()
  await expect(win).toContainText(`About ${NAMES.owners}`)
  await expect(win.getByLabel("What needs doing")).toHaveValue(T.edit)
  await expect(win.getByLabel("Due")).toHaveValue(dayFromToday(2))
  await expect(win.getByLabel("Who will do it")).toHaveText("No one yet")

  const newDay = dayFromToday(4)
  await win.getByLabel("What needs doing").fill(T.edited)
  await win.getByLabel("Due").fill(newDay)
  await chooseOwner(page, win, TEAMMATE_NAME)
  const sentBefore = actions.count
  await win.getByRole("button", { name: "Save" }).click()
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await expect(win).toHaveCount(0)
  expect(actions.count).toBeGreaterThan(sentBefore) // the counter sees a save, so a zero below means something

  const row = rowOf(page, T.edited)
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(forMate)
  const dueWords = new Date(`${newDay}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })
  await expect(row).toContainText(`Due ${dueWords}`)
  await expect(rowOf(page, T.edit)).toHaveCount(0)

  const after = await followUpRow(id)
  expect(after?.subject).toBe(T.edited)
  expect(after?.date?.slice(0, 10)).toBe(newDay)
  expect(after?.assigned_to).toBe(mateId)
  // Only the wording, the day and the owner moved.
  expect(after?.touchpoint_type).toBe(before?.touchpoint_type)
  expect(after?.touchpoint_type).not.toBeNull()
  expect(after?.points).toBe(before?.points)
  expect(after?.created_by).toBe(ownerId)
  expect(after?.created_at).toBe(before?.created_at)
  expect(after?.status).toBe("pending")
  expect(after?.donor_id).toBe(donors.owners)

  // Save with nothing changed just closes, without a request.
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0, { timeout: 20_000 })
  await fromMenu(page, T.edited, "Edit")
  await expect(win).toBeVisible()
  await expect(win.getByLabel("Who will do it")).toHaveText(TEAMMATE_NAME)
  const sent = actions.count
  await win.getByRole("button", { name: "Save" }).click()
  await expect(win).toHaveCount(0)
  await page.waitForTimeout(1000)
  expect(actions.count).toBe(sent)
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0)
  expect(await followUpRow(id)).toEqual(after)
})

test("Edit a to-do: wording, day and owner are saved; who added it and when stay", async ({ page }) => {
  const mateId = await ensureTeammate()
  const id = await insertTodo(T.editTodo, dayFromToday(2), { assignedTo: mateId })
  const before = await todoRow(id)
  await openTasks(page)
  await expect(rowOf(page, T.editTodo)).toContainText(forMate)

  await fromMenu(page, T.editTodo, "Edit")
  const win = page.getByRole("dialog", { name: "Edit task" })
  await expect(win).toContainText("To-do")
  await expect(win.getByLabel("What needs doing")).toHaveValue(T.editTodo)
  await expect(win.getByLabel("Who will do it")).toHaveText(TEAMMATE_NAME)

  const newDay = dayFromToday(5)
  await win.getByLabel("What needs doing").fill(T.editedTodo)
  await win.getByLabel("Due").fill(newDay)
  await chooseOwner(page, win, "Me")
  await win.getByRole("button", { name: "Save" }).click()
  await expect(page.getByText("Saved", { exact: true })).toBeVisible()
  await expect(rowOf(page, T.editedTodo)).toContainText("For you")

  const after = await todoRow(id)
  expect(after).toEqual({ ...before, title: T.editedTodo, due_on: newDay, assigned_to: ownerId })
})

test("an edit to a task changed meanwhile is not saved over it", async ({ page }) => {
  const id = await logFollowUp(donors.owners, T.stale, dayFromToday(2))
  const todoId = await insertTodo(T.staleTodo, dayFromToday(2))
  await openTasks(page)

  for (const [text, change, check] of [
    [
      T.stale,
      () => admin.from("interactions").update({ subject: T.staleByOther }).eq("id", id),
      async () => expect((await followUpRow(id))?.subject).toBe(T.staleByOther),
    ],
    [
      T.staleTodo,
      () => admin.from("org_todos").update({ title: T.staleTodoByOther }).eq("id", todoId),
      async () => expect((await todoRow(todoId))?.title).toBe(T.staleTodoByOther),
    ],
  ] as const) {
    await expect(page.getByText("That one was already changed.")).toHaveCount(0, { timeout: 20_000 })
    await fromMenu(page, text, "Edit")
    const win = page.getByRole("dialog", { name: "Edit task" })
    await expect(win).toBeVisible()
    // Someone else changes it while the window is open.
    expect((await change()).error).toBeNull()
    await win.getByLabel("What needs doing").fill(T.staleMine)
    await win.getByRole("button", { name: "Save" }).click()
    await expect(page.getByText("That one was already changed.")).toBeVisible()
    await expect(win).toHaveCount(0)
    await check()
  }
  // The list reloaded with their wording, and mine is nowhere.
  await expect(rowOf(page, T.staleByOther)).toHaveCount(1)
  await expect(rowOf(page, T.staleTodoByOther)).toHaveCount(1)
  await expect(rowOf(page, T.staleMine)).toHaveCount(0)
})

test("Delete asks in place; Keep and Escape keep it; Delete removes it and writes the audit log", async ({ page }) => {
  const id = await logFollowUp(donors.owners, T.del, dayFromToday(2))
  const todoId = await insertTodo(T.delTodo, dayFromToday(2))
  await openTasks(page)
  const confirm = page.getByTestId("task-delete-confirm")

  await fromMenu(page, T.del, "Delete")
  await expect(confirm).toContainText(T.del)
  await expect(confirm).toContainText("Delete this task? It can't be brought back.")
  await expect(rowOf(page, T.del)).toHaveCount(0) // the question takes the row's place
  await expect(confirm.getByRole("button", { name: "Keep" })).toBeFocused()

  // Keep: the row is back and focus is on its More button.
  await confirm.getByRole("button", { name: "Keep" }).click()
  await expect(confirm).toHaveCount(0)
  await expect(rowOf(page, T.del).getByRole("button", { name: `More for: ${T.del}` })).toBeFocused()

  // Escape keeps it too.
  await fromMenu(page, T.del, "Delete")
  await expect(confirm.getByRole("button", { name: "Keep" })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(confirm).toHaveCount(0)
  await expect(rowOf(page, T.del)).toHaveCount(1)
  expect(await followUpRow(id)).not.toBeNull()

  for (const [text, rowId, kind, read] of [
    [T.del, id, "follow_up", () => followUpRow(id)],
    [T.delTodo, todoId, "todo", () => todoRow(todoId)],
  ] as const) {
    // The toast's exact words (the screen-reader line says "Task deleted. <the task>." as well).
    const toast = page.getByText("Task deleted", { exact: true })
    await expect(toast).toHaveCount(0, { timeout: 20_000 })
    await fromMenu(page, text, "Delete")
    await confirm.getByRole("button", { name: "Delete" }).click()
    await expect(toast).toBeVisible()
    await expect(page.getByRole("status").filter({ hasText: `Task deleted. ${text}.` })).toHaveCount(1)
    await expect(confirm).toHaveCount(0)
    await expect(rowOf(page, text)).toHaveCount(0)
    expect(await read()).toBeNull()

    const { data, error } = await admin
      .from("audit_logs")
      .select("action, entity_type, entity_id, summary, details, user_id")
      .eq("org_id", orgId)
      .eq("entity_id", rowId)
    expect(error).toBeNull()
    const lines = (data ?? []) as Array<{
      action: string
      entity_type: string
      entity_id: string
      summary: string
      details: { text?: string; kind?: string } | null
      user_id: string
    }>
    expect(lines).toHaveLength(1)
    expect(lines[0].action).toBe("task.deleted")
    expect(lines[0].entity_type).toBe(kind)
    expect(lines[0].user_id).toBe(ownerId) // who deleted it
    expect(lines[0].summary).toContain(text)
    expect(lines[0].details?.text).toBe(text)
  }
})

test("a teammate who leaves: their tasks lose their owner and stop saying For them", async ({ page }) => {
  test.setTimeout(120_000)
  const mateId = await ensureTeammate()
  // A second teammate keeps the team at two, so rows still say whose they are afterwards.
  await ensureMember(SECOND_EMAIL, SECOND_NAME, orgId)
  try {
    const followUp = await insertFollowUp(donors.owners, T.leaver, dayFromToday(2), { assignedTo: mateId })
    const todo = await insertTodo(T.leaverTodo, dayFromToday(2), { assignedTo: mateId })
    await openTasks(page)
    await expect(rowOf(page, T.leaver)).toContainText(forMate)
    await expect(rowOf(page, T.leaverTodo)).toContainText(forMate)

    // Removed from the team the way removeOrgMember() removes a member.
    const r = await admin.from("organization_members").delete().eq("organization_id", orgId).eq("user_id", mateId)
    expect(r.error).toBeNull()

    expect((await followUpRow(followUp))?.assigned_to).toBeNull()
    expect((await todoRow(todo))?.assigned_to).toBeNull()
    await openTasks(page)
    for (const text of [T.leaver, T.leaverTodo]) {
      await expect(rowOf(page, text)).not.toContainText(forMate)
      // No owner now, so the row says who added it.
      await expect(rowOf(page, text)).toContainText(`Added by ${ownerName}`)
    }
    // And the leaver is no longer offered as an owner.
    await page.getByTestId("tasks-add").click()
    await dialog(page).getByLabel("Who will do it").click()
    await expect(page.getByRole("option", { name: TEAMMATE_NAME })).toHaveCount(0)
    await expect(page.getByRole("option", { name: SECOND_NAME })).toHaveCount(1)
    await page.keyboard.press("Escape")
  } finally {
    await removeLogin(SECOND_EMAIL)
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

test("keyboard: Tab to a row's More, Enter opens the menu, arrows reach Edit, Escape returns to More", async ({ page }) => {
  await ensureTeammate()
  await openTasks(page)
  await expect(page.getByTestId("task-more").first()).toBeVisible()

  const focusedId = () => page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "")
  let found = false
  for (let i = 0; i < 150 && !found; i++) {
    await page.keyboard.press("Tab")
    found = (await focusedId()) === "task-more"
  }
  expect(found).toBe(true)
  const key = await page.evaluate(() => document.activeElement?.closest("[data-key]")?.getAttribute("data-key") ?? "")
  expect(key).not.toBe("")
  const more = page.locator(`[data-testid="tasks-v2"] [data-key="${key}"] [data-testid="task-more"]`)

  await page.keyboard.press("Enter")
  await expect(page.getByRole("menu")).toBeVisible()
  // The menu moves focus to its first item a frame after it shows: a key pressed before that is lost.
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await expect(page.getByRole("menuitem", { name: "Delete" })).toBeFocused()
  await page.keyboard.press("ArrowUp")
  await expect(page.getByRole("menuitem", { name: "Edit" })).toBeFocused()
  await page.keyboard.press("Enter")

  const win = page.getByRole("dialog", { name: "Edit task" })
  await expect(win).toBeVisible()
  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[data-testid="edit-task-dialog"]'))))
    .toBe(true)
  await page.keyboard.press("Escape")
  await expect(win).toHaveCount(0)
  await expect(more).toBeFocused()
})

test("no sideways scroll at 375, 768, 1024 and 1440", async ({ page }) => {
  // Rows on screen carry an owner: the teammate's, mine, and one with none.
  const mateId = await ensureTeammate()
  await admin.from("interactions").update({ assigned_to: mateId }).eq("id", ids.next)
  await admin.from("interactions").update({ assigned_to: ownerId }).eq("id", ids.today)
  for (const width of [375, 768, 1024, 1440]) {
    await openTasks(page, width)
    await expect(rowOf(page, T.next)).toBeVisible()
    await expect(rowOf(page, T.next)).toContainText(forMate)
    await expect(rowOf(page, T.today)).toContainText("For you")
    await expect(rowOf(page, T.overdue)).toContainText(`Added by ${ownerName}`)
    const { scrollWidth, clientWidth } = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }))
    expect(scrollWidth, `width ${width}`).toBeLessThanOrEqual(clientWidth)
  }
})

test("review screenshots in light and dark at 375, 768, 1024 and 1440", async ({ page }) => {
  test.setTimeout(300_000)
  await ensureTeammate() // the previous test gave the fixture rows owners; a team of two shows them
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    // Registered after beforeEach's "light", so it wins on the next load.
    await page.addInitScript((theme) => window.localStorage.setItem("theme", theme), scheme)
    for (const width of [375, 768, 1024, 1440]) {
      await openTasks(page, width)
      await expect(rowOf(page, T.next)).toContainText(forMate)
      await page.waitForLoadState("networkidle")
      await reviewShot(page, `tasks-${scheme}-${width}`, true)
    }
    await openTasks(page, 1440)
    await page.getByTestId("tasks-add").click()
    await expect(dialog(page)).toBeVisible()
    await reviewShot(page, `tasks-add-${scheme}-1440`)
    await page.keyboard.press("Escape")

    for (const width of [375, 1440]) {
      await openTasks(page, width)
      await fromMenu(page, T.next, "Edit")
      await expect(editDialog(page)).toBeVisible()
      await expect(editDialog(page).getByLabel("Who will do it")).toHaveText(TEAMMATE_NAME)
      await reviewShot(page, `tasks-owners-edit-${scheme}-${width}`)
      await page.keyboard.press("Escape")
      await expect(editDialog(page)).toHaveCount(0)

      await fromMenu(page, T.next, "Delete")
      const confirm = page.getByTestId("task-delete-confirm")
      await expect(confirm).toBeVisible()
      await confirm.scrollIntoViewIfNeeded()
      await reviewShot(page, `tasks-owners-delete-${scheme}-${width}`)
      await confirm.getByRole("button", { name: "Keep" }).click()
      await expect(rowOf(page, T.next)).toHaveCount(1)
    }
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
