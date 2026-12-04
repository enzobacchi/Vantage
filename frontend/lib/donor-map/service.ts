import { loadMeters } from "@/lib/donors-list/service"
import { toDay, UNNAMED_DONOR } from "@/lib/home/derive"
import { fetchGiftHistory } from "@/lib/home/service"
import type { MeterReading } from "@/lib/home/types"
import { buildAddressForGeocode } from "@/lib/geocode"
import type { createAdminClient } from "@/lib/supabase/admin"
import { fetchAllRows } from "@/lib/supabase/fetch-all"

import { lastYearStart, yearTotalsCents } from "./trip"
import type { MapPerson, NotOnMap } from "./types"

/**
 * Reads for the Experience v2 donor map. Server-only, read-only.
 *
 * Callers pass an organisation derived from the signed-in user. The admin
 * client bypasses RLS, so every query here filters by that organisation:
 * `donors` by `org_id` here, `donations` by `org_id` inside
 * `fetchGiftHistory`, and meters through `listMeterFills`, which takes the
 * organisation and filters by it. Meters are read, never created
 * (`getDonorMeter` is not called). Street addresses and zip codes are read
 * only to count who has an address; they never leave `loadMapPeople`. Every
 * function throws on a database error rather than returning a partial
 * result. Whether the feature is on is the caller's check
 * (app/actions/donor-map.ts).
 */

type Admin = ReturnType<typeof createAdminClient>

const MAP_COLUMNS =
  "id, display_name, city, state, billing_address, zip, last_donation_date, last_donation_amount, total_lifetime_value, location_lat, location_lng, assigned_to"

type MapDbRow = {
  id: string
  display_name: string | null
  city: string | null
  state: string | null
  billing_address: string | null
  zip: string | null
  last_donation_date: string | null
  last_donation_amount: unknown
  total_lifetime_value: unknown
  location_lat: unknown
  location_lng: unknown
  assigned_to: string | null
}

/** Most `fetchGiftHistory` calls run side by side for one trip. */
const GIFT_BATCHES = 4

const numOrNull = (v: unknown): number | null => {
  if (v == null || v === "") return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const nameOf = (displayName: string | null | undefined): string => displayName?.trim() || UNNAMED_DONOR

/** Both coordinates, when they are real numbers inside the world's bounds. */
function positionOf(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  if (typeof lat !== "number" && typeof lat !== "string") return null
  if (typeof lng !== "number" && typeof lng !== "string") return null
  const la = numOrNull(lat)
  const ln = numOrNull(lng)
  if (la == null || ln == null) return null
  if (la < -90 || la > 90 || ln < -180 || ln > 180) return null
  return { lat: la, lng: ln }
}

// ── The map ─────────────────────────────────────────────────────────────────

/**
 * Every donor of the organisation: the placed ones as map people, the rest
 * counted by why they are not on the map.
 */
export async function loadMapPeople(
  admin: Admin,
  orgId: string,
  opts: { meterOn: boolean }
): Promise<{ total: number; people: MapPerson[]; notOnMap: NotOnMap }> {
  const [rows, meters] = await Promise.all([
    fetchAllRows<MapDbRow>((from, to) =>
      admin.from("donors").select(MAP_COLUMNS).eq("org_id", orgId).order("id").range(from, to)
    ),
    opts.meterOn ? loadMeters(admin, orgId) : Promise.resolve<Record<string, MeterReading>>({}),
  ])

  const people: MapPerson[] = []
  const notOnMap: NotOnMap = { noAddress: 0, unplaced: 0 }
  for (const r of rows) {
    const at = positionOf(r.location_lat, r.location_lng)
    if (!at) {
      const address = buildAddressForGeocode({
        billing_address: r.billing_address,
        city: r.city,
        state: r.state,
        zip: r.zip,
      })
      if (address == null) notOnMap.noAddress += 1
      else notOnMap.unplaced += 1
      continue
    }
    people.push({
      id: r.id,
      name: nameOf(r.display_name),
      city: r.city,
      state: r.state,
      lat: at.lat,
      lng: at.lng,
      lastGiftDate: toDay(r.last_donation_date),
      lastGiftAmount: numOrNull(r.last_donation_amount),
      lifetimeGiving: Math.max(0, numOrNull(r.total_lifetime_value) ?? 0),
      meter: opts.meterOn ? (meters[r.id] ?? null) : null,
      assignedTo: r.assigned_to ?? null,
      // Filled in by the caller once the standing reads are in (app/actions/donor-map.ts).
      stand: null,
    })
  }
  return { total: rows.length, people, notOnMap }
}

// ── Giving this year and last ───────────────────────────────────────────────

/**
 * This calendar year's and last calendar year's totals in cents for the given
 * donors. The gift read is filtered by the organisation, so an id outside it
 * has no gifts.
 */
export async function loadYearTotals(
  admin: Admin,
  orgId: string,
  donorIds: readonly string[],
  today: string
): Promise<Map<string, { thisYearCents: number; lastYearCents: number }>> {
  const ids = [...new Set(donorIds)]
  if (ids.length === 0) return new Map()
  const since = lastYearStart(today)
  const size = Math.ceil(ids.length / GIFT_BATCHES)
  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += size) batches.push(ids.slice(i, i + size))
  const results = await Promise.all(batches.map((batch) => fetchGiftHistory(admin, orgId, batch, since)))
  return yearTotalsCents(results.flat(), today)
}
