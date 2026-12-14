import { qbNameAfterRename, type ManagedKind, type ManagedOption } from "@/lib/giving/options"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

/**
 * Database access for "Funds and categories". Every statement is filtered by
 * the organisation passed in (always the session's) and pinned to the two
 * kinds managed here, so a campaign is never read or changed through it.
 */

type Admin = ReturnType<typeof createAdminClient>

const KINDS: ManagedKind[] = ["fund", "category"]

/** PostgREST / Postgres answers for "that function or column is not there" (the migration has not been applied). */
function isMissingSetup(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return (
    error.code === "PGRST202" ||
    error.code === "PGRST204" ||
    error.code === "42883" ||
    error.code === "42703" ||
    /qb_name|could not find the function/i.test(error.message ?? "")
  )
}

export class OptionSetupMissing extends Error {
  constructor() {
    super("option_setup_missing")
  }
}

type OptionRow = { id: string; type: ManagedKind; name: string }

/** Both lists in picker order, each label with its gift count (null when the counts could not be read). */
export async function loadManagedOptions(
  admin: Admin,
  orgId: string
): Promise<{ funds: ManagedOption[]; categories: ManagedOption[] }> {
  const [rows, counts] = await Promise.all([
    fetchAllRows<OptionRow>((from, to) =>
      admin
        .from("org_donation_options")
        .select("id, type, name")
        .eq("org_id", orgId)
        .in("type", KINDS)
        .order("sort_order", { ascending: true })
        .order("name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    loadGiftCounts(admin, orgId),
  ])
  const of = (kind: ManagedKind): ManagedOption[] =>
    rows
      .filter((r) => r.type === kind)
      .map((r) => ({ id: r.id, name: r.name, gifts: counts ? (counts.get(r.id) ?? 0) : null }))
  return { funds: of("fund"), categories: of("category") }
}

async function loadGiftCounts(admin: Admin, orgId: string): Promise<Map<string, number> | null> {
  const { data, error } = await admin.rpc("donation_option_gift_counts", { p_org_id: orgId })
  if (error) {
    if (!isMissingSetup(error)) console.error("[giving-options] gift counts failed", error.message)
    return null
  }
  const counts = new Map<string, number>()
  for (const row of (data ?? []) as { option_id: string; gifts: number }[]) {
    counts.set(row.option_id, Number(row.gifts) || 0)
  }
  return counts
}

export interface StoredOption {
  id: string
  kind: ManagedKind
  name: string
  qbName: string | null
}

/** One fund or category of this organisation, or null. */
export async function findManagedOption(admin: Admin, orgId: string, id: string): Promise<StoredOption | null> {
  const full = await admin
    .from("org_donation_options")
    .select("id, type, name, qb_name")
    .eq("org_id", orgId)
    .eq("id", id)
    .in("type", KINDS)
    .maybeSingle()
  if (!full.error) {
    const row = full.data as { id: string; type: ManagedKind; name: string; qb_name: string | null } | null
    return row ? { id: row.id, kind: row.type, name: row.name, qbName: row.qb_name } : null
  }
  if (!isMissingSetup(full.error)) throw new Error(full.error.message)
  const plain = await admin
    .from("org_donation_options")
    .select("id, type, name")
    .eq("org_id", orgId)
    .eq("id", id)
    .in("type", KINDS)
    .maybeSingle()
  if (plain.error) throw new Error(plain.error.message)
  const row = plain.data as OptionRow | null
  return row ? { id: row.id, kind: row.type, name: row.name, qbName: null } : null
}

/**
 * For the older rename paths (v1 Settings, the phone app's route): what to write beside a new
 * name so a renamed fund keeps its QuickBooks name. Empty for anything but a fund's first real
 * rename, and when the column is not there yet. Never throws: the rename itself must not depend on it.
 */
export async function qbNamePatch(admin: Admin, orgId: string, id: string, newName: string): Promise<{ qb_name?: string }> {
  try {
    const option = await findManagedOption(admin, orgId, id)
    if (!option || option.kind !== "fund" || option.qbName) return {}
    const probe = await admin.from("org_donation_options").select("qb_name").eq("org_id", orgId).eq("id", id).maybeSingle()
    if (probe.error) return {}
    const keep = qbNameAfterRename({ kind: "fund", qbName: null, oldName: option.name, newName })
    return keep ? { qb_name: keep } : {}
  } catch {
    return {}
  }
}

/** How many gifts use this label right now. */
export async function countGiftsUsing(admin: Admin, orgId: string, option: StoredOption): Promise<number | null> {
  const { count, error } = await admin
    .from("donations")
    .select("id", { count: "exact", head: true })
    .eq("org_id", orgId)
    .eq(option.kind === "fund" ? "fund_id" : "category_id", option.id)
  return error ? null : (count ?? 0)
}

export type RenameOutcome = "ok" | "exists" | "not_found"

/**
 * Renames one label. `qbName` is written with it when given (the first rename
 * of a fund); a database without that column yet saves the name alone.
 */
export async function renameManagedOption(
  admin: Admin,
  orgId: string,
  option: StoredOption,
  name: string,
  qbName: string | null
): Promise<RenameOutcome> {
  const write = (patch: Record<string, unknown>) =>
    admin
      .from("org_donation_options")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("org_id", orgId)
      .eq("id", option.id)
      .eq("type", option.kind)
      .select("id")

  let result = await write(qbName !== option.qbName ? { name, qb_name: qbName } : { name })
  if (result.error && qbName !== option.qbName && isMissingSetup(result.error)) result = await write({ name })
  if (result.error) {
    if (result.error.code === "23505") return "exists"
    throw new Error(result.error.message)
  }
  return (result.data ?? []).length > 0 ? "ok" : "not_found"
}

/** Deletes one label; its gifts keep everything else and lose the label (the foreign keys set it to nothing). */
export async function deleteManagedOption(admin: Admin, orgId: string, option: StoredOption): Promise<boolean> {
  const { data, error } = await admin
    .from("org_donation_options")
    .delete()
    .eq("org_id", orgId)
    .eq("id", option.id)
    .eq("type", option.kind)
    .select("id")
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

export type ReorderOutcome = "ok" | "stale"

/** Saves the whole order of one list in one step; "stale" when the list is no longer exactly those labels. */
export async function reorderManagedOptions(
  admin: Admin,
  orgId: string,
  kind: ManagedKind,
  ids: string[]
): Promise<ReorderOutcome> {
  const { error } = await admin.rpc("reorder_donation_options", { p_org_id: orgId, p_type: kind, p_ids: ids })
  if (!error) return "ok"
  if ((error.message ?? "").includes("invalid_order")) return "stale"
  if (isMissingSetup(error)) throw new OptionSetupMissing()
  throw new Error(error.message)
}
