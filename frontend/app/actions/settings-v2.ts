"use server"

import { z } from "zod"

import { getApiAccess } from "@/app/actions/api-keys"
import { getSessionContext } from "@/lib/auth"
import { listOrgMembersOrThrow } from "@/lib/org-assignees"
import { writeOrganization } from "@/lib/organization-write"
import {
  ACTIVITY_GROUPS,
  ACTIVITY_PAGE_SIZE,
  activitySentence,
  groupTypes,
  groupsWritten,
  isActivityGroup,
  type ActivityGroupId,
} from "@/lib/settings-v2/activity"
import { isManager, roleOf, type SettingsRole } from "@/lib/settings-v2/nav"
import { einProblem, orgNameProblem, TAX_WORDING_MAX } from "@/lib/settings-v2/words"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * v2 Settings (release 3a): the loaders for Team, API keys and the Activity log, and the
 * Organisation save. Each takes the organisation from the session only, refuses unless
 * `experience_v2` is on, and returns plain results (Next hides thrown messages in production).
 * The writes the pages make otherwise are today's actions (`app/actions/team.ts`,
 * `api-keys.ts`, `notifications.ts`, `settings.ts`), which check roles on the server.
 */

type Fail = { ok: false; reason: "unauthorized" | "disabled" | "forbidden" | "failed" }

async function v2Session(): Promise<
  { ok: true; orgId: string; userId: string; role: SettingsRole } | Fail
> {
  const ctx = await getSessionContext({ createOrg: false })
  if (!ctx) return { ok: false, reason: "unauthorized" }
  if (!ctx.features.experience_v2) return { ok: false, reason: "disabled" }
  return { ok: true, orgId: ctx.orgId, userId: ctx.userId, role: roleOf(ctx.role) }
}

// ── Organisation ─────────────────────────────────────────────────────────────

const orgSchema = z.object({
  name: z.string().max(500).optional(),
  tax_id: z.string().max(100).optional(),
  legal_501c3_wording: z.string().max(5000).optional(),
  fiscal_year_start_month: z.number().int().min(1).max(12).optional(),
  // Empty removes the logo; otherwise only a web address (Undo puts back the one that was there).
  logo_url: z
    .string()
    .max(2048)
    .refine((v) => v === "" || /^https:\/\//.test(v) || /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(v))
    .optional(),
})

export async function saveOrganizationV2(
  input: unknown
): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await v2Session()
  if (!session.ok) return { ok: false, error: "You can't change these." }
  if (session.role !== "owner") return { ok: false, error: "Only owners can change these." }
  const parsed = orgSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "Couldn't save that. Try again." }
  const form = parsed.data
  if (form.name !== undefined) {
    const problem = orgNameProblem(form.name)
    if (problem) return { ok: false, error: problem }
  }
  if (form.tax_id !== undefined) {
    const problem = einProblem(form.tax_id)
    if (problem) return { ok: false, error: problem }
  }
  if (form.legal_501c3_wording !== undefined && form.legal_501c3_wording.trim().length > TAX_WORDING_MAX) {
    return { ok: false, error: `Keep the wording under ${TAX_WORDING_MAX} characters.` }
  }
  const error = await writeOrganization(session.orgId, form)
  if (error) {
    console.error("[settings-v2] organisation save failed", error)
    return { ok: false, error: "Couldn't save that. Try again." }
  }
  return { ok: true }
}

// ── Team ─────────────────────────────────────────────────────────────────────

export type TeamMemberV2 = {
  id: string
  userId: string
  name: string
  email: string
  role: SettingsRole
  joinedAt: string
}

export type TeamInviteV2 = { id: string; email: string; role: SettingsRole; createdAt: string; expiresAt: string }

export type TeamV2 =
  | { ok: true; me: { userId: string; role: SettingsRole }; members: TeamMemberV2[]; invites: TeamInviteV2[] }
  | Fail

/** Everyone in the organisation, oldest first, and (for owners and admins) invites still open. */
export async function getTeamV2(): Promise<TeamV2> {
  const session = await v2Session()
  if (!session.ok) return session
  try {
    const admin = createAdminClient()
    const [members, invites] = await Promise.all([
      listOrgMembersOrThrow(session.orgId),
      isManager(session.role)
        ? admin
            .from("invitations")
            .select("id, email, role, expires_at, created_at")
            .eq("organization_id", session.orgId)
            .gt("expires_at", new Date().toISOString())
            .order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ])
    if (invites.error) throw invites.error
    return {
      ok: true,
      me: { userId: session.userId, role: session.role },
      members: members
        .map((m) => ({
          id: m.id,
          userId: m.user_id,
          name: m.name,
          email: m.email,
          role: roleOf(m.role),
          joinedAt: m.created_at,
        }))
        .sort((a, b) => a.joinedAt.localeCompare(b.joinedAt)),
      invites: ((invites.data ?? []) as { id: string; email: string; role: string; expires_at: string; created_at: string }[]).map(
        (i) => ({ id: i.id, email: i.email, role: roleOf(i.role), createdAt: i.created_at, expiresAt: i.expires_at })
      ),
    }
  } catch (error) {
    console.error("[settings-v2] team read failed", error)
    return { ok: false, reason: "failed" }
  }
}

// ── API keys ─────────────────────────────────────────────────────────────────

