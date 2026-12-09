"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { listOrgAssignees } from "@/lib/org-assignees"
import { getSessionContext } from "@/lib/auth"
import {
  loadMovedState,
  loadNeedsYou,
  loadRecentGifts,
  loadSetupState,
  loadWeekTouchpoints,
  type RecentGifts,
} from "@/lib/home/service"
import { shouldShowMoved } from "@/lib/home/moved"
import type { SetupProgress } from "@/lib/home/setup"
import type { NeedsYou } from "@/lib/home/types"
import { localDate, localHour, safeTimeZone, type WeekPanel } from "@/lib/home/week"
import { loadGivingPacing, type GivingPacing } from "@/lib/pacing/service"
import { canManageQuickBooks } from "@/lib/quickbooks/connect-permission"
import { createAdminClient } from "@/lib/supabase/admin"
import { countTodosDue } from "@/lib/tasks/service"

/**
 * Experience v2 Home. The organisation and user always come from the session.
 * The browser chooses only its time zone (validated, else UTC) and, for the
 * writes (mark thanked, undo, task done), which rows to act on — validated as
 * UUIDs and always filtered by the session's organisation.
 * Every entry point refuses unless `experience_v2` is on for the organisation.
 */

export type Section<T> = { ok: true; data: T } | { ok: false }

export interface HomeV2Data {
  firstName: string | null
  today: string
  hour: number
  timeZone: string
  features: { meter: boolean; quickLog: boolean; pacing: boolean }
  needsYou: Section<NeedsYou>
  touchpoints: Section<WeekPanel[]>
  gifts: Section<RecentGifts>
  /** null when giving_pacing is off for the organisation. */
  giving: Section<GivingPacing> | null
  /** For "Getting set up" and the empty-state wording; null when it could not be read. */
  setup: HomeSetup | null
  /**
   * Open to-dos (not about a person) due today or earlier. Never a Needs you row and never
   * in the headline; Home shows one line for them. 0 when it could not be read.
   */
  todosDue: number
  /**
   * Set (with the organisation id, to remember "Got it" in the browser) for an organisation moved
   * here from the old interface in the last 30 days; null otherwise or when it could not be read.
   */
  moved: { orgId: string } | null
}

export interface HomeSetup {
  /** Only used to remember "Hide" per organisation in the browser. */
  orgId: string
  progress: SetupProgress
  /** Owners and admins. */
  canConnectQuickBooks: boolean
}

export type HomeV2Result = { ok: true; data: HomeV2Data } | { ok: false; reason: "unauthorized" | "disabled" }

function section<T>(name: string, result: PromiseSettledResult<T>): Section<T> {
  if (result.status === "fulfilled") return { ok: true, data: result.value }
  console.error(`[home-v2] ${name} failed`, result.reason)
  return { ok: false }
}

/** First word of the signed-in user's name, from their profile; null if unknown. */
async function loadFirstName(admin: ReturnType<typeof createAdminClient>, userId: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error || !data?.user) return null
  const meta = (data.user.user_metadata ?? {}) as Record<string, unknown>
  for (const value of [meta.first_name, meta.full_name, meta.name]) {
    if (typeof value === "string" && value.trim()) return value.trim().split(/\s+/)[0]
  }
  return null
}

export async function getHomeV2(input: { timeZone?: string }): Promise<HomeV2Result> {
  const org = await getSessionContext()
  if (!org) return { ok: false, reason: "unauthorized" }
  const admin = createAdminClient()
  const features = org.features
  if (!features.experience_v2) return { ok: false, reason: "disabled" }

  const timeZone = safeTimeZone(input?.timeZone)
  const now = new Date()
  const today = localDate(now, timeZone)
  const hour = localHour(now, timeZone)
  const { orgId } = org

  // allSettled never rejects, so one failing section cannot take down the others.
  const [[firstName, needsYou, touchpoints, gifts, setup, todosDue, moved], givingSettled] = await Promise.all([
    Promise.allSettled([
      loadFirstName(admin, org.userId),
      loadNeedsYou(admin, orgId, { today, timeZone, meterEnabled: features.touchpoint_meter, userId: org.userId }),
      listOrgAssignees(orgId).then((members) =>
        loadWeekTouchpoints(admin, orgId, {
          today,
          timeZone,
          people: Object.fromEntries(members.map((m) => [m.user_id, m.name])),
        })
      ),
      loadRecentGifts(admin, orgId, { today }),
      loadSetupState(admin, orgId, org.userId),
      countTodosDue(admin, orgId, today, org.userId),
      loadMovedState(admin, orgId),
    ]),
    features.giving_pacing ? Promise.allSettled([loadGivingPacing(admin, orgId)]) : Promise.resolve(null),
  ])

  if (firstName.status === "rejected") console.error("[home-v2] firstName failed", firstName.reason)
  if (setup.status === "rejected") console.error("[home-v2] setup failed", setup.reason)
  if (todosDue.status === "rejected") console.error("[home-v2] todosDue failed", todosDue.reason)
  if (moved.status === "rejected") console.error("[home-v2] moved failed", moved.reason)

  return {
    ok: true,
    data: {
      firstName: firstName.status === "fulfilled" ? firstName.value : null,
      today,
      hour,
      timeZone,
      features: {
        meter: features.touchpoint_meter,
        quickLog: features.quick_log,
        pacing: features.giving_pacing,
      },
      needsYou: section("needsYou", needsYou),
      touchpoints: section("touchpoints", touchpoints),
      gifts: section("gifts", gifts),
      giving: givingSettled ? section("giving", givingSettled[0]) : null,
      setup:
        setup.status === "fulfilled"
          ? {
              orgId,
              progress: setup.value.progress,
              canConnectQuickBooks: canManageQuickBooks(setup.value.role),
            }
          : null,
      todosDue: todosDue.status === "fulfilled" ? todosDue.value : 0,
      moved: moved.status === "fulfilled" && shouldShowMoved(moved.value, now) ? { orgId } : null,
    },
  }
}

