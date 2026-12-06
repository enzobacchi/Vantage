import type { Section } from "@/app/actions/home"
import { loadSenderSettings, MailingsNotSetUp } from "@/lib/mailings/service"
import { mailDomain } from "@/lib/mailings/transport"
import type { createAdminClient } from "@/lib/supabase/admin"

import { KNOWN_SOURCES, type Arrivals, type GroupEmailFacts, type KnownSource, type SourceArrivals } from "./types"

/**
 * Experience v2 Connections: database reads. Every query is filtered by the
 * organisation id the caller took from the session (app/actions/connections.ts).
 * Counts are done in the database; no token column is read anywhere.
 */

type Admin = ReturnType<typeof createAdminClient>

export interface ConnectionsV2Data {
  now: string
  today: string
  timeZone: string
  userEmail: string | null
  arrivals: Section<Arrivals>
  groupEmail: Section<GroupEmailFacts | null>
}

export type ConnectionsV2Result = { ok: true; data: ConnectionsV2Data } | { ok: false; reason: "unauthorized" | "disabled" }

type CountResult = { count: number | null; error: { message: string } | null }

function countOf(result: CountResult): number {
  if (result.error) throw new Error(result.error.message)
  return result.count ?? 0
}

async function loadSourceArrivals(admin: Admin, orgId: string, source: KnownSource, sinceIso: string): Promise<SourceArrivals> {
  const [windowCount, newest] = await Promise.all([
    admin
      .from("donations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .eq("source", source)
      .gte("created_at", sinceIso),
    admin
      .from("donations")
      .select("created_at")
      .eq("org_id", orgId)
      .eq("source", source)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  if (newest.error) throw new Error(newest.error.message)
  return { count: countOf(windowCount), lastAddedAt: newest.data?.created_at ?? null }
}

/** Gifts added to Vantage (by `created_at`) since `since`, in total and per known source, plus the all-time total. */
export async function loadArrivals(admin: Admin, orgId: string, since: Date): Promise<Arrivals> {
  const sinceIso = since.toISOString()
  const [windowTotal, allTimeTotal, perSource] = await Promise.all([
    admin
      .from("donations")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .gte("created_at", sinceIso),
    admin.from("donations").select("id", { count: "exact", head: true }).eq("org_id", orgId),
    Promise.all(KNOWN_SOURCES.map((s) => loadSourceArrivals(admin, orgId, s, sinceIso))),
  ])
  const bySource = Object.fromEntries(KNOWN_SOURCES.map((s, i) => [s, perSource[i]])) as Record<KnownSource, SourceArrivals>
  return { windowTotal: countOf(windowTotal), allTimeTotal: countOf(allTimeTotal), bySource }
}

/**
 * Group email's sending details, through Mailings' own reader. Null when group
 * email is not available at all: the Mailings tables are missing
 * (`MailingsNotSetUp`) or `MAILINGS_FROM_DOMAIN` is unset or not a host name.
 */
export async function loadGroupEmail(admin: Admin, orgId: string): Promise<GroupEmailFacts | null> {
  const domain = mailDomain()
  if (!domain) return null
  let sender
  try {
    sender = await loadSenderSettings(admin, orgId)
  } catch (e) {
    if (e instanceof MailingsNotSetUp) return null
    throw e
  }
  return {
    platformAddress: sender ? `${sender.slug}@${domain}` : null,
    ownDomain: sender?.ownDomain ?? null,
  }
}
