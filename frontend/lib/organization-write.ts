import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Writing an organisation's details, shared by both Settings pages (`updateOrganization` in
 * `app/actions/settings.ts`, `saveOrganizationV2` in `app/actions/settings-v2.ts`). Server-only and
 * deliberately not in a "use server" file: `orgId` must come from the session and the caller checks
 * the role first; as a server action anyone could pass any organisation.
 */

export type OrganizationUpdate = {
  name?: string
  website_url?: string
  logo_url?: string
  tax_id?: string
  legal_501c3_wording?: string
  fiscal_year_start_month?: number
}

/** The write behind both Settings pages. `orgId` must come from the session; the caller checks the role. */
export async function writeOrganization(orgId: string, form: OrganizationUpdate): Promise<string | null> {
  const update: Record<string, string | number | null> = {}
  if (typeof form.name === "string") update.name = form.name.trim() || null
  if (typeof form.website_url === "string") update.website_url = form.website_url.trim() || null
  if (typeof form.logo_url === "string") update.logo_url = form.logo_url.trim() || null
  if (typeof form.tax_id === "string") update.tax_id = form.tax_id.trim() || null
  if (typeof form.legal_501c3_wording === "string") {
    update.legal_501c3_wording = form.legal_501c3_wording.trim() || null
  }
  if (form.fiscal_year_start_month !== undefined) {
    const m = form.fiscal_year_start_month
    if (!Number.isInteger(m) || m < 1 || m > 12) return "Fiscal year start month must be 1–12."
    update.fiscal_year_start_month = m
  }
  if (Object.keys(update).length === 0) return null

  const supabase = createAdminClient()
  const { error } = await supabase.from("organizations").update(update).eq("id", orgId)
  return error ? error.message : null
}

