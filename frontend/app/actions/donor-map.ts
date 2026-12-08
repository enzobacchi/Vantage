"use server"

import { z } from "zod"

import { listOrgAssignees } from "@/lib/org-assignees"
import { getCurrentUserOrg } from "@/lib/auth"
import { centreOf, milesBetween, parseLatLng } from "@/lib/donor-map/geo"
import { drivingTimes, findPlace } from "@/lib/donor-map/mapbox"
import { legMiles, legSeconds, nearestNeighbourOrder, shortestOrder } from "@/lib/donor-map/order"
import { loadMapPeople, loadYearTotals } from "@/lib/donor-map/service"
import { pickStops } from "@/lib/donor-map/trip"
import { loadFirstGifts, loadMonthlyStopped } from "@/lib/donors-list/service"
import { standOf, toStandContext } from "@/lib/donors-list/stand"
import type { IndexRow, OwnerOption } from "@/lib/donors-list/types"
import {
  AT_LEAST_CHOICES,
  WITHIN_CHOICES,
  type DonorMapResult,
  type MapPerson,
  type PlanTripResult,
  type TripCandidate,
  type TripPlace,
  type TripStop,
} from "@/lib/donor-map/types"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { getOrgFeatures, type ResolvedFeatures } from "@/lib/org-features"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 donors on a map. The organisation and user always come from
 * the session, never from the browser. The browser chooses only its time
 * zone (validated, else UTC) and, for a trip, the three trip fields: where
 * (trimmed, 1 to 120 characters), within (one of `WITHIN_CHOICES`) and
 * giving at least (one of `AT_LEAST_CHOICES`). Every read in
 * lib/donor-map/service.ts filters by the session's organisation. Every
 * action refuses unless `experience_v2` is on for the organisation, and the
 * organisation check happens before any request to Mapbox. The map's "Where
 * they stand" labels and team list come from the donors list's own org-scoped
 * reads (`loadFirstGifts`, `loadMonthlyStopped`, `listOrgAssignees`; team
 * members as user id and name only), so the two pages agree. Nothing here
 * writes (meters are read through `listMeterFills`, never `getDonorMeter`,
 * which creates a meter row). Nothing here throws to the browser. A trip
 * carries donor ids and numbers only, never names, addresses or emails.
 */

const LOG = "[donor-map-v2]"

type Admin = ReturnType<typeof createAdminClient>

type Refusal = "unauthorized" | "disabled"

/** The session's organisation and features, only when `experience_v2` is on. */
async function v2Context(): Promise<
  { ok: true; orgId: string; userId: string; admin: Admin; features: ResolvedFeatures } | { ok: false; reason: Refusal }
> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: org.orgId, userId: org.userId, admin, features }
}

const timeZoneSchema = z.string().max(100).optional()

/** The viewer's local today; an invalid or missing time zone falls back to UTC. */
function todayIn(rawTimeZone: unknown): { timeZone: string; today: string } {
  const parsed = timeZoneSchema.safeParse(rawTimeZone)
  const timeZone = safeTimeZone(parsed.success ? parsed.data : undefined)
  return { timeZone, today: localDate(new Date(), timeZone) }
}

// ── The map ─────────────────────────────────────────────────────────────────

