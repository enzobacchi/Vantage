import { expect, test, type Page, type Route } from "@playwright/test"

import { SAMPLE_ORG_NAME } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, setFeature } from "./v2-helpers"

/**
 * Scout in the app, Experience v2 (`design-system/vantage/pages/scout.md`), against the LOCAL
 * stack only.
 *
 * Covers: the panel beside the page (it narrows the page from 1280px, lies over it below that,
 * fills a phone; the page stays usable; Escape and focus), what Scout is told about the screen
 * and the donor in view, the thinking dot and an answer, the save step, a quick answer in the
 * capture window and "Keep talking", fresh chats and "Earlier" (kept per person, the newest
 * five, cleared on request), the panel surviving a reload, `/chat` in v2, reduced motion,
 * review screenshots, and v1 unchanged with the switch off.
 *
 * No model is called: every POST to `/api/chat` is answered here with a recorded stream, so the
 * stored conversations these tests read are rows they insert themselves (titles start "Zz22 ").
 * It runs in the sample organisation named by E2E_ORG_NAME (for this slice "Sample Outreach
 * (Scout)", port 3116) and removes what it adds. `experience_v2` is switched off at the end.
 */

const P = "Zz22"
const OTHER_EMAIL = "zz22-other@example.test"

let orgId = ""
let ownerId = ""
let otherUserId = ""
let donor = { id: "", name: "" }

/* ───────── Recorded answers ───────── */

type Chunk = Record<string, unknown>
const sse = (chunks: Chunk[]) => chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n"
const wrap = (inner: Chunk[]) => sse([{ type: "start" }, { type: "start-step" }, ...inner, { type: "finish-step" }, { type: "finish" }])
const words = (text: string): Chunk[] => [
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: text },
  { type: "text-end", id: "t1" },
]
const tool = (name: string, id: string, output: unknown): Chunk[] => [
  { type: "tool-input-available", toolCallId: id, toolName: name, input: {} },
  { type: "tool-output-available", toolCallId: id, output },
]

type Asked = { conversationId?: string; view?: { screen?: string; donorId?: string | null }; messages?: { role: string; parts?: { type: string; text?: string }[] }[] }

/** Answers every question with `body()`, and records what the browser sent. */
async function answerWith(page: Page, body: (asked: Asked) => string, delayMs = 0) {
  const asked: Asked[] = []
  await page.unroute("**/api/chat")
  await page.route("**/api/chat", async (route: Route) => {
    if (route.request().method() !== "POST") return route.continue()
    const sent = route.request().postDataJSON() as Asked
    asked.push(sent)
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs))
    await route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
      body: body(sent),
    })
  })
  return asked
}

const lastQuestion = (asked: Asked) => {
  const users = (asked.messages ?? []).filter((m) => m.role === "user")
  return (users[users.length - 1]?.parts ?? []).map((p) => p.text ?? "").join("")
}

/* ───────── Data ───────── */

async function removeConversations() {
  const ids = [ownerId, otherUserId].filter(Boolean)
  if (ids.length) await admin.from("chat_conversations").delete().in("user_id", ids)
}

