import type { createAdminClient } from "@/lib/supabase/admin"
import type { TemplateInput, TemplateRow } from "@/lib/templates/rules"

/**
 * Database access for "Templates" on Mailings (`receipt_templates`). Every
 * statement is filtered by the organisation passed in, which is always the
 * session's.
 */

type Admin = ReturnType<typeof createAdminClient>

const COLUMNS = "id, name, subject, body, updated_at"
/** Far more than anyone keeps; a plain read would stop at 1,000 without saying so. */
const MOST = 500

type Stored = { id: string; name: string; subject: string; body: string; updated_at: string }

const toRow = (r: Stored): TemplateRow => ({
  id: r.id,
  name: r.name,
  subject: r.subject,
  body: r.body,
  updatedAt: r.updated_at,
})

/** The organisation's templates in the order the picker shows them. */
export async function listTemplates(admin: Admin, orgId: string): Promise<TemplateRow[]> {
  const { data, error } = await admin
    .from("receipt_templates")
    .select(COLUMNS)
    .eq("org_id", orgId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(MOST)
  if (error) throw error
  return ((data ?? []) as Stored[]).map(toRow)
}

export async function findTemplate(admin: Admin, orgId: string, id: string): Promise<TemplateRow | null> {
  const { data, error } = await admin
    .from("receipt_templates")
    .select(COLUMNS)
    .eq("org_id", orgId)
    .eq("id", id)
    .maybeSingle()
  if (error) throw error
  return data ? toRow(data as Stored) : null
}

/**
 * Adds a template at the end of the list. "limit" means the database still
 * holds the old one-per-category rule (migration 20261221000000_template_limit
 * has not been applied), so no more can be added yet.
 */
export async function insertTemplate(
  admin: Admin,
  orgId: string,
  input: TemplateInput,
): Promise<{ outcome: "ok"; id: string } | { outcome: "limit" }> {
  const { data: last, error: lastError } = await admin
    .from("receipt_templates")
    .select("sort_order")
    .eq("org_id", orgId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (lastError) throw lastError

  const { data, error } = await admin
    .from("receipt_templates")
    .insert({
      org_id: orgId,
      // Nothing reads the category; the column and its check are kept for old rows.
      category: "standard",
      name: input.name,
      subject: input.subject,
      body: input.body,
      sort_order: (last?.sort_order ?? 0) + 1,
    })
    .select("id")
    .single()
  if (error) {
    if (error.code === "23505") return { outcome: "limit" }
    throw error
  }
  return { outcome: "ok", id: data.id as string }
}

/** Saves the three parts. False when the template is not this organisation's or is gone. */
export async function updateTemplate(admin: Admin, orgId: string, id: string, input: TemplateInput): Promise<boolean> {
  const { data, error } = await admin
    .from("receipt_templates")
    .update({ name: input.name, subject: input.subject, body: input.body, updated_at: new Date().toISOString() })
    .eq("org_id", orgId)
    .eq("id", id)
    .select("id")
  if (error) throw error
  return (data ?? []).length > 0
}

/** False when the template is not this organisation's or is already gone. */
export async function deleteTemplate(admin: Admin, orgId: string, id: string): Promise<boolean> {
  const { data, error } = await admin.from("receipt_templates").delete().eq("org_id", orgId).eq("id", id).select("id")
  if (error) throw error
  return (data ?? []).length > 0
}
