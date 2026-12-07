import { expect, test, type Page, type Request } from "@playwright/test"

import { BASE_URL } from "./env"
import { admin, assertLocalStack, ensureReviewDir, reviewShot, sampleOrgId, setFeature } from "./v2-helpers"

/**
 * Experience v2 Capture, voice (stage 2b), against the local stack.
 *
 * Chrome runs with its fake microphone (a steady tone) and the permission granted. Every request
 * carries `x-vantage-capture-test: fixed-reader`, so the route uses the test stand-in in
 * `lib/capture/transcriber.ts` (never OpenAI) and the note is read by the fixed reader. The words
 * the stand-in hands back come from `x-vantage-capture-test-words`; "[fail]" makes it fail.
 *
 * People: "Zz14v ..." in the sample organisation, removed afterwards. `experience_v2`,
 * `capture_voice` and `touchpoint_meter` go back to what they were.
 */

const PREFIX = "Zz14v"
const VERA = `${PREFIX} Vera Voice`
const FEATURE_KEYS = ["experience_v2", "capture_voice", "touchpoint_meter"] as const
const FIXED = { "x-vantage-capture-test": "fixed-reader" }
const WORDS_HEADER = "x-vantage-capture-test-words"
const SPOKEN = `Coffee with ${VERA}.`
const ENDPOINT = "/api/capture/transcribe"

let orgId = ""
let veraId = ""
const priorFeatures = new Map<string, boolean | null>()

test.use({
  launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
  permissions: ["microphone"],
})
test.describe.configure({ mode: "serial" })

/* ───────── Fixtures ───────── */

async function cleanup() {
  const { data, error } = await admin.from("donors").select("id").eq("org_id", orgId).ilike("display_name", `${PREFIX} %`)
  if (error) throw new Error(error.message)
  const ids = ((data ?? []) as Array<{ id: string }>).map((d) => d.id)
  if (ids.length === 0) return
  for (const table of ["interactions", "donor_notes", "donor_meters"] as const) {
    const { error: e } = await admin.from(table).delete().in("donor_id", ids)
    if (e) throw new Error(`${table}: ${e.message}`)
  }
  const { error: e } = await admin.from("donors").delete().in("id", ids)
  if (e) throw new Error(`donors: ${e.message}`)
}

async function voiceUses(): Promise<number> {
  const { data, error } = await admin
    .from("subscription_usage")
    .select("count")
    .eq("org_id", orgId)
    .eq("metric", "capture_voice")
  if (error) throw new Error(error.message)
  return ((data ?? []) as Array<{ count: number }>).reduce((n, r) => n + r.count, 0)
}

test.beforeAll(async () => {
  test.setTimeout(120_000)
  assertLocalStack()
  orgId = await sampleOrgId()
  ensureReviewDir()
  const { data: rows, error } = await admin
    .from("org_features")
    .select("feature_key, enabled")
    .eq("org_id", orgId)
    .in("feature_key", [...FEATURE_KEYS])
  if (error) throw new Error(error.message)
  for (const key of FEATURE_KEYS) {
    const row = ((rows ?? []) as Array<{ feature_key: string; enabled: boolean }>).find((r) => r.feature_key === key)
    priorFeatures.set(key, row ? Boolean(row.enabled) : null)
  }
  await cleanup()
  for (const key of FEATURE_KEYS) await setFeature(orgId, key, true)
  const { data: donor, error: donorError } = await admin
    .from("donors")
    .insert({ org_id: orgId, display_name: VERA, city: "Franklin", state: "TN" })
    .select("id")
    .single()
  if (donorError || !donor) throw new Error(`donors: ${donorError?.message}`)
  veraId = (donor as { id: string }).id
})

test.afterAll(async () => {
  try {
    await cleanup()
  } finally {
    for (const key of FEATURE_KEYS) {
      const before = priorFeatures.get(key)
      if (before === undefined) continue
      if (before === null) await admin.from("org_features").delete().eq("org_id", orgId).eq("feature_key", key)
      else await setFeature(orgId, key, before)
    }
    await setFeature(orgId, "experience_v2", false)
  }
})

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ ...FIXED, [WORDS_HEADER]: SPOKEN })
  await page.addInitScript(() => window.localStorage.setItem("theme", "light"))
})