export async function getDonorMapV2(input: { timeZone?: string }): Promise<DonorMapResult> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, features } = ctx
    const { timeZone, today } = todayIn(input?.timeZone)
    const { total, people, notOnMap } = await loadMapPeople(admin, orgId, { meterOn: features.touchpoint_meter })

    // "Where they stand" and "Looks after them" for Show me. Each failure hides only its own filter.
    const rows: IndexRow[] = people.map((p) => ({
      id: p.id,
      name: p.name,
      donorType: "individual",
      city: p.city,
      state: p.state,
      lastGiftDate: p.lastGiftDate,
      lastGiftAmount: p.lastGiftAmount,
      assignedTo: p.assignedTo,
    }))
    const [firstGifts, monthlyStopped, team] = await Promise.allSettled([
      loadFirstGifts(admin, orgId, today),
      loadMonthlyStopped(admin, orgId, rows, today),
      listOrgAssignees(orgId),
    ])
    let standKnown = false
    if (firstGifts.status === "fulfilled" && monthlyStopped.status === "fulfilled") {
      const standCtx = toStandContext(today, { firstGifts: firstGifts.value, monthlyStopped: monthlyStopped.value, meters: null })
      rows.forEach((row, i) => {
        people[i].stand = standOf(row, standCtx)
      })
      standKnown = true
    } else {
      if (firstGifts.status === "rejected") console.error(`${LOG} first gifts failed`, firstGifts.reason)
      if (monthlyStopped.status === "rejected") console.error(`${LOG} monthly stopped failed`, monthlyStopped.reason)
    }
    let owners: OwnerOption[] | null = null
    // The signed-in user is always on the team, so an empty list means the read failed (it returns [] on error).
    if (team.status === "fulfilled" && team.value.length > 0) {
      owners = team.value.map((m) => ({ userId: m.user_id, name: m.name }))
    } else {
      console.error(`${LOG} team failed`, team.status === "rejected" ? team.reason : "no members returned")
    }

    return {
      ok: true,
      data: {
        today,
        timeZone,
        viewerId: ctx.userId,
        features: { meter: features.touchpoint_meter, quickLog: features.quick_log },
        total,
        people,
        notOnMap,
        standKnown,
        owners,
      },
    }
  } catch (e) {
    console.error(`${LOG} map failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── A trip ──────────────────────────────────────────────────────────────────

const [W0, W1, ...WRest] = WITHIN_CHOICES.map((w) => z.literal(w))
const [A0, A1, ...ARest] = AT_LEAST_CHOICES.map((a) => z.literal(a))

const tripSchema = z.object({
  where: z.string().trim().min(1).max(120),
  within: z.union([W0, W1, ...WRest]),
  atLeast: z.union([A0, A1, ...ARest]),
})

/** Trips one user may plan per window. */
const TRIP_LIMIT = 30
const TRIP_WINDOW_MS = 5 * 60 * 1000

export async function planTripV2(input: {
  where: string
  within: number
  atLeast: number | string
  timeZone?: string
}): Promise<PlanTripResult> {
  try {
    // 1. The session's organisation, before anything else.
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const { admin, orgId, features } = ctx
    const meterOn = features.touchpoint_meter

    // 2. The three trip fields.
    const parsed = tripSchema.safeParse({ where: input?.where, within: input?.within, atLeast: input?.atLeast })
    if (!parsed.success) return { ok: false, reason: "invalid" }
    const { where, within, atLeast } = parsed.data
    const { today } = todayIn(input?.timeZone)

    // 3. Each trip may ask Mapbox twice; bound how often one user can.
    const limit = await checkRateLimit(`trip:${ctx.userId}`, TRIP_LIMIT, TRIP_WINDOW_MS)
    if (limit.limited) return { ok: false, reason: "limited" }

    // 4. Everyone placed, for the bias and the circle.
    const { people } = await loadMapPeople(admin, orgId, { meterOn })

    // 5. The place: a typed position as is, otherwise Mapbox's reading.
    let place: TripPlace
    const typed = parseLatLng(where)
    if (typed) {
      place = { label: `${typed.lat.toFixed(4)}, ${typed.lng.toFixed(4)}`, lat: typed.lat, lng: typed.lng }
    } else {
      const found = await findPlace(where, centreOf(people))
      if (!found.ok) return { ok: false, reason: found.reason === "not_found" ? "place_not_found" : "error" }
      place = found.place
    }

    // 6. The circle.
    const inside: Array<{ person: MapPerson; miles: number }> = []
    for (const person of people) {
      const miles = milesBetween(place, person)
      if (miles <= within) inside.push({ person, miles })
    }

    // 7. Giving this year and last: real sums of gifts for everyone inside the circle. The saved
    // "last gift" date is not used to skip anyone, since an import can leave it out of date.
    const totals = await loadYearTotals(
      admin,
      orgId,
      inside.map(({ person }) => person.id),
      today
    )
    const candidates: TripCandidate[] = inside.map(({ person, miles }) => {
      const t = totals.get(person.id)
      return {
        id: person.id,
        name: person.name,
        lat: person.lat,
        lng: person.lng,
        lastGiftDate: person.lastGiftDate,
        ready: meterOn && person.meter !== null && person.meter.fill >= person.meter.capacity,
        thisYearCents: t?.thisYearCents ?? 0,
        lastYearCents: t?.lastYearCents ?? 0,
        miles,
      }
    })

    // 8. Who is on the trip.
    const { chosen, matched, leftOff } = pickStops(candidates, atLeast, { meterOn })

    // 9. The visiting order: by road when Mapbox answers, else nearest first.
    let order: number[] = []
    let legMinutes: Array<number | null> = chosen.map(() => null)
    let totalMinutes: number | null = null
    if (chosen.length > 0) {
      // Positions only: nothing else about a person goes anywhere near the request.
      const table = await drivingTimes([place, ...chosen].map(({ lat, lng }) => ({ lat, lng })))
      const roadOrder = table ? shortestOrder(table) : null
      const legs = table && roadOrder ? legSeconds(table, roadOrder) : null
      if (table && roadOrder && legs && legs.length === chosen.length && legs.every(Number.isFinite)) {
        order = roadOrder
        legMinutes = legs.map((s) => s / 60)
        totalMinutes = legs.reduce((sum, s) => sum + s, 0) / 60
      } else {
        order = nearestNeighbourOrder(place, chosen)
      }
    }
    const miles = legMiles(place, chosen, order)

    // 10. The trip: ids and numbers only.
    const stops: TripStop[] = order.map((index, i) => {
      const stop = chosen[index]
      return {
        id: stop.id,
        order: i + 1,
        minutesFromPrevious: legMinutes[i] ?? null,
        milesFromPrevious: miles[i],
        givenThisYear: stop.thisYearCents / 100,
        givenLastYear: stop.lastYearCents / 100,
      }
    })

    return { ok: true, trip: { place, within, atLeast, stops, matched, totalMinutes, leftOff } }
  } catch (e) {
    console.error(`${LOG} trip failed`, e)
    return { ok: false, reason: "error" }
  }
}