export type ApiKeyV2 = {
  id: string
  name: string
  prefix: string
  createdAt: string
  createdByName: string | null
  lastUsedAt: string | null
}

export type ApiKeysV2 = { ok: true; access: boolean; keys: ApiKeyV2[] } | Fail

/** Owners and admins only: the plan's API access and the organisation's keys still working. */
export async function getApiKeysV2(): Promise<ApiKeysV2> {
  const session = await v2Session()
  if (!session.ok) return session
  if (!isManager(session.role)) return { ok: false, reason: "forbidden" }
  try {
    const admin = createAdminClient()
    const [access, keys, members] = await Promise.all([
      getApiAccess(),
      admin
        .from("api_keys")
        .select("id, name, key_prefix, created_at, created_by, last_used_at")
        .eq("org_id", session.orgId)
        .is("revoked_at", null)
        .order("created_at", { ascending: false }),
      listOrgMembersOrThrow(session.orgId),
    ])
    if (keys.error) throw keys.error
    const names = new Map(members.map((m) => [m.user_id, m.name]))
    const rows = (keys.data ?? []) as {
      id: string
      name: string
      key_prefix: string
      created_at: string
      created_by: string | null
      last_used_at: string | null
    }[]
    return {
      ok: true,
      access,
      keys: rows.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.key_prefix,
        createdAt: k.created_at,
        createdByName: (k.created_by && names.get(k.created_by)) || null,
        lastUsedAt: k.last_used_at,
      })),
    }
  } catch (error) {
    console.error("[settings-v2] api keys read failed", error)
    return { ok: false, reason: "failed" }
  }
}

// ── Activity log ─────────────────────────────────────────────────────────────

export type ActivityRowV2 = {
  id: string
  at: string
  /** The teammate's name; null when they have since left the organisation. */
  who: string | null
  sentence: string
}

export type ActivityV2 =
  | {
      ok: true
      scope: "everyone" | "own"
      groups: { id: ActivityGroupId; label: string }[]
      rows: ActivityRowV2[]
      total: number
      page: number
    }
  | Fail

const activitySchema = z.object({
  page: z.number().int().min(0).max(100_000),
  group: z.string().nullable(),
})

/**
 * One page of the activity log, newest first. Owners and admins see everyone's changes; a member
 * sees their own (as `getAuditLogs` does). `groups` lists only the kinds written to this log.
 */
export async function getActivityV2(input: { page: number; group: string | null }): Promise<ActivityV2> {
  const session = await v2Session()
  if (!session.ok) return session
  const parsed = activitySchema.safeParse(input)
  if (!parsed.success) return { ok: false, reason: "failed" }
  const { page } = parsed.data
  const group = isActivityGroup(parsed.data.group) ? parsed.data.group : null
  const own = !isManager(session.role)
  try {
    const admin = createAdminClient()
    const pageOf = (n: number) => {
      let q = admin
        .from("audit_logs")
        .select("id, user_id, action, entity_type, summary, created_at", { count: "exact" })
        .eq("org_id", session.orgId)
        .order("created_at", { ascending: false })
        .range(n * ACTIVITY_PAGE_SIZE, n * ACTIVITY_PAGE_SIZE + ACTIVITY_PAGE_SIZE - 1)
      if (own) q = q.eq("user_id", session.userId)
      if (group) q = q.in("entity_type", [...groupTypes(group)])
      return q
    }

    // Which groups have anything in them: one small existence check per group, same scope.
    const groupChecks = ACTIVITY_GROUPS.map((g) => {
      let q = admin
        .from("audit_logs")
        .select("id", { head: true, count: "exact" })
        .eq("org_id", session.orgId)
        .in("entity_type", [...g.types])
        .limit(1)
      if (own) q = q.eq("user_id", session.userId)
      return q
    })

    const [firstTry, members, ...checks] = await Promise.all([pageOf(page), listOrgMembersOrThrow(session.orgId), ...groupChecks])
    // A page past the end (the log shrank, or a hand-made request) starts again at the first page.
    let shown = page
    let rowsResult = firstTry
    if (rowsResult.error?.code === "PGRST103" && page > 0) {
      shown = 0
      rowsResult = await pageOf(0)
    }
    if (rowsResult.error) throw rowsResult.error
    const written = ACTIVITY_GROUPS.flatMap((g, i) => ((checks[i]?.count ?? 0) > 0 ? [...g.types] : []))
    const available = new Set(groupsWritten(written))
    const names = new Map(members.map((m) => [m.user_id, m.name]))
    const rows = (rowsResult.data ?? []) as {
      id: string
      user_id: string
      action: string
      entity_type: string
      summary: string | null
      created_at: string
    }[]
    return {
      ok: true,
      scope: own ? "own" : "everyone",
      groups: ACTIVITY_GROUPS.filter((g) => available.has(g.id)).map((g) => ({ id: g.id, label: g.label })),
      rows: rows.map((r) => ({
        id: r.id,
        at: r.created_at,
        who: names.get(r.user_id) ?? null,
        sentence: activitySentence(r),
      })),
      total: rowsResult.count ?? 0,
      page: shown,
    }
  } catch (error) {
    console.error("[settings-v2] activity read failed", error)
    return { ok: false, reason: "failed" }
  }
}