async function addConversation(userId: string, title: string, minutesAgo: number, answer = "A stored answer.") {
  const at = new Date(Date.now() - minutesAgo * 60_000).toISOString()
  const { data, error } = await admin
    .from("chat_conversations")
    .insert({ organization_id: orgId, user_id: userId, title, created_at: at, updated_at: at })
    .select("id")
    .single()
  if (error || !data) throw new Error(`conversation: ${error?.message}`)
  const parts = [
    { type: "text", text: answer },
    {
      type: "tool-log_interaction",
      toolCallId: "c1",
      state: "output-available",
      input: {},
      output: { success: true, action: "log_interaction", type: "call", date: "2026-12-01", donor_id: donor.id, content: "Stored call" },
    },
  ]
  const { error: messagesError } = await admin.from("chat_messages").insert([
    { conversation_id: data.id, role: "user", content: title, created_at: at },
    { conversation_id: data.id, role: "assistant", content: answer, tool_calls: parts, created_at: new Date(Date.parse(at) + 1).toISOString() },
  ])
  if (messagesError) throw new Error(`messages: ${messagesError.message}`)
  return data.id as string
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  assertLocalStack()
  const { data: org } = await admin.from("organizations").select("id").eq("name", SAMPLE_ORG_NAME).single()
  if (!org) throw new Error(`No organisation named ${SAMPLE_ORG_NAME}`)
  orgId = org.id
  const { data: owner } = await admin
    .from("organization_members")
    .select("user_id")
    .eq("organization_id", orgId)
    .eq("role", "owner")
    .limit(1)
    .single()
  if (!owner) throw new Error("The sample organisation has no owner")
  ownerId = owner.user_id
  const { data: person } = await admin
    .from("donors")
    .select("id,display_name")
    .eq("org_id", orgId)
    .not("display_name", "is", null)
    .not("display_name", "ilike", "% and %")
    .order("display_name")
    .limit(1)
    .single()
  if (!person?.display_name) throw new Error("The sample organisation has no donors")
  donor = { id: person.id, name: person.display_name }

  // A second login in the same organisation, whose conversations the owner must never see.
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 })
  const existing = list?.users.find((u) => u.email === OTHER_EMAIL)
  if (existing) await admin.auth.admin.deleteUser(existing.id)
  const { data: made, error } = await admin.auth.admin.createUser({ email: OTHER_EMAIL, email_confirm: true })
  if (error || !made.user) throw new Error(`teammate: ${error?.message}`)
  otherUserId = made.user.id
  await admin.from("organization_members").insert({ organization_id: orgId, user_id: otherUserId, role: "member" })

  await removeConversations()
  await setFeature(orgId, "experience_v2", true)
  ensureReviewDir()
})

test.afterAll(async () => {
  try {
    await removeConversations()
    if (otherUserId) {
      await admin.from("organization_members").delete().eq("user_id", otherUserId)
      await admin.auth.admin.deleteUser(otherUserId)
    }
  } finally {
    await setFeature(orgId, "experience_v2", false)
  }
})

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
  await answerWith(page, () => wrap(words("A plain answer.")))
  page.on("pageerror", (error) => console.log(`[page error] ${error.stack}`))
})

/* ───────── Page helpers ───────── */

const panel = (page: Page) => page.getByRole("complementary", { name: "Scout" })
const askScout = (page: Page) => page.getByTestId("header-ask-scout")
const box = (page: Page) => panel(page).getByPlaceholder("Ask Scout anything")
const pageScroll = (page: Page) => page.locator('[data-slot="page-scroll"]')
const captureBar = (page: Page) => page.locator('button[aria-keyshortcuts="Meta+K Control+K"]')
const captureBox = (page: Page) => page.getByPlaceholder("Tell Scout what happened, or ask anything")
const widthOf = async (page: Page) => (await pageScroll(page).boundingBox())?.width ?? 0
const noSidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

async function openHome(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto("/dashboard")
  await expect(page.getByTestId("home-headline")).toBeVisible()
}

async function openPanel(page: Page) {
  await askScout(page).click()
  await expect(panel(page)).toBeVisible()
}

async function ask(page: Page, text: string) {
  await box(page).fill(text)
  await page.keyboard.press("Enter")
}

/* ───────── Tests ───────── */

test("the panel sits beside the page, which stays usable; Escape closes it and gives focus back", async ({ page }) => {
  await openHome(page)
  const before = await widthOf(page)
  await openPanel(page)
  expect(Math.round(before - (await widthOf(page)))).toBe(400)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(askScout(page)).toHaveAttribute("aria-pressed", "true")
  await expect(box(page)).toBeFocused()
  await expect(panel(page).getByTestId("scout-sees")).toHaveText("On Home")
  await expect(panel(page).getByTestId("scout-opening")).toHaveText("What would you like to know?")
  await expect(panel(page).getByTestId("scout-suggestion")).toHaveCount(3)
  expect(await noSidewaysScroll(page)).toBe(true)
  await reviewShot(page, "scout-panel-empty-1440")

  // The page beside it still works, and moving to another screen keeps Scout open.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Giving", exact: true }).click()
  await expect(page.getByTestId("giving-v2")).toBeVisible()
  await expect(panel(page)).toBeVisible()
  await expect(panel(page).getByTestId("scout-sees")).toHaveText("On Giving")

  await box(page).focus()
  await page.keyboard.press("Escape")
  await expect(panel(page)).toHaveCount(0)
  expect(Math.round(await widthOf(page))).toBe(Math.round(before))
  await expect(askScout(page)).toHaveAttribute("aria-pressed", "false")

  // Cmd/Ctrl+J opens and closes it; the header button too.
  await page.keyboard.press("ControlOrMeta+j")
  await expect(panel(page)).toBeVisible()
  await askScout(page).click()
  await expect(panel(page)).toHaveCount(0)
})