const UNDO_WINDOW_MS = 10 * 60 * 1000
const donationIdsSchema = z.array(z.string().uuid()).min(1).max(50)
const undoSchema = z.object({ donationIds: donationIdsSchema, at: z.string().min(1) })
const taskDoneSchema = z.object({ taskId: z.string().uuid(), done: z.boolean() })

/** The session's organisation, only when `experience_v2` is on for it. */
async function v2Org(): Promise<{ orgId: string; admin: ReturnType<typeof createAdminClient> } | null> {
  const org = await getSessionContext()
  if (!org) return null
  const admin = createAdminClient()
  const features = org.features
  if (!features.experience_v2) return null
  return { orgId: org.orgId, admin }
}

/**
 * Mark gifts as thanked. Only gifts not yet thanked are touched, so a
 * teammate's earlier mark is never overwritten; `ids` lists the gifts this call
 * changed (empty with `ok: true` means someone else already thanked them).
 * `at` is the stored timestamp read back from the database, which
 * `undoMarkThanked` needs to undo exactly this mark.
 */
export async function markThanked(donationIds: string[]): Promise<{ ok: boolean; ids: string[]; at: string | null }> {
  const ctx = await v2Org()
  if (!ctx) return { ok: false, ids: [], at: null }

  const parsed = donationIdsSchema.safeParse(donationIds)
  if (!parsed.success) return { ok: false, ids: [], at: null }
  const ids = [...new Set(parsed.data)]

  const at = new Date().toISOString()
  const { data, error } = await ctx.admin
    .from("donations")
    .update({ acknowledgment_sent_at: at, acknowledgment_sent_by: null })
    .eq("org_id", ctx.orgId)
    .in("id", ids)
    .is("acknowledgment_sent_at", null)
    .select("id, acknowledgment_sent_at")
  if (error) {
    console.error("[home-v2] mark thanked failed", error.message)
    return { ok: false, ids: [], at: null }
  }

  const rows = data ?? []
  revalidatePath("/dashboard/donations")
  if (rows.length === 0) return { ok: true, ids: [], at: null }
  return { ok: true, ids: rows.map((r) => r.id), at: rows[0].acknowledgment_sent_at ?? at }
}

/**
 * Undo a mark made by `markThanked` in the last ten minutes. Clears only gifts
 * whose stored timestamp equals `at` exactly, so it can never remove a
 * teammate's mark or older acknowledgment history.
 */
export async function undoMarkThanked(input: { donationIds: string[]; at: string }): Promise<{ ok: boolean; count: number }> {
  const ctx = await v2Org()
  if (!ctx) return { ok: false, count: 0 }

  const parsed = undoSchema.safeParse(input)
  if (!parsed.success) return { ok: false, count: 0 }
  const ids = [...new Set(parsed.data.donationIds)]
  const markedAt = Date.parse(parsed.data.at)
  const age = Date.now() - markedAt
  if (!Number.isFinite(markedAt) || age < -60_000 || age > UNDO_WINDOW_MS) return { ok: false, count: 0 }

  // Compared as timestamptz in Postgres, so the "+00:00" form read back by
  // markThanked and the "Z" form of the same instant both match.
  const { data, error } = await ctx.admin
    .from("donations")
    .update({ acknowledgment_sent_at: null, acknowledgment_sent_by: null })
    .eq("org_id", ctx.orgId)
    .in("id", ids)
    .eq("acknowledgment_sent_at", parsed.data.at)
    .select("id")
  if (error) {
    console.error("[home-v2] undo thanked failed", error.message)
    return { ok: false, count: 0 }
  }

  revalidatePath("/dashboard/donations")
  return { ok: true, count: (data ?? []).length }
}

/**
 * Set a follow-up task done or not done. Not a toggle: it changes the task only
 * when it is in the opposite state, so a double click or a teammate's change is
 * never flipped back. `changed` says whether a row was updated.
 */
export async function setTaskDone(input: { taskId: string; done: boolean }): Promise<{ ok: boolean; changed: boolean }> {
  const ctx = await v2Org()
  if (!ctx) return { ok: false, changed: false }

  const parsed = taskDoneSchema.safeParse(input)
  if (!parsed.success) return { ok: false, changed: false }
  const { taskId, done } = parsed.data

  const { data, error } = await ctx.admin
    .from("interactions")
    .update({ status: done ? "completed" : "pending" })
    .eq("id", taskId)
    .eq("org_id", ctx.orgId)
    .eq("type", "task")
    .eq("status", done ? "pending" : "completed")
    .select("id")
  if (error) {
    console.error("[home-v2] set task done failed", error.message)
    return { ok: false, changed: false }
  }

  const changed = (data ?? []).length > 0
  if (changed) revalidatePath("/dashboard")
  return { ok: true, changed }
}
