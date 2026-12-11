import type { FieldType, ManagedField, ManagedTag } from "@/lib/donor-setup/rules"
import { FIELD_TYPES } from "@/lib/donor-setup/rules"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

/**
 * Database access for "Fields and tags". Every statement is filtered by the
 * organisation passed in (always the session's): `tags` by `organization_id`,
 * `custom_field_definitions` by `org_id`. `donor_tags` has no organisation
 * column; it is only ever reached through the two database functions, which
 * count and move people through the donor.
 */

type Admin = ReturnType<typeof createAdminClient>

/** "That function is not there": migration 20261220000000 has not been applied. */
function isMissingSetup(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  return error.code === "PGRST202" || error.code === "42883" || /could not find the function/i.test(error.message ?? "")
}

export class TagSetupMissing extends Error {
  constructor() {
    super("tag_setup_missing")
  }
}

type TagRow = { id: string; name: string }

/** Every tag of the organisation by name, with how many people, saved reports and draft emails use it. */
export async function loadManagedTags(admin: Admin, orgId: string): Promise<ManagedTag[]> {
  const [rows, usage] = await Promise.all([
    fetchAllRows<TagRow>((from, to) =>
      admin
        .from("tags")
        .select("id, name")
        .eq("organization_id", orgId)
        .order("name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to)
    ),
    loadTagUsage(admin, orgId),
  ])
  return rows
    .map((r) => {
      const used = usage?.get(r.id)
      return {
        id: r.id,
        name: r.name,
        people: usage ? (used?.people ?? 0) : null,
        reports: used?.reports ?? 0,
        drafts: used?.drafts ?? 0,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }))
}

type Usage = { people: number; reports: number; drafts: number }

async function loadTagUsage(admin: Admin, orgId: string): Promise<Map<string, Usage> | null> {
  const { data, error } = await admin.rpc("tag_usage", { p_org_id: orgId })
  if (error) {
    if (!isMissingSetup(error)) console.error("[donor-setup] tag usage failed", error.message)
    return null
  }
  const usage = new Map<string, Usage>()
  for (const row of (data ?? []) as { tag_id: string; people: number; reports: number; drafts: number }[]) {
    usage.set(row.tag_id, {
      people: Number(row.people) || 0,
      reports: Number(row.reports) || 0,
      drafts: Number(row.drafts) || 0,
    })
  }
  return usage
}

/** The organisation's tags as id and name only (for the name check). */
export async function loadTagNames(admin: Admin, orgId: string): Promise<TagRow[]> {
  return fetchAllRows<TagRow>((from, to) =>
    admin.from("tags").select("id, name").eq("organization_id", orgId).order("id", { ascending: true }).range(from, to)
  )
}

export async function insertTag(admin: Admin, orgId: string, name: string): Promise<TagRow | "exists"> {
  const { data, error } = await admin
    .from("tags")
    .insert({ organization_id: orgId, name, color: "gray" })
    .select("id, name")
    .single()
  if (error) {
    if (error.code === "23505") return "exists"
    throw new Error(error.message)
  }
  return data as TagRow
}

export async function renameTag(
  admin: Admin,
  orgId: string,
  id: string,
  name: string
): Promise<"ok" | "exists" | "not_found"> {
  const { data, error } = await admin
    .from("tags")
    .update({ name })
    .eq("organization_id", orgId)
    .eq("id", id)
    .select("id")
  if (error) {
    if (error.code === "23505") return "exists"
    throw new Error(error.message)
  }
  return (data ?? []).length > 0 ? "ok" : "not_found"
}

/** Deletes the tag; the people who had it lose it with it (the join rows go with the tag). */
export async function deleteTag(admin: Admin, orgId: string, id: string): Promise<boolean> {
  const { data, error } = await admin.from("tags").delete().eq("organization_id", orgId).eq("id", id).select("id")
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

/** All at once or not at all (the database function `merge_tags`). Answers with how many people had `fromId`. */
export async function mergeTags(
  admin: Admin,
  orgId: string,
  fromId: string,
  intoId: string
): Promise<{ ok: true; people: number } | { ok: false; reason: "not_found" | "invalid" }> {
  const { data, error } = await admin.rpc("merge_tags", { p_org_id: orgId, p_from: fromId, p_into: intoId })
  if (!error) return { ok: true, people: Number(data) || 0 }
  const message = error.message ?? ""
  if (message.includes("tag_not_found")) return { ok: false, reason: "not_found" }
  if (message.includes("same_tag")) return { ok: false, reason: "invalid" }
  if (isMissingSetup(error)) throw new TagSetupMissing()
  throw new Error(message)
}

type FieldRow = { id: string; label: string; field_type: string; options: unknown }

function toField(row: FieldRow): ManagedField {
  const type = FIELD_TYPES.find((t) => t === row.field_type) ?? ("text" as FieldType)
  const options = Array.isArray(row.options) ? row.options.filter((o): o is string => typeof o === "string") : []
  return { id: row.id, label: row.label, type, options }
}

/** The organisation's custom fields in the order profiles show them. */
export async function loadManagedFields(admin: Admin, orgId: string): Promise<ManagedField[]> {
  const { data, error } = await admin
    .from("custom_field_definitions")
    .select("id, label, field_type, options")
    .eq("org_id", orgId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
  if (error) throw new Error(error.message)
  return ((data ?? []) as FieldRow[]).map(toField)
}

export async function findField(admin: Admin, orgId: string, id: string): Promise<ManagedField | null> {
  const { data, error } = await admin
    .from("custom_field_definitions")
    .select("id, label, field_type, options")
    .eq("org_id", orgId)
    .eq("id", id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? toField(data as FieldRow) : null
}