test("Scout is told the screen and the donor in view, and nothing else", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/dashboard/donors/${donor.id}`)
  const asked = await answerWith(page, () => wrap(words("Last month.")))
  await openPanel(page)
  await expect(panel(page).getByTestId("scout-sees")).toHaveText(`Looking at ${donor.name}`)
  const first = donor.name.split(/\s+/)[0]
  await expect(panel(page).getByTestId("scout-opening")).toHaveText(`Ask me about ${first}, or anything else.`)
  await panel(page).getByTestId("scout-suggestion").filter({ hasText: "When did we last talk?" }).click()
  await expect(panel(page).getByTestId("scout-answer")).toHaveText("Last month.")

  expect(asked).toHaveLength(1)
  expect(asked[0].view).toEqual({ screen: "donor", donorId: donor.id })
  expect(asked[0].conversationId).toMatch(/^[0-9a-f-]{36}$/)
  expect(Object.keys(asked[0]).sort()).toEqual(["conversationId", "id", "messages", "timeZone", "trigger", "view"].sort())
  await reviewShot(page, "scout-panel-donor-1440")

  // A follow-up stays in the same conversation.
  await ask(page, "And before that?")
  await expect(panel(page).getByTestId("scout-you")).toHaveCount(2)
  expect(asked[1].conversationId).toBe(asked[0].conversationId)
})

test("the dot circles while Scout thinks, then the answer arrives; a name opens the profile beside Scout", async ({ page }) => {
  await openHome(page)
  await answerWith(page, () => wrap(words(`Call [${donor.name}](donor:${donor.id}) this week.`)), 1_500)
  await openPanel(page)
  await ask(page, "Who needs a call?")
  const thinking = panel(page).getByTestId("scout-thinking")
  await expect(thinking).toBeVisible()
  await expect(thinking).toHaveText("Working it out…")
  await expect(thinking.locator('[data-slot="scout-live-dot"]')).toHaveAttribute("data-state", "thinking")
  expect(
    await thinking.locator('[data-slot="scout-live-dot"]').evaluate((el) => getComputedStyle(el).animationName)
  ).toBe("scout-dot-orbit")
  await expect(panel(page).getByTestId("scout-stop")).toBeVisible()
  await reviewShot(page, "scout-panel-thinking-1440")

  await expect(panel(page).getByTestId("scout-answer")).toContainText(`Call ${donor.name} this week.`)
  await expect(thinking).toHaveCount(0)
  await expect(panel(page).getByTestId("scout-send")).toBeVisible()
  expect(await panel(page).getByTestId("scout-answer").locator("p").first().evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/lora/i)

  await panel(page).getByRole("link", { name: donor.name }).click()
  await expect(page).toHaveURL(new RegExp(`/dashboard/donors/${donor.id}`))
  await expect(panel(page)).toBeVisible()
  await expect(panel(page).getByTestId("scout-answer")).toContainText("this week")
  await expect(panel(page).getByTestId("scout-sees")).toHaveText(`Looking at ${donor.name}`)
})

test("with reduced motion the dot fades instead of circling", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openHome(page)
  await answerWith(page, () => wrap(words("Done.")), 1_500)
  await openPanel(page)
  await ask(page, "Anything?")
  const dot = panel(page).getByTestId("scout-thinking").locator('[data-slot="scout-live-dot"]')
  await expect(dot).toBeVisible()
  expect(await dot.evaluate((el) => getComputedStyle(el).animationName)).toBe("none")
  expect(await dot.locator("i").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("scout-dot-fade")
  expect(await dot.locator("i").first().evaluate((el) => getComputedStyle(el).transform)).toBe("none")
})

test("something to save waits for Save; Save and Don't save only send a reply", async ({ page }) => {
  await openHome(page)
  const preview = {
    requires_confirmation: true,
    action: "log_interaction",
    preview: { donor_id: donor.id, type: "call", date: "2026-12-09", content: "Talked about the year-end gift" },
  }
  const saved = { success: true, action: "log_interaction", donor_id: donor.id, type: "call", date: "2026-12-09", content: "Talked about the year-end gift" }
  const asked = await answerWith(page, (sent) =>
    lastQuestion(sent) === "Yes, go ahead."
      ? wrap([...tool("log_interaction", "c2", saved), ...words("Done.")])
      : wrap([...words("Here is what I would save."), ...tool("log_interaction", "c1", preview)])
  )
  await openPanel(page)
  await ask(page, "Log that I called today")
  const card = panel(page).getByRole("region", { name: "Scout would like to save this" })
  await expect(card).toBeVisible()
  await expect(card).toContainText("Log call")
  await expect(card).toContainText(donor.name)
  await expect(card).toContainText("Talked about the year-end gift")
  await expect(panel(page).getByTestId("scout-saved")).toHaveCount(0)
  // One filled button in the panel: Save.
  await expect(card.getByRole("button", { name: "Save", exact: true })).toBeVisible()
  await reviewShot(page, "scout-panel-save-1440")

  await card.getByRole("button", { name: "Save", exact: true }).click()
  await expect(panel(page).getByTestId("scout-saved")).toContainText("Saved.")
  await expect(panel(page).getByTestId("scout-saved")).toContainText("Call logged")
  expect(asked.map(lastQuestion)).toEqual(["Log that I called today", "Yes, go ahead."])
  // The earlier preview can no longer be answered.
  await expect(panel(page).getByRole("region", { name: "Scout would like to save this" })).toHaveCount(0)
  await expect(panel(page).getByRole("region", { name: "Not saved" })).toBeVisible()

  await panel(page).getByTestId("scout-new-chat").click()
  await expect(panel(page).getByTestId("scout-opening")).toBeVisible()
  await ask(page, "Log that I called today")
  await panel(page).getByRole("button", { name: "Don’t save" }).click()
  await expect.poll(() => lastQuestion(asked[asked.length - 1])).toBe("Cancel — don't save that.")
  // "New chat" started another conversation.
  expect(asked[2].conversationId).not.toBe(asked[0].conversationId)
})

test("a question in the capture window is answered there; Keep talking moves it into the panel", async ({ page }) => {
  await openHome(page)
  const asked = await answerWith(page, () => wrap(words("She has given $2,400 this year.")), 800)
  await captureBar(page).click()
  await captureBox(page).fill("How much has she given this year?")
  await expect(page.getByRole("dialog").getByText("No donors found")).toBeVisible()
  await page.keyboard.press("Enter")
  const quick = page.getByTestId("quick-answer")
  await expect(quick.getByTestId("scout-thinking")).toBeVisible()
  await expect(quick.getByTestId("scout-answer")).toHaveText("She has given $2,400 this year.")
  await expect(panel(page)).toHaveCount(0)
  await reviewShot(page, "scout-quick-answer-1440")

  // Asking again in place.
  await captureBox(page).fill("And last year?")
  await page.keyboard.press("Enter")
  await expect.poll(() => asked.length).toBe(2)
  expect(asked[1].conversationId).toBe(asked[0].conversationId)
  await expect(quick.getByTestId("scout-answer")).toHaveText("She has given $2,400 this year.")

  await quick.getByTestId("quick-keep-talking").click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(panel(page)).toBeVisible()
  await expect(panel(page).getByTestId("scout-you")).toHaveText(["How much has she given this year?", "And last year?"])
  await expect(panel(page).getByTestId("scout-answer")).toHaveCount(2)

  // A question asked while Scout is still answering is not lost: it waits in the panel.
  await page.keyboard.press("ControlOrMeta+j")
  await expect(panel(page)).toHaveCount(0)
  await captureBar(page).click()
  await captureBox(page).fill("Who gave first?")
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("quick-answer").getByTestId("scout-thinking")).toBeVisible()
  await captureBox(page).fill("Who gave second?")
  await page.keyboard.press("Enter")
  await expect(panel(page)).toBeVisible()
  await expect(panel(page).getByTestId("scout-you").filter({ hasText: "Who gave second?" })).toBeVisible()
  await expect(panel(page).getByTestId("scout-answer")).toHaveCount(4)

  // Done closes the window and opens nothing.
  await page.keyboard.press("ControlOrMeta+j")
  await expect(panel(page)).toHaveCount(0)
  await captureBar(page).click()
  await captureBox(page).fill("Who gave most?")
  await page.keyboard.press("Enter")
  await expect(page.getByTestId("quick-answer").getByTestId("scout-answer")).toBeVisible()
  await page.getByTestId("quick-done").click()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(panel(page)).toHaveCount(0)
})

test("an answer that needs a card or a save leaves the capture window for the panel", async ({ page }) => {
  await openHome(page)
  await answerWith(page, () =>
    wrap([
      ...words("Here is what I would save."),
      ...tool("create_task", "c1", { requires_confirmation: true, action: "create_task", preview: { title: "Call the board", due_date: "2026-12-12" } }),
    ])
  )
  await captureBar(page).click()
  await captureBox(page).fill("What should I remember to do?")
  await expect(page.getByRole("dialog").getByText("No donors found")).toBeVisible()
  await page.keyboard.press("Enter")
  await expect(panel(page)).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(panel(page).getByRole("region", { name: "Scout would like to save this" })).toContainText("Call the board")
})

test("Earlier lists this person's last five chats, reopens one with its cards, and clears them", async ({ page }) => {
  await removeConversations()
  for (let i = 1; i <= 7; i++) await addConversation(ownerId, `${P} question ${i}`, i * 90)
  await addConversation(otherUserId, `${P} a teammate's question`, 5)

  await openHome(page)
  await openPanel(page)
  await panel(page).getByTestId("scout-earlier").click()
  const items = page.getByTestId("scout-earlier-item")
  await expect(items).toHaveCount(5)
  await expect(items.first()).toContainText(`${P} question 1`)
  await expect(items.first()).toContainText("Today")
  await expect(page.getByRole("menu")).not.toContainText("teammate")
  // Anything past the newest five is removed, and only this person's.
  const { data: kept } = await admin.from("chat_conversations").select("title").eq("user_id", ownerId)
  expect((kept ?? []).map((r) => r.title).sort()).toEqual([1, 2, 3, 4, 5].map((i) => `${P} question ${i}`))
  const { count: teammates } = await admin.from("chat_conversations").select("id", { count: "exact", head: true }).eq("user_id", otherUserId)
  expect(teammates).toBe(1)
  await reviewShot(page, "scout-earlier-1440")

  await items.nth(1).click()
  await expect(panel(page).getByTestId("scout-you")).toHaveText(`${P} question 2`)
  await expect(panel(page).getByTestId("scout-answer")).toContainText("A stored answer.")
  await expect(panel(page).getByTestId("scout-saved")).toContainText("Call logged")

  // Escape in the menu closes the menu, not Scout.
  await panel(page).getByTestId("scout-earlier").click()
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(panel(page)).toBeVisible()

  // A conversation whose answer never arrived is not listed.
  const at = new Date(Date.now() - 60_000).toISOString()
  await admin.from("chat_conversations").insert({ organization_id: orgId, user_id: ownerId, title: `${P} never answered`, created_at: at, updated_at: at })
  await panel(page).getByTestId("scout-new-chat").click()
  await panel(page).getByTestId("scout-earlier").click()
  await expect(page.getByTestId("scout-earlier-item")).toHaveCount(5)
  await expect(page.getByRole("menu")).not.toContainText("never answered")
  await page.keyboard.press("Escape")

  // Clearing asks first, in the menu. (The menu from before has to finish closing first.)
  await expect(page.getByRole("menu")).toHaveCount(0)
  await panel(page).getByTestId("scout-earlier").click()
  await page.getByTestId("scout-earlier-clear").click()
  await expect(page.getByTestId("scout-earlier-item")).toHaveCount(5)
  await page.getByTestId("scout-earlier-clear-confirm").click()
  await expect(panel(page).getByTestId("scout-opening")).toBeVisible()
  await expect.poll(async () => (await admin.from("chat_conversations").select("id").eq("user_id", ownerId)).data?.length).toBe(0)
  const { count: after } = await admin.from("chat_conversations").select("id", { count: "exact", head: true }).eq("user_id", otherUserId)
  expect(after).toBe(1)
  await expect(page.getByRole("menu")).toHaveCount(0)
  await panel(page).getByTestId("scout-earlier").click()
  await expect(page.getByRole("menu")).toContainText("Nothing earlier yet.")
})