/* ───────── Helpers ───────── */

const win = (page: Page) => page.getByTestId("capture-window")
const status = (page: Page) => win(page).getByTestId("capture-voice-status")
const note = (page: Page) => win(page).getByTestId("capture-note")
const micInWindow = (page: Page) => win(page).getByTestId("capture-mic")
const barMic = (page: Page) => page.getByRole("button", { name: "Speak instead" })

async function home(page: Page, width = 1280) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto("/dashboard")
  await page.waitForLoadState("networkidle")
}

/** The capture bar's microphone: the window opens already listening. */
async function speakFromBar(page: Page, width = 1280) {
  await home(page, width)
  await barMic(page).click()
  await expect(win(page)).toBeVisible()
  await expect(status(page)).toHaveText("Listening… tap to stop")
}

/** Records for a little over a second (the shortest that is sent), then stops and waits for the words. */
async function stopAndWait(page: Page) {
  await page.waitForTimeout(1_300)
  const response = page.waitForResponse((r) => r.url().endsWith(ENDPOINT))
  await micInWindow(page).click()
  return response
}

function postAudio(
  page: Page,
  body: { bytes: Buffer; type: string; duration?: string | null } | null,
  headers: Record<string, string> = {}
) {
  const duration = body?.duration === undefined ? "3" : body.duration
  return page.request.post(ENDPOINT, {
    headers: { Origin: new URL(BASE_URL).origin, ...FIXED, [WORDS_HEADER]: SPOKEN, ...headers },
    multipart: body
      ? {
          audio: { name: "voice-note.webm", mimeType: body.type, buffer: body.bytes },
          ...(duration === null ? {} : { duration }),
        }
      : { nothing: "here" },
  })
}

const WEBM_BYTES = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2_000, 1)])

/* ───────── 1. The route ───────── */

test("the route gives the words back, counts one use, and refuses what it should", async ({ page, playwright }) => {
  await home(page)
  const before = await voiceUses()

  const ok = await postAudio(page, { bytes: WEBM_BYTES, type: "audio/webm" })
  expect(ok.status()).toBe(200)
  expect(await ok.json()).toEqual({ text: SPOKEN })
  await expect.poll(voiceUses).toBe(before + 1)

  expect((await postAudio(page, null)).status()).toBe(400)
  expect((await postAudio(page, { bytes: Buffer.from("not audio at all, just words"), type: "audio/webm" })).status()).toBe(400)
  expect((await postAudio(page, { bytes: WEBM_BYTES, type: "text/plain" })).status()).toBe(400)
  expect((await postAudio(page, { bytes: WEBM_BYTES, type: "audio/webm", duration: null })).status()).toBe(400)
  expect((await postAudio(page, { bytes: WEBM_BYTES, type: "audio/webm", duration: "131" })).status()).toBe(413)
  const big = Buffer.concat([WEBM_BYTES, Buffer.alloc(4 * 1024 * 1024, 1)])
  expect((await postAudio(page, { bytes: big, type: "audio/webm" })).status()).toBe(413)
  expect((await postAudio(page, { bytes: WEBM_BYTES, type: "audio/webm" }, { [WORDS_HEADER]: "[fail]" })).status()).toBe(502)

  await setFeature(orgId, "capture_voice", false)
  try {
    expect((await postAudio(page, { bytes: WEBM_BYTES, type: "audio/webm" })).status()).toBe(403)
  } finally {
    await setFeature(orgId, "capture_voice", true)
  }
  await setFeature(orgId, "experience_v2", false)
  try {
    expect((await postAudio(page, { bytes: WEBM_BYTES, type: "audio/webm" })).status()).toBe(403)
  } finally {
    await setFeature(orgId, "experience_v2", true)
  }

  const signedOut = await playwright.request.newContext({ baseURL: BASE_URL, storageState: { cookies: [], origins: [] } })
  try {
    const res = await signedOut.post(ENDPOINT, {
      headers: { Origin: new URL(BASE_URL).origin, ...FIXED },
      multipart: { audio: { name: "voice-note.webm", mimeType: "audio/webm", buffer: WEBM_BYTES }, duration: "3" },
    })
    expect([401, 307]).toContain(res.status())
  } finally {
    await signedOut.dispose()
  }
  // Nothing refused was counted.
  expect(await voiceUses()).toBe(before + 1)
})

