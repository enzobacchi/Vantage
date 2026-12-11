"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { logAuditEvent } from "@/lib/audit"
import { getSessionContext } from "@/lib/auth"
import {
  auditLine,
  canManageOptions,
  cleanOptionName,
  qbNameAfterRename,
  type ManagedOptions,
} from "@/lib/giving/options"
import {
  countGiftsUsing,
  deleteManagedOption,
  findManagedOption,
  loadManagedOptions,
  renameManagedOption,
  OptionSetupMissing,
  reorderManagedOptions,
} from "@/lib/giving/options-service"
import { loadOrgBasics } from "@/lib/giving/service"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * "Funds and categories" on the v2 Giving screen. The organisation, user and
 * role always come from the session, never from the browser. Reading is open
 * to the whole team; renaming, reordering and deleting is for owners and
 * admins, checked here on every call. Adding a label stays `addGivingOptionV2`
 * in app/actions/giving.ts, open to any member. Every write is pinned to the
 * label's id, the session's organisation and its kind (a campaign is never
 * touched here), is written to the activity log, and never throws to the browser.
 */

const LOG = "[giving-options-v2]"

type Admin = ReturnType<typeof createAdminClient>
type Refusal = "unauthorized" | "disabled"

async function context(): Promise<
  { ok: true; orgId: string; userId: string; canManage: boolean; admin: Admin } | { ok: false; reason: Refusal }
> {
  const session = await getSessionContext({ createOrg: false })
  if (!session) return { ok: false, reason: "unauthorized" }
  if (!session.features.experience_v2) return { ok: false, reason: "disabled" }
  return {
    ok: true,
    orgId: session.orgId,
    userId: session.userId,
    canManage: canManageOptions(session.role),
    admin: createAdminClient(),
  }
}

const idSchema = z.string().uuid()

/** Pickers elsewhere read these lists on the server. */
function refresh(): void {
  revalidatePath("/settings")
  revalidatePath("/dashboard/donations/entry")
}

export type GivingOptionsV2Result = { ok: true; data: ManagedOptions } | { ok: false; reason: Refusal | "error" }

export async function getGivingOptionsV2(): Promise<GivingOptionsV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const [lists, basics] = await Promise.all([
      loadManagedOptions(ctx.admin, ctx.orgId),
      loadOrgBasics(ctx.admin, ctx.orgId).catch(() => null),
    ])
    return {
      ok: true,
      data: { ...lists, canManage: ctx.canManage, quickBooksConnected: basics?.quickBooksConnected ?? false },
    }
  } catch (e) {
    console.error(`${LOG} load failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type ChangeOptionV2Result =
  | { ok: true }
  | { ok: false; reason: Refusal | "forbidden" | "invalid" | "exists" | "not_found" | "stale" | "not_set_up" | "error" }

export async function renameGivingOptionV2(input: { id: string; name: string }): Promise<ChangeOptionV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    const name = cleanOptionName(input?.name)
    if (!id.success || name === null) return { ok: false, reason: "invalid" }

    const option = await findManagedOption(ctx.admin, ctx.orgId, id.data)
    if (!option) return { ok: false, reason: "not_found" }
    if (option.name === name) return { ok: true }

    const qbName = qbNameAfterRename({ kind: option.kind, qbName: option.qbName, oldName: option.name, newName: name })
    const outcome = await renameManagedOption(ctx.admin, ctx.orgId, option, name, qbName)
    if (outcome !== "ok") return { ok: false, reason: outcome }

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: `${option.kind}.renamed`,
      entityType: option.kind,
      entityId: option.id,
      summary: auditLine.renamed(option.kind, option.name, name),
      details: { from: option.name, to: name },
    })
    refresh()
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} rename failed`, e)
    return { ok: false, reason: "error" }
  }
}

const orderSchema = z.object({
  kind: z.enum(["fund", "category"]),
  ids: z.array(z.string().uuid()).min(1).max(500),
})

/** Saves the whole order of one list. "stale" means the list changed meanwhile: reload and try again. */
export async function reorderGivingOptionsV2(input: {
  kind: "fund" | "category"
  ids: string[]
}): Promise<ChangeOptionV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const parsed = orderSchema.safeParse(input)
    if (!parsed.success || new Set(parsed.data.ids).size !== parsed.data.ids.length) {
      return { ok: false, reason: "invalid" }
    }

    const outcome = await reorderManagedOptions(ctx.admin, ctx.orgId, parsed.data.kind, parsed.data.ids)
    if (outcome === "stale") return { ok: false, reason: "stale" }

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: `${parsed.data.kind}.reordered`,
      entityType: parsed.data.kind,
      summary: auditLine.reordered(parsed.data.kind),
    })
    refresh()
    return { ok: true }
  } catch (e) {
    if (e instanceof OptionSetupMissing) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} reorder failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function deleteGivingOptionV2(input: { id: string }): Promise<ChangeOptionV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "invalid" }

    const option = await findManagedOption(ctx.admin, ctx.orgId, id.data)
    if (!option) return { ok: false, reason: "not_found" }
    const gifts = await countGiftsUsing(ctx.admin, ctx.orgId, option)

    const deleted = await deleteManagedOption(ctx.admin, ctx.orgId, option)
    if (!deleted) return { ok: false, reason: "not_found" }

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: `${option.kind}.deleted`,
      entityType: option.kind,
      entityId: option.id,
      summary: auditLine.deleted(option.kind, option.name, gifts),
      details: { name: option.name, gifts },
    })
    refresh()
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} delete failed`, e)
    return { ok: false, reason: "error" }
  }
}