test("a reload keeps Scout open with a recent chat; after thirty minutes it starts fresh", async ({ page }) => {
  await removeConversations()
  const recent = await addConversation(ownerId, `${P} a recent question`, 3)
  await openHome(page)
  await page.evaluate(
    ([id, at]) => window.sessionStorage.setItem("vantage.scout", JSON.stringify({ open: true, id, at })),
    [recent, Date.now() - 3 * 60_000] as const
  )
  await page.reload()
  await expect(panel(page)).toBeVisible()
  await expect(panel(page).getByTestId("scout-you")).toHaveText(`${P} a recent question`)

  await page.evaluate(
    ([id, at]) => window.sessionStorage.setItem("vantage.scout", JSON.stringify({ open: true, id, at })),
    [recent, Date.now() - 31 * 60_000] as const
  )
  await page.reload()
  await expect(panel(page)).toBeVisible()
  await expect(panel(page).getByTestId("scout-opening")).toBeVisible()
  await expect(panel(page).getByTestId("scout-you")).toHaveCount(0)

  // Someone else's conversation id in the browser's storage opens nothing.
  const theirs = await addConversation(otherUserId, `${P} not yours`, 1)
  await page.evaluate(
    ([id, at]) => window.sessionStorage.setItem("vantage.scout", JSON.stringify({ open: true, id, at })),
    [theirs, Date.now() - 60_000] as const
  )
  await page.reload()
  await expect(panel(page).getByTestId("scout-opening")).toBeVisible()
  await expect(panel(page)).not.toContainText("not yours")
})

