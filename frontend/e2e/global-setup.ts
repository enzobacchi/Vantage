import { mkdirSync, writeFileSync } from "node:fs"

import { chromium, type FullConfig } from "@playwright/test"
import { createServerClient } from "@supabase/ssr"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import { BASE_URL, SAMPLE_ORG_NAME } from "./env"

/**
 * Signs in once as the sample organisation's owner and saves the session for every test.
 * When SEED_OWNER_EMAIL is that organisation's owner and SEED_OWNER_PASSWORD is set it uses the
 * login form; otherwise it signs the owner in with a one-time link (needs NEXT_PUBLIC_SUPABASE_ANON_KEY).
 * The organisation is E2E_ORG_NAME (default "Sample Outreach (Local)").
 */
export default async function globalSetup(config: FullConfig) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const host = supabaseUrl ? new URL(supabaseUrl).hostname : ""
  if (!["127.0.0.1", "localhost"].includes(host)) {
    throw new Error(`Browser tests only run against a local Supabase stack, not "${host || "unset"}"`)
  }

  // Experience v2 is its own look: every suite starts with it off for the sample org.
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!serviceKey) throw new Error("Set SUPABASE_SERVICE_ROLE_KEY (the local stack's) in frontend/.env.local or the shell")
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } })
  const { data: org } = await admin.from("organizations").select("id").eq("name", SAMPLE_ORG_NAME).single()
  if (!org) throw new Error(`Sample org "${SAMPLE_ORG_NAME}" not seeded`)
  const { error } = await admin
    .from("org_features")
    .upsert({ org_id: org.id, feature_key: "experience_v2", enabled: false }, { onConflict: "org_id,feature_key" })
  if (error) throw new Error(`Could not switch experience_v2 off: ${error.message}`)

  // The organisation's own first owner. SEED_OWNER_EMAIL from .env.local belongs to the default
  // organisation, so the password form is used only when it is this organisation's owner.
  const { data: owners, error: ownerError } = await admin
    .from("organization_members")
    .select("user_id, created_at")
    .eq("organization_id", org.id)
    .eq("role", "owner")
    .order("created_at", { ascending: true })
    .limit(1)
  if (ownerError || !owners?.length) throw new Error(`No owner on "${SAMPLE_ORG_NAME}": ${ownerError?.message ?? "none"}`)
  const { data: found, error: userError } = await admin.auth.admin.getUserById(owners[0].user_id as string)
  const ownerEmail = found?.user?.email
  if (userError || !ownerEmail) throw new Error(`Could not read the sample owner: ${userError?.message ?? "no email"}`)

  const password = process.env.SEED_OWNER_PASSWORD
  const passwordFits = process.env.SEED_OWNER_EMAIL?.toLowerCase() === ownerEmail.toLowerCase() && Boolean(password)
  process.env.SEED_OWNER_EMAIL = ownerEmail // read by a few suites; reaches the test workers
  if (passwordFits && password) {
    const { baseURL, channel } = config.projects[0].use
    const browser = await chromium.launch({ channel })
    const page = await browser.newPage({ baseURL })
    await page.goto("/login")
    await page.getByLabel("Email").fill(ownerEmail)
    await page.getByLabel("Password").fill(password)
    await page.getByRole("button", { name: "Sign in", exact: true }).click()
    await page.waitForURL("**/dashboard**", { timeout: 60_000 })
    await page.context().storageState({ path: "e2e/.auth/owner.json" })
    await browser.close()
    return
  }
  await signInWithOneTimeLink(admin, supabaseUrl, ownerEmail)
}

/** No matching password: signs the owner in with a one-time link and writes the cookies as storage state. */
async function signInWithOneTimeLink(admin: SupabaseClient, supabaseUrl: string, ownerEmail: string) {
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!anonKey) {
    throw new Error("Set NEXT_PUBLIC_SUPABASE_ANON_KEY (the local stack's) in frontend/.env.local or the shell, or the owner's SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD")
  }
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email: ownerEmail })
  const tokenHash = link?.properties?.hashed_token
  if (linkError || !tokenHash) throw new Error(`Could not make a one-time link: ${linkError?.message ?? "no token"}`)

  const jar = new Map<string, string>()
  const browserClient = createServerClient(supabaseUrl, anonKey, {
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
  const { error: otpError } = await browserClient.auth.verifyOtp({ type: "email", token_hash: tokenHash })
  if (otpError) throw new Error(`One-time sign-in failed: ${otpError.message}`)
  if (jar.size === 0) throw new Error("One-time sign-in set no cookies")

  const expires = Math.floor(Date.now() / 1000) + 60 * 60 * 24
  mkdirSync("e2e/.auth", { recursive: true })
  writeFileSync(
    "e2e/.auth/owner.json",
    JSON.stringify({
      cookies: [...jar].map(([name, value]) => ({
        name,
        value,
        domain: new URL(BASE_URL).hostname,
        path: "/",
        expires,
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      })),
      origins: [],
    })
  )
}
