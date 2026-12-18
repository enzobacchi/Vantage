/**
 * What every donor address save shares: the address before and after the save, and placing the
 * donor on the map again when the billing address moved. Used by `updateDonor`
 * (app/actions/donors.ts) and `PATCH /api/donors/[id]` (the phone app).
 */

import { buildAddressForGeocode, geocodeAddress } from "@/lib/geocode"
import { ADDRESS_FIELDS, partOf, type DonorAddressRow } from "@/lib/quickbooks/address-rules"
import type { createAdminClient } from "@/lib/supabase/admin"

type AdminClient = ReturnType<typeof createAdminClient>

/** Whether an update writes any of the eight address columns. */
export function touchesAddress(updates: Record<string, unknown>): boolean {
  return ADDRESS_FIELDS.some((k) => k in updates)
}

/** The address row after applying `updates` (keys present in it win) over `existing`. */
export function rowFrom(updates: Record<string, unknown>, existing: Record<string, unknown>): DonorAddressRow {
  const out = {} as DonorAddressRow
  for (const k of ADDRESS_FIELDS) {
    const v = k in updates ? updates[k] : existing[k]
    out[k] = typeof v === "string" ? v : null
  }
  return out
}

/** Places a donor on the map from their billing address; clears the pin when there is none. */
export async function geocodeAndSaveDonor(
  db: AdminClient,
  orgId: string,
  donorId: string,
  parts: { billing_address?: string | null; city?: string | null; state?: string | null; zip?: string | null }
): Promise<void> {
  const address = buildAddressForGeocode(parts)
  if (!address) {
    await db.from("donors").update({ location_lat: null, location_lng: null }).eq("id", donorId).eq("org_id", orgId)
    return
  }
  try {
    const coords = await geocodeAddress(address)
    await db
      .from("donors")
      .update({ location_lat: coords?.lat ?? null, location_lng: coords?.lng ?? null })
      .eq("id", donorId)
      .eq("org_id", orgId)
  } catch (err) {
    console.warn(`[donors] Geocoding failed for donor ${donorId}: ${(err as Error).message}`)
  }
}

/** Re-pins the donor when the billing address (the one the map uses) changed. */
export async function repinIfMoved(
  db: AdminClient,
  orgId: string,
  donorId: string,
  before: DonorAddressRow,
  after: DonorAddressRow
): Promise<void> {
  const geo = (r: DonorAddressRow) => {
    const a = partOf(r, "billing")
    return buildAddressForGeocode({ billing_address: a.street, city: a.city, state: a.state, zip: a.zip }) ?? ""
  }
  if (geo(before) === geo(after)) return
  const a = partOf(after, "billing")
  await geocodeAndSaveDonor(db, orgId, donorId, { billing_address: a.street, city: a.city, state: a.state, zip: a.zip })
}