test("the old full-page chat address opens Home with Scout beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/chat")
  await expect(page).toHaveURL(/\/dashboard$/)
  await expect(panel(page)).toBeVisible()
  await expect(page.getByTestId("home-headline")).toBeVisible()
})

test("on a narrower window Scout lies over the page; on a phone it fills the screen", async ({ page }) => {
  await openHome(page, 1024)
  const before = await widthOf(page)
  await openPanel(page)
  expect(Math.round(await widthOf(page))).toBe(Math.round(before))
  expect(Math.round((await panel(page).boundingBox())?.width ?? 0)).toBe(400)
  expect(await noSidewaysScroll(page)).toBe(true)
  await reviewShot(page, "scout-panel-1024")

  // A phone reaches Scout through the capture window; the panel then covers the screen and the bar.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(panel(page)).toBeVisible()
  const size = await panel(page).boundingBox()
  expect(Math.round(size?.width ?? 0)).toBe(390)
  expect(Math.round(size?.height ?? 0)).toBe(844)
  expect(await noSidewaysScroll(page)).toBe(true)
  await ask(page, "Who needs a call?")
  await expect(panel(page).getByTestId("scout-answer")).toHaveText("A plain answer.")
  await reviewShot(page, "scout-panel-390")
  await panel(page).getByTestId("scout-close").click()
  await expect(page.locator('[data-slot="phone-bar"]')).toBeVisible()
})

