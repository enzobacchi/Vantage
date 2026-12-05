import { mkdirSync } from "node:fs"

import type { Page } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"
import { SAMPLE_ORG_NAME } from "./env"

/** Shared by the Experience v2 browser suites. Local Supabase stack only. */

export const REVIEW_DIR = "e2e/.v2-review" // not .results: Playwright empties that folder on every run

export const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://unset",
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  { auth: { persistSession: false } }
)

/** Refuses to continue unless the database is the local stack. */
export function assertLocalStack() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://unset"
  if (!["127.0.0.1", "localhost"].includes(new URL(url).hostname)) throw new Error("Local Supabase stack only")
}

/** The sample organisation's id (after the localhost guard). */
export async function sampleOrgId(): Promise<string> {
  assertLocalStack()
  const { data: org } = await admin.from("organizations").select("id").eq("name", SAMPLE_ORG_NAME).single()
  if (!org) throw new Error("Sample org not seeded")
  return org.id
}

export async function setFeature(orgId: string, key: string, enabled: boolean) {
  const { error } = await admin
    .from("org_features")
    .upsert({ org_id: orgId, feature_key: key, enabled }, { onConflict: "org_id,feature_key" })
  if (error) throw new Error(error.message)
}

export function ensureReviewDir() {
  mkdirSync(REVIEW_DIR, { recursive: true })
}

export const sidebar = (page: Page) => page.locator('[data-slot="sidebar-container"]')
export const main = (page: Page) => page.getByRole("navigation", { name: "Main" })
export const setup = (page: Page) => page.getByRole("navigation", { name: "Setup" })

/** Opens a page and waits for it to finish loading (see shell-navigation.e2e.ts for why). */
export async function loaded(page: Page, path: string) {
  await page.goto(path)
  await page.waitForLoadState("networkidle")
}

/** Saves a review screenshot (not an assertion) under `e2e/.v2-review/`. */
export async function reviewShot(page: Page, name: string, fullPage = false) {
  if (!fullPage) {
    await page.screenshot({ path: `${REVIEW_DIR}/${name}.png` })
    return
  }
  // The v2 frame is held to the window's height and scrolls its own content area, so a whole-page
  // picture would stop at the window's edge. Let the page grow for the picture, then put it back.
  const lift = await page.addStyleTag({
    content:
      '[data-ui="v2"] [data-slot="sidebar-inset"]{height:auto!important}' +
      '[data-slot="page-scroll"]{overflow:visible!important}',
  })
  try {
    await page.screenshot({ path: `${REVIEW_DIR}/${name}.png`, fullPage: true })
  } finally {
    await lift.evaluate((el) => (el as HTMLElement).remove())
  }
}
