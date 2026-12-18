/**
 * Sandbox proof for "address fixes go to QuickBooks" (slice 1).
 * Design: docs/superpowers/specs/2026-12-18-quickbooks-address-writeback-design.md → Tests.
 *
 * Runs against the LOCAL Supabase stack and a QuickBooks SANDBOX company only, and refuses
 * anything else. Before running:
 *   1. The local stack has the migration 20261224000000_qb_address_writeback applied.
 *   2. A local organisation is connected to a QuickBooks sandbox company (Connections →
 *      Connect QuickBooks, signed in to the Intuit sandbox) and has been synced once, so
 *      some donors carry a qb_customer_id.
 *   3. QB_CLIENT_ID / QB_CLIENT_SECRET are the sandbox app's, QB_ENVIRONMENT=sandbox.
 *
 * Usage (from frontend/, with the local stack's keys exported):
 *   npx tsx scripts/prove-qb-address-writeback.ts --org "<name or id>" [--customer <QuickBooks id>]
 *
 * What it does, printing PASS / FAIL / NOTE for each:
 *   A. Fix a billing zip in Vantage, send it: QuickBooks has it; Line2–Line5 gone (replace, not
 *      merge); a sync afterwards leaves no difference and no extra donor.
 *   B. The same for the mailing address (ShipAddr).
 *   C. A stale SyncToken (5010): the send re-reads and succeeds.
 *   D. QuickBooks unreachable: the fix is marked failed; the sweep then sends it.
 *   E. The customer changes in QuickBooks while a fix waits: the sync keeps the Vantage address.
 *   F. An inactive customer: what QuickBooks answers (recorded, not judged).
 * It turns the organisation's switch on and puts the chosen customer's addresses back at the end.
 */

import { config } from "dotenv"

config({ path: ".env.local", quiet: true })

import { addressesEqual, partOf, qbToVantage, type DonorAddressRow } from "../lib/quickbooks/address-rules"
import {
  ADDRESS_SELECT,
  addressStoreFor,
  customerApiFor,
  loadAddressSettings,
  markForSave,
  selectBeforeSave,
  sendAddressFix,
  sweepAddressFixes,
  type CustomerApi,
  type QbCustomer,
} from "../lib/quickbooks/address-writeback"
import { createQBTokenManager, qbCreate, qbSparseUpdate } from "../lib/quickbooks/request"
import { decryptQbToken } from "../lib/quickbooks/token-crypto"
import { createAdminClient } from "../lib/supabase/admin"
import { runSyncForOrg } from "../lib/sync/run-sync"

const USAGE = 'usage: --org <name or uuid> [--customer <QuickBooks customer id>]'
const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(name)
  return i >= 0 && args[i + 1] && !args[i + 1]!.startsWith("--") ? args[i + 1]! : null
}

const results: { step: string; verdict: "PASS" | "FAIL" | "NOTE"; detail: string }[] = []
const report = (step: string, verdict: "PASS" | "FAIL" | "NOTE", detail = "") => {
  results.push({ step, verdict, detail })
  console.log(`${verdict.padEnd(4)}  ${step}${detail ? ` — ${detail}` : ""}`)
}

function refuseUnlessLocalSandbox() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""
  const host = (() => {
    try {
      return new URL(url).hostname
    } catch {
      return ""
    }
  })()
  if (host !== "127.0.0.1" && host !== "localhost") {
    console.error(`Refusing: NEXT_PUBLIC_SUPABASE_URL is not the local stack (${host || "unset"}).`)
    process.exit(1)
  }
  if (process.env.QB_ENVIRONMENT !== "sandbox") {
    console.error(`Refusing: QB_ENVIRONMENT is "${process.env.QB_ENVIRONMENT ?? ""}", not "sandbox".`)
    process.exit(1)
  }
}