test("dark: the panel with an answer and a save card", async ({ page }) => {
  await page.addInitScript(() => window.localStorage.setItem("theme", "dark"))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/dashboard/donors/${donor.id}`)
  await answerWith(page, () =>
    wrap([
      ...words(`You spoke with [${donor.name}](donor:${donor.id}) in November. Here is what I would save.`),
      ...tool("log_interaction", "c1", {
        requires_confirmation: true,
        action: "log_interaction",
        preview: { donor_id: donor.id, type: "call", date: "2026-12-09", content: "Checked in" },
      }),
    ])
  )
  await openPanel(page)
  await ask(page, "Log that I called today")
  await expect(panel(page).getByRole("region", { name: "Scout would like to save this" })).toBeVisible()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await reviewShot(page, "scout-panel-save-dark-1440")
})

test("with the switch off, Scout is the centred window as before", async ({ page }) => {
  await setFeature(orgId, "experience_v2", false)
  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/dashboard")
    await expect(page.locator("html")).not.toHaveAttribute("data-ui", "v2")
    await page.keyboard.press("ControlOrMeta+j")
    await expect(page.getByRole("dialog", { name: "Scout, the Vantage Agent" })).toBeVisible()
    await expect(panel(page)).toHaveCount(0)
    await expect(page.locator('[data-slot="page-row"]')).toHaveCount(0)
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }
})