/* ───────── 2. Speaking ───────── */

test("the capture bar's microphone opens the window listening; stop writes the words into the note; Read it makes the card", async ({ page }) => {
  await speakFromBar(page)
  await expect(win(page).getByTestId("capture-voice-timer")).toContainText("stops at 2:00")
  await expect(win(page).getByTestId("capture-read")).toBeDisabled()
  await reviewShot(page, "capture-voice-listening-1280")

  const response = await stopAndWait(page)
  expect((await response).status()).toBe(200)
  await expect(note(page)).toHaveValue(SPOKEN)
  await expect(status(page)).toHaveText("Check the words, then Read it.")
  await expect(note(page)).toBeFocused()

  await win(page).getByTestId("capture-read").click()
  await expect(win(page).getByTestId("capture-line")).toBeVisible()
  await expect(win(page).getByTestId("capture-card")).toHaveCount(1)
  await expect(win(page).getByTestId("capture-card").first()).toContainText(VERA)
  // Reading a note that was spoken changes nothing: no touchpoint is written until Save.
  const { count } = await admin.from("interactions").select("id", { count: "exact", head: true }).eq("donor_id", veraId)
  expect(count).toBe(0)
})

test("spoken words are added after what is already typed, on a new line", async ({ page }) => {
  await home(page)
  await page.keyboard.press("ControlOrMeta+k")
  await page.getByRole("option", { name: "Tell Scout what happened" }).click()
  await expect(win(page)).toBeVisible()
  await note(page).fill("Called the office.")
  await micInWindow(page).click()
  await expect(status(page)).toHaveText("Listening… tap to stop")
  await stopAndWait(page)
  await expect(note(page)).toHaveValue(`Called the office.\n${SPOKEN}`)
})

test("Cancel keeps nothing and sends nothing", async ({ page }) => {
  const sent: Request[] = []
  page.on("request", (r) => {
    if (r.url().endsWith(ENDPOINT)) sent.push(r)
  })
  await speakFromBar(page)
  await win(page).getByTestId("capture-voice-cancel").click()
  await expect(status(page)).toHaveText("Speak, then tap to stop")
  await expect(note(page)).toHaveValue("")
  await page.waitForTimeout(500)
  expect(sent).toHaveLength(0)
})

test("closing the window while listening stops the microphone and the words wait in the note", async ({ page }) => {
  await speakFromBar(page)
  await page.waitForTimeout(1_300)
  const response = page.waitForResponse((r) => r.url().endsWith(ENDPOINT))
  await win(page).getByRole("button", { name: "Close" }).click()
  await expect(win(page)).toBeHidden()
  expect((await response).status()).toBe(200)
  await page.keyboard.press("ControlOrMeta+k")
  await page.getByRole("option", { name: "Tell Scout what happened" }).click()
  await expect(note(page)).toHaveValue(SPOKEN)
})

test("Escape while listening stops and writes down; a second Escape closes", async ({ page }) => {
  await speakFromBar(page)
  await page.waitForTimeout(1_300)
  const response = page.waitForResponse((r) => r.url().endsWith(ENDPOINT))
  await page.keyboard.press("Escape")
  await expect(win(page)).toBeVisible()
  await response
  await expect(note(page)).toHaveValue(SPOKEN)
  await page.keyboard.press("Escape")
  await expect(win(page)).toBeHidden()
})