function nextZip(zip: string | null | undefined): string {
  const z = (zip ?? "").trim()
  if (!/^\d{5}/.test(z)) return "58103"
  const last = Number(z[4]) === 9 ? 0 : Number(z[4]) + 1
  return `${z.slice(0, 4)}${last}`
}

async function main() {
  refuseUnlessLocalSandbox()
  const orgArg = flag("--org")
  if (!orgArg) {
    console.error(USAGE)
    process.exit(1)
  }
  const db = createAdminClient()

  const isUuid = /^[0-9a-f-]{36}$/i.test(orgArg)
  const { data: orgs, error: orgError } = await db
    .from("organizations")
    .select("id,name,qb_realm_id,qb_access_token,qb_refresh_token")
    .eq(isUuid ? "id" : "name", orgArg)
  if (orgError || !orgs || orgs.length !== 1) {
    console.error(`Need exactly one organisation for "${orgArg}" (found ${orgs?.length ?? 0}).`)
    process.exit(1)
  }
  const org = orgs[0] as { id: string; name: string; qb_realm_id: string | null; qb_access_token: string | null; qb_refresh_token: string | null }
  if (!org.qb_realm_id || !org.qb_refresh_token) {
    console.error(`"${org.name}" is not connected to QuickBooks.`)
    process.exit(1)
  }
  const orgId = org.id
  const realmId = org.qb_realm_id
  const tokens = createQBTokenManager(db, orgId, {
    accessToken: decryptQbToken(org.qb_access_token) ?? "",
    refreshToken: decryptQbToken(org.qb_refresh_token) ?? "",
  })
  const api = customerApiFor(realmId, tokens)
  const store = addressStoreFor(db)

  await db.from("organizations").update({ qb_address_writeback_enabled: true }).eq("id", orgId)

  // The donor to work on.
  const customerArg = flag("--customer")
  let q = db.from("donors").select(`id,display_name,qb_customer_id,${ADDRESS_SELECT}`).eq("org_id", orgId).not("qb_customer_id", "is", null)
  q = customerArg ? q.eq("qb_customer_id", customerArg) : q.not("billing_address", "is", null)
  const { data: picked } = await q.limit(1)
  const donor = (picked?.[0] ?? null) as (DonorAddressRow & { id: string; display_name: string; qb_customer_id: string }) | null
  if (!donor) {
    console.error("No linked donor with an address found. Sync the sandbox company first.")
    process.exit(1)
  }
  console.log(`Working on ${donor.display_name} (QuickBooks customer ${donor.qb_customer_id}) in "${org.name}".\n`)

  const original = await api.read(donor.qb_customer_id)
  const { data: userRow } = await db.from("organization_members").select("user_id").eq("organization_id", orgId).limit(1).single()
  const userId = (userRow as { user_id: string } | null)?.user_id ?? ""

  /** Save address fields as updateDonor does: read, mark in the same update. Returns whether a mark was written. */
  async function save(updates: Partial<DonorAddressRow>): Promise<boolean> {
    const settings = await loadAddressSettings(db, orgId)
    const { data: existing } = await db.from("donors").select(selectBeforeSave(settings)).eq("id", donor!.id).eq("org_id", orgId).single()
    const row = existing as unknown as Record<string, unknown>
    const before = { ...(row as unknown as DonorAddressRow) }
    const after = { ...before, ...updates }
    const mark = markForSave(settings, row, before, after, userId)
    await db.from("donors").update({ ...updates, ...(mark ?? {}) }).eq("id", donor!.id).eq("org_id", orgId)
    return !!mark
  }
  async function vantageRow(): Promise<DonorAddressRow & { qb_address_status: string | null }> {
    const { data } = await db.from("donors").select(`${ADDRESS_SELECT},qb_address_status`).eq("id", donor!.id).single()
    return data as unknown as DonorAddressRow & { qb_address_status: string | null }
  }
  async function donorCount(): Promise<number> {
    const { count } = await db.from("donors").select("id", { count: "exact", head: true }).eq("org_id", orgId)
    return count ?? 0
  }

  try {
    // A. Billing.
    {
      // Give QuickBooks a second line first, to see whether a sent BillAddr replaces it.
      const withLine2 = await api.read(donor.qb_customer_id)
      await api.update({ Id: withLine2.Id, SyncToken: withLine2.SyncToken, BillAddr: { ...(withLine2.BillAddr ?? {}), Line2: "Zz27 second line" } })
      await runSyncForOrg(orgId)
      const countBefore = await donorCount()
      const row = await vantageRow()
      const zip = nextZip(row.zip)
      const marked = await save({ zip })
      if (!marked) report("A. billing: mark written with the save", "FAIL", "no mark")
      const out = await sendAddressFix(store, orgId, realmId, api, donor.id)
      const after = await api.read(donor.qb_customer_id)
      report("A. billing: sent", out.kind === "sent" ? "PASS" : "FAIL", JSON.stringify(out))
      report("A. billing: QuickBooks has the new zip", after.BillAddr?.PostalCode === zip ? "PASS" : "FAIL", `PostalCode=${after.BillAddr?.PostalCode}`)
      report(
        "A. billing: old Line2 gone (sparse BillAddr replaces)",
        !after.BillAddr?.Line2 ? "PASS" : "FAIL",
        `Line2=${JSON.stringify(after.BillAddr?.Line2 ?? null)}`
      )
      report("A. billing: ShipAddr untouched", JSON.stringify(after.ShipAddr ?? null) === JSON.stringify(withLine2.ShipAddr ?? null) ? "PASS" : "FAIL")
      await runSyncForOrg(orgId)
      const synced = await vantageRow()
      report("A. billing: after a sync, Vantage equals QuickBooks", addressesEqual(partOf(synced, "billing"), qbToVantage(after.BillAddr)) ? "PASS" : "FAIL")
      report("A. billing: no extra donor", (await donorCount()) === countBefore ? "PASS" : "FAIL")
      const { count: audits } = await db
        .from("audit_logs")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId)
        .eq("entity_id", donor.id)
        .eq("action", "donor.address_sent_to_quickbooks")
      report("A. billing: audit entry written", (audits ?? 0) > 0 ? "PASS" : "FAIL")
    }

    // B. Mailing.
    {
      const row = await vantageRow()
      const zip = nextZip(row.mailing_zip)
      await save({ mailing_zip: zip, mailing_address: row.mailing_address ?? "PO Box 27" })
      const out = await sendAddressFix(store, orgId, realmId, api, donor.id)
      const after = await api.read(donor.qb_customer_id)
      report("B. mailing: sent", out.kind === "sent" ? "PASS" : "FAIL", JSON.stringify(out))
      report("B. mailing: QuickBooks ShipAddr has the new zip", after.ShipAddr?.PostalCode === zip ? "PASS" : "FAIL", `PostalCode=${after.ShipAddr?.PostalCode}`)
      await runSyncForOrg(orgId)
      const synced = await vantageRow()
      report("B. mailing: after a sync, Vantage equals QuickBooks", addressesEqual(partOf(synced, "mailing"), qbToVantage(after.ShipAddr)) ? "PASS" : "FAIL")
    }

    // C. Stale SyncToken.
    {
      const stale = await api.read(donor.qb_customer_id)
      // Someone changes the customer in QuickBooks meanwhile (a note), so `stale` is out of date.
      const fresh = await api.read(donor.qb_customer_id)
      await qbSparseUpdate(realmId, tokens.accessToken, "Customer", { Id: fresh.Id, SyncToken: fresh.SyncToken, Notes: `Zz27 ${new Date().toISOString()}` })
      let first = true
      const staleApi: CustomerApi = {
        read: async (id) => {
          if (first) {
            first = false
            return stale
          }
          return api.read(id)
        },
        update: api.update,
      }
      const row = await vantageRow()
      await save({ zip: nextZip(row.zip) })
      const out = await sendAddressFix(store, orgId, realmId, staleApi, donor.id)
      report("C. stale version: re-read and sent", out.kind === "sent" ? "PASS" : "FAIL", JSON.stringify(out))
    }

    // D. Unreachable, then the sweep.
    {
      const down: CustomerApi = {
        read: async () => {
          throw new TypeError("fetch failed")
        },
        update: async () => {
          throw new TypeError("fetch failed")
        },
      }
      const row = await vantageRow()
      await save({ zip: nextZip(row.zip) })
      const out = await sendAddressFix(store, orgId, realmId, down, donor.id)
      const marked = await vantageRow()
      report("D. unreachable: marked failed", out.kind === "failed" && marked.qb_address_status === "failed" ? "PASS" : "FAIL")
      const sweep = await sweepAddressFixes(db, orgId, realmId, tokens)
      report("D. sweep sends it", sweep.sent >= 1 && (await vantageRow()).qb_address_status === null ? "PASS" : "FAIL", JSON.stringify(sweep))
    }

    // E. Changed in QuickBooks while a fix waits.
    {
      const row = await vantageRow()
      const wanted = nextZip(row.zip)
      await save({ zip: wanted })
      // Keep the fix waiting through the sync's push phase.
      await db.from("donors").update({ qb_address_attempts: 5 }).eq("id", donor.id)
      const c = await api.read(donor.qb_customer_id)
      await api.update({ Id: c.Id, SyncToken: c.SyncToken, BillAddr: { ...(c.BillAddr ?? {}), City: "Zz27 Elsewhere" } })
      await runSyncForOrg(orgId)
      const kept = await vantageRow()
      report("E. waiting fix survives a sync of a changed customer", kept.zip === wanted && kept.city !== "Zz27 Elsewhere" ? "PASS" : "FAIL", `zip=${kept.zip} city=${kept.city}`)
      await db.from("donors").update({ qb_address_attempts: 0 }).eq("id", donor.id)
      const out = await sendAddressFix(store, orgId, realmId, api, donor.id)
      report("E. then it is sent", out.kind === "sent" ? "PASS" : "FAIL", JSON.stringify(out))
    }

    // F. Inactive customer (recorded only).
    {
      const created = await tokens.withTokenRefreshRetry(() =>
        qbCreate<QbCustomer>(realmId, tokens.accessToken, "Customer", { DisplayName: `Zz27 Inactive ${Date.now()}` })
      )
      const off = await qbSparseUpdate<QbCustomer>(realmId, tokens.accessToken, "Customer", { Id: created.Id, SyncToken: created.SyncToken, Active: false })
      try {
        await api.update({ Id: off.Id, SyncToken: off.SyncToken, BillAddr: { Line1: "1 Zz27 Rd", City: "Fargo", CountrySubDivisionCode: "ND", PostalCode: "58102" } })
        report("F. inactive customer", "NOTE", "QuickBooks accepted an address update on an inactive customer")
      } catch (e) {
        report("F. inactive customer", "NOTE", `QuickBooks refused: ${e instanceof Error ? e.message : String(e)}`)
      }
    }
  } finally {
    // Put the customer's addresses back as they were, and Vantage with them.
    try {
      const now = await api.read(donor.qb_customer_id)
      await api.update({
        Id: now.Id,
        SyncToken: now.SyncToken,
        BillAddr: original.BillAddr ?? { Line1: "" },
        ShipAddr: original.ShipAddr ?? { Line1: "" },
      })
      await db.from("donors").update({ qb_address_status: null, qb_address_attempts: 0 }).eq("id", donor.id)
      await runSyncForOrg(orgId)
    } catch (e) {
      console.error("Could not put the customer back:", e)
    }
  }

  const failed = results.filter((r) => r.verdict === "FAIL").length
  console.log(`\n${results.length - failed} of ${results.length} checks did not fail; ${failed} failed.`)
  process.exit(failed ? 1 : 0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
