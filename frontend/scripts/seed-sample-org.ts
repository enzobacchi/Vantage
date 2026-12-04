/**
 * Seeds the LOCAL Supabase stack with a 3,000-donor sample organisation and an
 * owner login, for development, browser tests and speed baselines.
 *
 *   supabase start                      # from the repo root
 *   npx tsx scripts/seed-sample-org.ts  # from frontend/
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SEED_OWNER_EMAIL and
 * SEED_OWNER_PASSWORD from frontend/.env.local or the shell. Refuses to run against
 * anything that is not a local address — it must never touch production.
 *
 * Per worktree: E2E_ORG_NAME seeds a differently named organisation with identical
 * data, fresh row ids and its OWN new owner login, derived from the name (e.g.
 * "Sample Outreach (Giving)" -> owner-giving@sample.local) with a random password that is
 * never printed: the tests sign in by one-time link. SEED_OWNER_* are for the default org only.
 */
import { randomBytes, randomUUID } from "node:crypto"

import { createClient } from "@supabase/supabase-js"
import { config } from "dotenv"

import { generateSampleOrg } from "../lib/sample-data/generate"

config({ path: ".env.local" })

const DEFAULT_ORG_NAME = "Sample Outreach (Local)"
const ORG_NAME = process.env.E2E_ORG_NAME || DEFAULT_ORG_NAME
const isDefaultOrg = ORG_NAME === DEFAULT_ORG_NAME
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

/** "Sample Outreach (Giving)" -> "owner-giving@sample.local" (the bracketed word, else the whole name). */
function derivedOwnerEmail(name: string): string {
  const label = name.match(/\(([^)]+)\)/)?.[1] ?? name
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  return `owner-${slug || "org"}@sample.local`
}
// SEED_OWNER_EMAIL / SEED_OWNER_PASSWORD describe the default organisation's owner, so another
// organisation always gets its own derived login (also when .env.local sets them).
const email = isDefaultOrg ? process.env.SEED_OWNER_EMAIL : derivedOwnerEmail(ORG_NAME)
const password = isDefaultOrg ? process.env.SEED_OWNER_PASSWORD : randomBytes(24).toString("hex")

function fail(message: string): never {
  console.error(`seed-sample-org: ${message}`)
  process.exit(1)
}

if (!url || !serviceKey || !email || !password) {
  fail("set NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD in frontend/.env.local or the shell")
}
const host = new URL(url).hostname
if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) {
  fail(`refusing to seed ${host}: this script only runs against a local Supabase stack`)
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

async function insertAll(table: string, rows: object[], chunk = 500) {
  for (let i = 0; i < rows.length; i += chunk) {
    const { error } = await supabase.from(table).insert(rows.slice(i, i + chunk))
    if (error) fail(`${table} rows ${i}-${i + chunk}: ${error.message}`)
  }
  console.log(`  ${table}: ${rows.length}`)
}

/**
 * The generator's row ids are the same for every run, so a second organisation would collide
 * on the primary keys. Give each row a fresh id and re-point every reference to it; everything
 * else (names, amounts, dates) is untouched.
 */
function freshIds(tables: { id: string }[][]): <T extends object>(rows: T[]) => T[] {
  const fresh = new Map<string, string>()
  for (const rows of tables) for (const row of rows) fresh.set(row.id, randomUUID())
  return (rows) =>
    rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, (typeof value === "string" && fresh.get(value)) || value])) as typeof row)
}

async function main() {
  const { data: existing, error: lookupError } = await supabase.from("organizations").select("id").eq("name", ORG_NAME).limit(1)
  if (lookupError) fail(lookupError.message)
  if (existing.length > 0) {
    fail(
      isDefaultOrg
        ? `"${ORG_NAME}" already exists — run \`supabase db reset --local\` first`
        : `"${ORG_NAME}" already exists — pick another E2E_ORG_NAME, or reuse it as it is`
    )
  }

  // A new login every time: a user in two organisations would make getCurrentUserOrg() ambiguous.
  const { data: created, error: userError } = await supabase.auth.admin.createUser({ email, password, email_confirm: true })
  if (userError || !created.user) {
    const taken = /already|registered|exists/i.test(userError?.message ?? "")
    fail(
      taken
        ? isDefaultOrg
          ? `${email} already belongs to a user: set SEED_OWNER_EMAIL to a new address`
          : `${email} already belongs to a user: was "${ORG_NAME}" seeded before and then removed? Pick another E2E_ORG_NAME`
        : `could not create the owner login: ${userError?.message}`
    )
  }
  const userId = created.user.id

  const now = new Date()
  const { data: org, error: orgError } = await supabase
    .from("organizations")
    .insert({ name: ORG_NAME, onboarding_completed_at: now.toISOString(), fiscal_year_start_month: 1 })
    .select("id")
    .single()
  if (orgError || !org) fail(`organizations: ${orgError?.message}`)

  console.log(`Seeding "${ORG_NAME}" (${org.id})`)
  await insertAll("organization_members", [{ user_id: userId, organization_id: org.id, role: "owner", tos_accepted_at: now.toISOString() }])
  await insertAll("subscriptions", [
    { org_id: org.id, plan_id: "pro", status: "active", current_period_start: now.toISOString(), current_period_end: new Date(now.getTime() + 365 * 86_400_000).toISOString() },
  ])

  const generated = generateSampleOrg({ seed: 2026, today: now, orgId: org.id })
  const remap = isDefaultOrg
    ? <T extends object>(rows: T[]) => rows
    : freshIds([generated.options, generated.donors, generated.donations, generated.interactions, generated.opportunities])
  const data = {
    options: remap(generated.options),
    donors: remap(generated.donors),
    donations: remap(generated.donations),
    interactions: remap(generated.interactions),
    opportunities: remap(generated.opportunities),
  }
  await insertAll("org_donation_options", data.options)
  await insertAll("donors", data.donors)
  await insertAll("donations", data.donations)
  await insertAll("interactions", data.interactions)
  await insertAll("opportunities", data.opportunities)

  const total = data.donations.reduce((sum, g) => sum + g.amount, 0)
  console.log(`Done. Lifetime giving in the sample: $${total.toLocaleString("en-US")}. Sign in as ${email}.`)
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)))
