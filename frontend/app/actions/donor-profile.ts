"use server"

import type { Section } from "@/app/actions/home"
import { getOrgAssignees, type OrgAssignee } from "@/app/actions/team"
import { getCurrentUserOrg } from "@/lib/auth"
import { yearOf } from "@/lib/donor-profile/format"
import { buildGiving } from "@/lib/donor-profile/giving"
import {
  loadAsks,
  loadGifts,
  loadInteractions,
  loadNotes,
  loadOpenAsks,
  loadPledges,
  loadProfileDonor,
} from "@/lib/donor-profile/service"
import { buildNotes, buildStanding, headerLine } from "@/lib/donor-profile/summary"
import { buildFollowUps, buildTimeline } from "@/lib/donor-profile/timeline"
import type {
  AskInput,
  FollowUp,
  GivingView,
  NoteView,
  ProfileDonor,
  StandingView,
  Timeline,
} from "@/lib/donor-profile/types"
import { localDate, safeTimeZone } from "@/lib/home/week"
import { parseDonorId } from "@/lib/meter/ask-input"
import { loadTouchpointKinds } from "@/lib/meter/log-touchpoint"
import { getDonorMeter, type DonorMeter } from "@/lib/meter/service"
import { getOrgFeatures } from "@/lib/org-features"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Experience v2 donor profile. The organisation and user always come from the
 * session; the browser chooses only which donor (validated as a UUID, then
 * looked up by id AND the session's organisation before anything else is
 * read) and its time zone (validated, else UTC). Every read in
 * lib/donor-profile/service.ts filters by both that organisation and that
 * donor. Refuses unless `experience_v2` is on for the organisation.
 */

export interface DonorProfileV2Data {
  today: string
  timeZone: string
  features: { meter: boolean; quickLog: boolean }
  donor: ProfileDonor
  headerLine: string | null
  /** For the "who looks after this relationship" picker; empty if it could not be read. */
  assignees: OrgAssignee[]
  standing: Section<StandingView>
  notes: Section<NoteView[]>
  followUps: Section<FollowUp[]>
  timeline: Section<Timeline>
  giving: Section<GivingView>
}

export type DonorProfileV2Result =
  | { ok: true; data: DonorProfileV2Data }
  | { ok: false; reason: "unauthorized" | "disabled" | "not_found" | "error" }

const LOG = "[donor-profile-v2]"

/**
 * A section built from settled reads: `{ ok: false }` (and logged) when any
 * read it needs was rejected or the builder throws.
 */
function section<T>(name: string, needs: readonly PromiseSettledResult<unknown>[], build: () => T): Section<T> {
  const failed = needs.find((r): r is PromiseRejectedResult => r.status === "rejected")
  if (failed) {
    console.error(`${LOG} ${name} failed`, failed.reason)
    return { ok: false }
  }
  try {
    return { ok: true, data: build() }
  } catch (e) {
    console.error(`${LOG} ${name} failed`, e)
    return { ok: false }
  }
}

/** The value of a read that `section` has already confirmed fulfilled. */
function value<T>(result: PromiseSettledResult<T>): T {
  if (result.status !== "fulfilled") throw new Error("read was not fulfilled")
  return result.value
}

export async function getDonorProfileV2(input: { donorId: string; timeZone?: string }): Promise<DonorProfileV2Result> {
  const org = await getCurrentUserOrg()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = await getOrgFeatures(org.orgId, admin)
  if (!features.experience_v2) return { ok: false, reason: "disabled" }

  const donorId = parseDonorId(input?.donorId)
  if (!donorId) return { ok: false, reason: "not_found" }
  const { orgId, userId } = org

  let loaded: ProfileDonor | null
  try {
    loaded = await loadProfileDonor(admin, orgId, donorId)
  } catch (e) {
    console.error(`${LOG} donor failed`, e)
    return { ok: false, reason: "error" }
  }
  if (!loaded) return { ok: false, reason: "not_found" }
  const donor = loaded

  const timeZone = safeTimeZone(input?.timeZone)
  const today = localDate(new Date(), timeZone)
  const meterOn = features.touchpoint_meter

  // allSettled never rejects, so one failing read cannot take down the others.
  const [gifts, interactions, asks, notes, openAsks, pledges, meter, kinds, assignees] = await Promise.allSettled([
    loadGifts(admin, orgId, donorId),
    loadInteractions(admin, orgId, donorId),
    meterOn ? loadAsks(admin, orgId, donorId) : Promise.resolve<AskInput[]>([]),
    loadNotes(admin, orgId, donorId),
    loadOpenAsks(admin, orgId, donorId),
    loadPledges(admin, orgId, donorId),
    meterOn
      ? getDonorMeter(admin, { orgId, donorId, userId }).then((result): DonorMeter => {
          if (!result.ok) throw new Error(result.message)
          return result.meter
        })
      : Promise.resolve<DonorMeter | null>(null),
    loadTouchpointKinds(admin, orgId),
    getOrgAssignees(),
  ])

  if (assignees.status === "rejected") console.error(`${LOG} assignees failed`, assignees.reason)
  const members = assignees.status === "fulfilled" ? assignees.value : []
  const people: Record<string, string> = Object.fromEntries(members.map((m) => [m.user_id, m.name]))

  const standing = section("standing", meterOn ? [gifts, interactions, kinds, meter] : [gifts, interactions, kinds], () =>
    buildStanding({
      name: donor.shortName,
      today,
      timeZone,
      meter: value(meter),
      kinds: value(kinds),
      gifts: value(gifts),
      interactions: value(interactions),
    })
  )
  const notesSection = section("notes", [notes], () =>
    buildNotes({ recordNotes: donor.recordNotes, notes: value(notes), timeZone, today })
  )
  const followUps = section("followUps", [interactions], () => buildFollowUps(value(interactions), { today, timeZone }))
  const timeline = section("timeline", [gifts, interactions, asks, kinds], () =>
    buildTimeline({
      interactions: value(interactions),
      gifts: value(gifts),
      asks: value(asks),
      kinds: value(kinds),
      people,
      timeZone,
      today,
      meterOn,
    })
  )
  const giving = section("giving", [gifts, openAsks, pledges], () =>
    buildGiving({ gifts: value(gifts), openAsks: value(openAsks), pledges: value(pledges), today })
  )

  let firstGiftYear: number | null = null
  if (gifts.status === "fulfilled") {
    for (const gift of gifts.value) {
      if (!gift.date) continue
      const year = yearOf(gift.date)
      if (Number.isFinite(year) && (firstGiftYear === null || year < firstGiftYear)) firstGiftYear = year
    }
  }

  let header: string | null = null
  try {
    header = headerLine({
      city: donor.city,
      state: donor.state,
      firstGiftYear,
      assigneeName: donor.assignedTo ? (people[donor.assignedTo] ?? null) : null,
      assigneeIsViewer: donor.assignedTo === userId,
    })
  } catch (e) {
    console.error(`${LOG} headerLine failed`, e)
  }

  return {
    ok: true,
    data: {
      today,
      timeZone,
      features: { meter: meterOn, quickLog: features.quick_log },
      donor,
      headerLine: header,
      assignees: members,
      standing,
      notes: notesSection,
      followUps,
      timeline,
      giving,
    },
  }
}
