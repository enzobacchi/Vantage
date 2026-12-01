/**
 * One-off: loads clearly labelled DEMO donors into SALT Outreach's sandbox org
 * in production, so the meter, quick log and giving pacing have something to
 * show. Every demo donor carries the tag "Demo data", an email at
 * @sample.vantage.test (never deliverable) and its gifts have source "sample",
 * so all of it can be found and removed again (see `--remove`).
 *
 *   npx tsx scripts/seed-salt-demo.ts --env /path/to/.env.local            # load
 *   npx tsx scripts/seed-salt-demo.ts --env /path/to/.env.local --remove   # delete demo rows
 *
 * Refuses to run unless the target org is exactly "SALT Outreach" and, when
 * loading, the org has no donors yet. Reads only the Supabase URL and service
 * key from the env file; prints no secrets.
 */
import { createClient } from "@supabase/supabase-js"
import { config } from "dotenv"

import { generateSampleOrg } from "../lib/sample-data/generate"
import { DEFAULT_TOUCHPOINT_KINDS } from "../lib/meter/rules"

const ORG_ID = "8b46adfa-5ed0-4524-bec3-9ae5c855b355"
const ORG_NAME = "SALT Outreach"
const TAG_NAME = "Demo data"

const args = process.argv.slice(2)
const envPath = args[args.indexOf("--env") + 1]
const remove = args.includes("--remove")
if (!envPath || envPath.startsWith("--")) {
  console.error("usage: seed-salt-demo.ts --env <path to .env.local> [--remove]")
  process.exit(1)
}
config({ path: envPath })

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
function fail(message: string): never {
  console.error(`seed-salt-demo: ${message}`)
  process.exit(1)
}
if (!url || !serviceKey) fail("the env file needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY")
if (!url.includes("zjsngscwciwkdmrnvcwp")) fail("this env file does not point at the Vantage production project")

const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

async function insertAll(table: string, rows: object[], chunk = 500) {
  for (let i = 0; i < rows.length; i += chunk) {
    const { error } = await supabase.from(table).insert(rows.slice(i, i + chunk))
    if (error) fail(`${table} rows ${i}-${i + chunk}: ${error.message}`)
  }
  console.log(`  ${table}: ${rows.length}`)
}

async function assertOrg() {
  const { data, error } = await supabase.from("organizations").select("id, name").eq("id", ORG_ID).single()
  if (error || !data) fail(`organization lookup: ${error?.message}`)
  if (data.name !== ORG_NAME) fail(`org ${ORG_ID} is named "${data.name}", expected "${ORG_NAME}"`)
}

async function removeDemo() {
  await assertOrg()
  const { data: tag } = await supabase.from("tags").select("id").eq("organization_id", ORG_ID).eq("name", TAG_NAME).maybeSingle()
  if (!tag) fail("no 'Demo data' tag found, nothing to remove")
  const ids: string[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("donor_tags").select("donor_id").eq("tag_id", tag.id).range(from, from + 999)
    if (error) fail(error.message)
    ids.push(...data.map((r) => r.donor_id))
    if (data.length < 1000) break
  }
  for (let i = 0; i < ids.length; i += 200) {
    const batch = ids.slice(i, i + 200)
    for (const table of ["donor_tags", "interactions", "donations", "opportunities", "meter_asks", "donor_meters"] as const) {
      const { error } = await supabase.from(table).delete().in("donor_id", batch)
      if (error) fail(`${table}: ${error.message}`)
    }
    const { error } = await supabase.from("donors").delete().eq("org_id", ORG_ID).in("id", batch)
    if (error) fail(`donors: ${error.message}`)
  }
  await supabase.from("tags").delete().eq("id", tag.id)
  console.log(`Removed ${ids.length} demo donors and their rows.`)
}

async function load() {
  await assertOrg()
  const { count, error } = await supabase.from("donors").select("id", { count: "exact", head: true }).eq("org_id", ORG_ID)
  if (error) fail(error.message)
  if ((count ?? 0) > 0) fail(`SALT Outreach already has ${count} donors; refusing to add demo data on top`)

  const now = new Date()
  const data = generateSampleOrg({ seed: 2026, today: now, orgId: ORG_ID })
  console.log(`Loading demo data into "${ORG_NAME}"`)

  // Touchpoints get a real kind and points so the meter has something to show.
  const kindFor = { meeting: "meeting", call: "call", email: "email", note: "note", task: "task" } as const
  const points = new Map(DEFAULT_TOUCHPOINT_KINDS.map((k) => [k.key, k.points]))
  const interactions = data.interactions.map((i) => ({
    ...i,
    touchpoint_type: kindFor[i.type],
    points: points.get(kindFor[i.type]) ?? 0,
  }))

  await insertAll("org_donation_options", data.options)
  await insertAll("donors", data.donors)
  await insertAll("donations", data.donations)
  await insertAll("interactions", interactions)
  await insertAll("opportunities", data.opportunities)

  const { data: tag, error: tagError } = await supabase
    .from("tags")
    .insert({ organization_id: ORG_ID, name: TAG_NAME, color: "amber" })
    .select("id")
    .single()
  if (tagError || !tag) fail(`tags: ${tagError?.message}`)
  await insertAll("donor_tags", data.donors.map((d) => ({ donor_id: d.id, tag_id: tag.id })))

  const { error: onboardError } = await supabase
    .from("organizations")
    .update({ onboarding_completed_at: now.toISOString() })
    .eq("id", ORG_ID)
  if (onboardError) fail(`onboarding flag: ${onboardError.message}`)

  const total = data.donations.reduce((sum, g) => sum + g.amount, 0)
  console.log(`Done. Demo lifetime giving: $${total.toLocaleString("en-US")}.`)
}

;(remove ? removeDemo() : load()).catch((e) => fail(e instanceof Error ? e.message : String(e)))
