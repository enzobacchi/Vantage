import { fetchGiftHistory } from "@/lib/home/service"
import { loadGivenThisYear } from "@/lib/donors-list/service"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllByIds } from "@/lib/supabase/fetch-all"

import type { FirstGiftValue, PageValues } from "./cells"
import type { ColumnId } from "./parts"

/**
 * The figures of the columns that are fetched for the rows on screen. Server-only, read-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin client bypasses RLS, so
 * every query here filters by that organisation: `donors` and `donations` by `org_id`, and
 * `donor_tags` (which has no organisation column) through both of its sides, the tag by
 * `organization_id` and the donor by `org_id`. Ids that are not this organisation's donors get no
 * value at all. Every function throws on a database error rather than returning a partial result.
 */

type Admin = ReturnType<typeof createAdminClient>
type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>

const byName = (a: string, b: string): number => a.localeCompare(b, "en", { sensitivity: "base" })

function num(value: unknown): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function text(value: string | null): string | null {
  const trimmed = (value ?? "").trim()
  return trimmed === "" ? null : trimmed
}

type DonorRow = { id: string; total_lifetime_value: unknown; email: string | null; phone: string | null }

/** The donors among `donorIds` that are this organisation's, with the three fields kept on the donor. */
async function loadDonorFields(admin: Admin, orgId: string, donorIds: readonly string[]): Promise<DonorRow[]> {
  return fetchAllByIds<DonorRow>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("donors")
        .select("id, total_lifetime_value, email, phone")
        .eq("org_id", orgId)
        .in("id", ids)
        .order("id")
        .range(from, to) as unknown as PageResult<DonorRow>
  )
}

/** `custom_fields` per donor, for ids already confirmed as this organisation's donors (still filtered by `org_id`). */
async function loadFieldAnswers(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[]
): Promise<Record<string, Record<string, unknown>>> {
  type Row = { id: string; custom_fields: unknown }
  const rows = await fetchAllByIds<Row>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("donors")
        .select("id, custom_fields")
        .eq("org_id", orgId)
        .in("id", ids)
        .order("id")
        .range(from, to) as unknown as PageResult<Row>
  )
  return Object.fromEntries(
    rows.map((r) => {
      const answers = r.custom_fields
      const plain = answers !== null && typeof answers === "object" && !Array.isArray(answers)
      return [r.id, plain ? (answers as Record<string, unknown>) : {}]
    })
  )
}

/** Tag names per donor, A to Z. Only this organisation's tags on this organisation's donors. */
async function loadTagNames(admin: Admin, orgId: string, donorIds: readonly string[]): Promise<Record<string, string[]>> {
  type Row = { donor_id: string; tag_id: string; tags: { name: string | null } | null }
  const rows = await fetchAllByIds<Row>(
    donorIds,
    (ids, from, to) =>
      admin
        .from("donor_tags")
        .select("donor_id, tag_id, tags!inner(name, organization_id), donors!inner(org_id)")
        .in("donor_id", ids)
        .eq("tags.organization_id", orgId)
        .eq("donors.org_id", orgId)
        .order("donor_id")
        .order("tag_id")
        .range(from, to) as unknown as PageResult<Row>
  )
  const out: Record<string, string[]> = Object.fromEntries(donorIds.map((id) => [id, [] as string[]]))
  for (const row of rows) {
    const name = (row.tags?.name ?? "").trim()
    if (name !== "" && Object.hasOwn(out, row.donor_id)) out[row.donor_id].push(name)
  }
  for (const id of donorIds) out[id].sort(byName)
  return out
}

/** Each donor's earliest gift on record (the larger one when two share the day); null for none. */
async function loadFirstGifts(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[]
): Promise<Record<string, FirstGiftValue>> {
  const gifts = await fetchGiftHistory(admin, orgId, donorIds)
  const out: Record<string, FirstGiftValue> = Object.fromEntries(donorIds.map((id) => [id, null]))
  for (const gift of gifts) {
    if (!gift.donorId || !Object.hasOwn(out, gift.donorId)) continue
    const held = out[gift.donorId]
    if (held === null || gift.date < held.date || (gift.date === held.date && gift.amount > (held.amount ?? 0))) {
      out[gift.donorId] = { date: gift.date, amount: gift.amount }
    }
  }
  return out
}

/**
 * The asked-for columns' values for these donors. Only columns fetched for the page are read
 * (`source: "page"` in the catalogue); any other id in `parts` is ignored. A `field:` column
 * makes one more read, of `custom_fields`, for the confirmed donors only.
 */
export async function loadPageValues(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[],
  parts: readonly ColumnId[],
  today: string
): Promise<PageValues> {
  const wanted = new Set(parts)
  const asked = [...new Set(donorIds)]
  if (asked.length === 0 || wanted.size === 0) return {}

  // Always read: it is also the check that each id is one of this organisation's donors.
  const donors = await loadDonorFields(admin, orgId, asked)
  const ids = donors.map((d) => d.id)
  if (ids.length === 0) return {}

  const wantsFields = parts.some((p) => p.startsWith("field:"))
  const [given, tags, firstGifts, answers] = await Promise.all([
    wanted.has("given_this_year") ? loadGivenThisYear(admin, orgId, ids, today) : null,
    wanted.has("tags") ? loadTagNames(admin, orgId, ids) : null,
    wanted.has("first_gift") ? loadFirstGifts(admin, orgId, ids) : null,
    wantsFields ? loadFieldAnswers(admin, orgId, ids) : null,
  ])

  const out: PageValues = {}
  if (given) out.given_this_year = given
  if (wanted.has("lifetime")) out.lifetime = Object.fromEntries(donors.map((d) => [d.id, num(d.total_lifetime_value)]))
  if (firstGifts) out.first_gift = firstGifts
  if (tags) out.tags = tags
  if (answers) out.fields = answers
  if (wanted.has("email")) out.email = Object.fromEntries(donors.map((d) => [d.id, text(d.email)]))
  if (wanted.has("phone")) out.phone = Object.fromEntries(donors.map((d) => [d.id, text(d.phone)]))
  return out
}

/**
 * The organisation's custom fields as the Donors file lists them: the same rows, in the same
 * order, as `getCustomFieldDefinitions` (app/actions/custom-fields.ts), read for an organisation
 * the caller already knows.
 */
export async function loadCustomFieldLabels(admin: Admin, orgId: string): Promise<Array<{ key: string; label: string }>> {
  const { data, error } = await admin
    .from("custom_field_definitions")
    .select("key, label")
    .eq("org_id", orgId)
    .order("sort_order")
    .order("created_at")
  if (error) throw new Error(`custom_field_definitions: ${error.message}`)
  return ((data ?? []) as Array<{ key: string; label: string }>).map((f) => ({ key: f.key, label: f.label }))
}
