/**
 * Set (or clear) an organisation's own mail domain for group email, writing
 * the audit log.
 *
 *   npx tsx scripts/set-mailing-domain.ts --org "<name or uuid>" --domain saltoutreach.org --actor you@example.org
 *   npx tsx scripts/set-mailing-domain.ts --org "<name or uuid>" --clear --actor you@example.org
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY
 * from frontend/.env.local. Refuses any host that is not local unless
 * --production is passed. The organisation must already have its sending
 * details (filled in on the Mailings page), and the domain must be listed as
 * verified by the mail service. Once set, a person whose own login address is
 * on that domain sends from their own address.
 */
import { config } from "dotenv"

config({ path: ".env.local" })

import { Resend } from "resend"

import { isDomain } from "../lib/mailings/sender"
import { createAdminClient } from "../lib/supabase/admin"

function fail(message: string): never {
  console.error(`set-mailing-domain: ${message}`)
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
const USAGE =
  'usage: --org <name or uuid> (--domain <domain> | --clear) --actor <user email> [--production]'

/** Every domain the mail service knows, following its pages. */
async function serviceDomains(apiKey: string): Promise<Array<{ name: string; status: string }>> {
  const resend = new Resend(apiKey)
  const all: Array<{ id: string; name: string; status: string }> = []
  let after: string | undefined
  for (let page = 0; page < 50; page++) {
    const { data, error } = await resend.domains.list(after ? { limit: 100, after } : { limit: 100 })
    if (error) fail(`the mail service refused the domain list: ${error.message}`)
    const rows = data?.data ?? []
    all.push(...rows.map((d) => ({ id: d.id, name: d.name, status: d.status })))
    if (!data?.has_more || rows.length === 0) break
    after = rows[rows.length - 1].id
  }
  return all
}

async function main() {
  const orgArg = arg("org")
  const actorEmail = arg("actor")
  const clear = has("clear")
  const domainArg = arg("domain")
  if (!orgArg || !actorEmail || clear === Boolean(domainArg)) fail(USAGE)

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
  const org = orgs[0] as { id: string; name: string }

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

  const { data: settings, error: settingsError } = await admin
    .from("mailing_sender_settings")
    .select("org_id, own_domain")
    .eq("org_id", org.id)
    .maybeSingle()
  if (settingsError) fail(settingsError.message)
  if (!settings) fail(`${org.name} has no sending details yet; fill in the sending details on the Mailings page first`)
  const previous = (settings as { own_domain: string | null }).own_domain

  let domain: string | null = null
  if (!clear) {
    domain = (domainArg ?? "").trim().toLowerCase()
    if (!isDomain(domain)) fail(`"${domainArg}" is not a plain domain name (no scheme, path or port)`)
    const apiKey = process.env.RESEND_API_KEY
    if (!apiKey) fail("RESEND_API_KEY is not set (frontend/.env.local)")
    const known = await serviceDomains(apiKey)
    const match = known.find((d) => d.name.toLowerCase() === domain)
    if (!match || match.status !== "verified") {
      console.error("Domains the mail service knows:")
      if (known.length === 0) console.error("  (none)")
      for (const d of known) console.error(`  ${d.name}  ${d.status}`)
      fail(match ? `${domain} is ${match.status} with the mail service, not verified` : `${domain} is not set up with the mail service`)
    }
  }

  console.log(`Supabase host: ${host}`)
  console.log(`Organisation:  ${org.name} (${org.id})`)
  console.log(`Mail domain:   ${previous ?? "(none)"} -> ${domain ?? "(none)"}`)

  const { error: updateError } = await admin
    .from("mailing_sender_settings")
    .update({
      own_domain: domain,
      own_domain_verified_at: domain ? new Date().toISOString() : null,
      updated_by: actorId,
      updated_at: new Date().toISOString(),
    })
    .eq("org_id", org.id)
  if (updateError) fail(updateError.message)

  const { error: auditError } = await admin.from("audit_logs").insert({
    org_id: org.id,
    user_id: actorId,
    action: domain ? "mailing.domain_set" : "mailing.domain_cleared",
    entity_type: "organization",
    entity_id: org.id,
    summary: domain ? `Group email domain set to ${domain}` : "Group email domain cleared",
    details: { before: previous, after: domain },
  })
  if (auditError) fail(`domain saved, but the audit log was not written: ${auditError.message}`)
  console.log("Done (audit log written).")
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)))
