/**
 * Switch a per-organisation feature on or off, writing the audit log.
 *
 *   npx tsx scripts/set-org-feature.ts --org "<name or uuid>" --key experience_v2 --on --actor you@example.org
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from
 * frontend/.env.local. Refuses any host that is not local unless --production
 * is passed. The write itself is `setOrgFeature` (lib/org-features), unchanged.
 */
import { config } from "dotenv"

config({ path: ".env.local" })

import { createAdminClient } from "../lib/supabase/admin"
import { isOrgFeatureKey, setOrgFeature } from "../lib/org-features"

function fail(message: string): never {
  console.error(`set-org-feature: ${message}`)
  process.exit(1)
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  const value = i === -1 ? undefined : process.argv[i + 1]
  // A flag where a value belongs ("--actor --production") is a missing value.
  return value?.startsWith("--") ? undefined : value
}
const has = (name: string) => process.argv.includes(`--${name}`)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const USAGE = 'usage: --org <name or uuid> --key <feature key> --on|--off --actor <user email> [--production]'

async function main() {
  const orgArg = arg("org")
  const key = arg("key")
  const actorEmail = arg("actor")
  if (!orgArg || !key || !actorEmail || has("on") === has("off")) fail(USAGE)
  if (!isOrgFeatureKey(key)) fail(`unknown feature key "${key}"`)
  const enabled = has("on")

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!url) fail("NEXT_PUBLIC_SUPABASE_URL is not set (frontend/.env.local)")
  const host = new URL(url).hostname
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host) && !has("production")) {
    fail(`${host} is not a local Supabase stack; pass --production to change it anyway`)
  }

  const admin = createAdminClient()
  const { data: orgs, error: orgError } = await admin
    .from("organizations")
    .select("id, name")
    .eq(UUID.test(orgArg) ? "id" : "name", orgArg)
  if (orgError) fail(orgError.message)
  if (!orgs || orgs.length !== 1) fail(`expected exactly one organisation matching "${orgArg}", found ${orgs?.length ?? 0}`)
  const org = orgs[0]

  // Resolve the actor by email, then require them to be an owner or admin of this org.
  let actorId: string | undefined
  for (let page = 1; !actorId; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) fail(error.message)
    actorId = data.users.find((u) => u.email?.toLowerCase() === actorEmail.toLowerCase())?.id
    if (data.users.length < 1000) break
  }
  if (!actorId) fail(`no user with email ${actorEmail}`)
  const { data: member, error: memberError } = await admin
    .from("organization_members")
    .select("user_id, role")
    .eq("organization_id", org.id)
    .eq("user_id", actorId)
    .maybeSingle()
  if (memberError) fail(memberError.message)
  if (!member) fail(`${actorEmail} is not a member of ${org.name}`)
  if (member.role !== "owner" && member.role !== "admin") fail(`${actorEmail} is not an owner or admin of ${org.name}`)

  console.log(`Supabase host: ${host}`)
  console.log(`Organisation:  ${org.name} (${org.id})`)
  console.log(`Feature:       ${key} -> ${enabled ? "ON" : "OFF"}`)
  const result = await setOrgFeature({ orgId: org.id, key, enabled, actorUserId: actorId }, admin)
  if (!result.ok) fail(result.error)
  console.log("Done (audit log written).")
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)))
