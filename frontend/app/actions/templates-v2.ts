"use server"

import { z } from "zod"

import { logAuditEvent } from "@/lib/audit"
import { getSessionContext } from "@/lib/auth"
import { createAdminClient } from "@/lib/supabase/admin"
import {
  auditLine,
  canManageTemplates,
  checkTemplate,
  templateNameTaken,
  type TemplateProblem,
  type TemplatesData,
} from "@/lib/templates/rules"
import { deleteTemplate, findTemplate, insertTemplate, listTemplates, updateTemplate } from "@/lib/templates/service"

/**
 * "Templates" on the v2 Mailings screen. The organisation, user and role
 * always come from the session, never from the browser. Reading and adding is
 * open to the whole team; editing and deleting is for owners and admins,
 * checked here on every call. Every write is pinned to the template's id and
 * the session's organisation, is written to the activity log, and never throws
 * to the browser.
 */

const LOG = "[templates-v2]"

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
    canManage: canManageTemplates(session.role),
    admin: createAdminClient(),
  }
}

const idSchema = z.string().uuid()

export type TemplatesV2Result = { ok: true; data: TemplatesData } | { ok: false; reason: Refusal | "error" }

export async function getTemplatesV2(): Promise<TemplatesV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const templates = await listTemplates(ctx.admin, ctx.orgId)
    return { ok: true, data: { templates, canManage: ctx.canManage } }
  } catch (e) {
    console.error(`${LOG} load failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type SaveTemplateV2Result =
  | { ok: true; id: string }
  | { ok: false; reason: "invalid"; problems: TemplateProblem[] }
  | { ok: false; reason: Refusal | "forbidden" | "exists" | "not_found" | "not_set_up" | "error" }

/** Adds a template (no id; any team member) or saves changes to one (owners and admins). */
export async function saveTemplateV2(input: {
  id?: string | null
  name: string
  subject: string
  body: string
}): Promise<SaveTemplateV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx

    const editing = input?.id !== undefined && input?.id !== null
    if (editing && !ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = editing ? idSchema.safeParse(input.id) : null
    if (id && !id.success) return { ok: false, reason: "not_found" }

    const checked = checkTemplate(input)
    if (!checked.ok) return { ok: false, reason: "invalid", problems: checked.problems }
    const value = checked.value

    const existing = await listTemplates(ctx.admin, ctx.orgId)
    if (templateNameTaken(existing, value.name, id?.data)) return { ok: false, reason: "exists" }

    if (id) {
      const before = await findTemplate(ctx.admin, ctx.orgId, id.data)
      if (!before) return { ok: false, reason: "not_found" }
      const saved = await updateTemplate(ctx.admin, ctx.orgId, id.data, value)
      if (!saved) return { ok: false, reason: "not_found" }
      await logAuditEvent({
        orgId: ctx.orgId,
        userId: ctx.userId,
        action: "template.changed",
        entityType: "template",
        entityId: id.data,
        summary: auditLine.changed(before.name, value.name),
        details: { from: before.name, to: value.name },
      })
      return { ok: true, id: id.data }
    }

    const made = await insertTemplate(ctx.admin, ctx.orgId, value)
    if (made.outcome === "limit") return { ok: false, reason: "not_set_up" }
    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "template.created",
      entityType: "template",
      entityId: made.id,
      summary: auditLine.created(value.name),
      details: { name: value.name },
    })
    return { ok: true, id: made.id }
  } catch (e) {
    console.error(`${LOG} save failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type DeleteTemplateV2Result =
  | { ok: true }
  | { ok: false; reason: Refusal | "forbidden" | "not_found" | "error" }

export async function deleteTemplateV2(input: { id: string }): Promise<DeleteTemplateV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "not_found" }

    const template = await findTemplate(ctx.admin, ctx.orgId, id.data)
    if (!template) return { ok: false, reason: "not_found" }
    const deleted = await deleteTemplate(ctx.admin, ctx.orgId, id.data)
    if (!deleted) return { ok: false, reason: "not_found" }

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "template.deleted",
      entityType: "template",
      entityId: id.data,
      summary: auditLine.deleted(template.name),
      details: { name: template.name },
    })
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} delete failed`, e)
    return { ok: false, reason: "error" }
  }
}