test("a failed transcription offers Try again, which sends the same recording without speaking again", async ({ page }) => {
  await page.setExtraHTTPHeaders({ ...FIXED, [WORDS_HEADER]: "[fail]" })
  await speakFromBar(page)
  await stopAndWait(page)
  await expect(status(page)).toHaveText("Couldn't turn that into words.")
  await reviewShot(page, "capture-voice-failed-1280")

  await page.setExtraHTTPHeaders({ ...FIXED, [WORDS_HEADER]: SPOKEN })
  const response = page.waitForResponse((r) => r.url().endsWith(ENDPOINT))
  await win(page).getByTestId("capture-voice-retry").click()
  expect((await response).status()).toBe(200)
  await expect(note(page)).toHaveValue(SPOKEN)
})

test("too short is not sent; nothing heard says so", async ({ page }) => {
  const sent: Request[] = []
  page.on("request", (r) => {
    if (r.url().endsWith(ENDPOINT)) sent.push(r)
  })
  await speakFromBar(page)
  await micInWindow(page).click()
  await expect(status(page)).toHaveText("That was too short to hear.")
  expect(sent).toHaveLength(0)

  await page.setExtraHTTPHeaders({ ...FIXED, [WORDS_HEADER]: "   " })
  await micInWindow(page).click()
  await expect(status(page)).toHaveText("Listening… tap to stop")
  await stopAndWait(page)
  await expect(status(page)).toHaveText("I didn't catch anything.")
  await expect(note(page)).toHaveValue("")
})

test("microphone refused: the sentence says how to allow it", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"))
  })
  await speakFromBar(page).catch(() => {})
  await expect(status(page)).toHaveText(
    "Vantage can't use your microphone. Allow it in your browser's site settings, then press the microphone again."
  )
})

test("with capture_voice off there is no microphone on the bar or in the window", async ({ page }) => {
  await setFeature(orgId, "capture_voice", false)
  try {
    await home(page)
    await expect(page.getByRole("button", { name: /Tell Scout what happened, or ask anything/ })).toBeVisible()
    await expect(barMic(page)).toHaveCount(0)
    await page.keyboard.press("ControlOrMeta+k")
    await page.getByRole("option", { name: "Tell Scout what happened" }).click()
    await expect(win(page)).toBeVisible()
    await expect(win(page).getByTestId("capture-voice")).toHaveCount(0)
  } finally {
    await setFeature(orgId, "capture_voice", true)
  }
})

test("keyboard only: the bar's microphone, Space to stop, the words land", async ({ page }) => {
  await home(page)
  await barMic(page).focus()
  await page.keyboard.press("Enter")
  await expect(status(page)).toHaveText("Listening… tap to stop")
  await page.waitForTimeout(1_300)
  await micInWindow(page).focus()
  await expect(micInWindow(page)).toHaveAttribute("aria-pressed", "true")
  const response = page.waitForResponse((r) => r.url().endsWith(ENDPOINT))
  await page.keyboard.press("Space")
  await response
  await expect(note(page)).toHaveValue(SPOKEN)
})

/* ───────── 3. Widths and themes ───────── */

for (const scheme of ["light", "dark"] as const) {
  test.describe(`listening, ${scheme}`, () => {
    test.use({ colorScheme: scheme })
    test(`no sideways scroll at 375, 768, 1024 and 1440 while listening (${scheme}); screenshots saved`, async ({ page }) => {
      if (scheme === "dark") await page.addInitScript(() => window.localStorage.setItem("theme", "dark"))
      for (const width of [375, 768, 1024, 1440]) {
        await speakFromBar(page, width)
        const sideways = await page.evaluate(() => {
          const dialog = document.querySelector('[data-testid="capture-window"]')
          return {
            page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            dialog: dialog ? dialog.scrollWidth - dialog.clientWidth : 0,
          }
        })
        expect(sideways).toEqual({ page: 0, dialog: 0 })
        // The window fades in; photograph it once it has finished.
        await page.waitForFunction(() => {
          const dialog = document.querySelector('[data-testid="capture-window"]')
          return dialog !== null && dialog.getAnimations().every((a) => a.playState === "finished")
        })
        await reviewShot(page, `capture-voice-listening-${width}-${scheme}`)
        await win(page).getByTestId("capture-voice-cancel").click()
      }
    })
  })
}
