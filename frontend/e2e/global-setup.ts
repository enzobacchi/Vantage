import { chromium, type FullConfig } from "@playwright/test"
import { createClient } from "@supabase/supabase-js"

/** Signs in once as the seeded sample owner and saves the session for every test. */
export default async function globalSetup(config: FullConfig) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const email = process.env.SEED_OWNER_EMAIL
  const password = process.env.SEED_OWNER_PASSWORD
  const host = supabaseUrl ? new URL(supabaseUrl).hostname : ""
  if (!["127.0.0.1", "localhost"].includes(host)) {
    throw new Error(`Browser tests only run against a local Supabase stack, not "${host || "unset"}"`)
  }
  if (!email || !password) throw new Error("Set SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD in frontend/.env.local")

  // Experience v2 is its own look: every suite starts with it off for the sample org.
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) throw new Error("Set SUPABASE_SERVICE_ROLE_KEY (the local stack's) in frontend/.env.local")
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })
  const { data: org } = await admin.from("organizations").select("id").eq("name", "Sample Outreach (Local)").single()
  if (!org) throw new Error("Sample org not seeded")
  const { error } = await admin
    .from("org_features")
    .upsert({ org_id: org.id, feature_key: "experience_v2", enabled: false }, { onConflict: "org_id,feature_key" })
  if (error) throw new Error(`Could not switch experience_v2 off: ${error.message}`)

  const { baseURL, channel } = config.projects[0].use
  const browser = await chromium.launch({ channel })
  const page = await browser.newPage({ baseURL })
  await page.goto("/login")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password").fill(password)
  await page.getByRole("button", { name: "Sign in", exact: true }).click()
  await page.waitForURL("**/dashboard**", { timeout: 60_000 })
  await page.context().storageState({ path: "e2e/.auth/owner.json" })
  await browser.close()
}
