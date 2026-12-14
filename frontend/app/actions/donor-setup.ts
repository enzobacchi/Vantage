"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import {
  createCustomFieldDefinition,
  deleteCustomFieldDefinition,
  updateCustomFieldDefinition,
} from "@/app/actions/custom-fields"
import { logAuditEvent } from "@/lib/audit"
import { getSessionContext } from "@/lib/auth"
import {
  canManageSetup,
  choicesProblem,
  cleanFieldLabel,
  cleanTagName,
  FIELD_TYPES,
  MAX_FIELDS,
  parseChoices,
  setupAudit,
  tagNameTaken,
  type DonorSetup,
} from "@/lib/donor-setup/rules"
import {
  deleteTag,
  findField,
  insertTag,
  loadManagedFields,
  loadManagedTags,
  loadTagNames,
  mergeTags,
  renameTag,
  TagSetupMissing,
} from "@/lib/donor-setup/service"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * "Fields and tags" on the v2 Donors screen. The organisation, user and role
 * always come from the session, never from the browser. Reading and adding a
 * tag are open to the whole team; renaming, merging and deleting a tag and
 * every change to a field are for owners and admins, checked here on every
 * call (the field actions underneath check again). Every write is pinned to
 * the session's organisation, is written to the activity log, and never throws
 * to the browser.
 */

const LOG = "[donor-setup-v2]"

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
    canManage: canManageSetup(session.role),
    admin: createAdminClient(),
  }
}

const idSchema = z.string().uuid()

/** Screens that read tags or field definitions on the server. */
function refresh(): void {
  revalidatePath("/dashboard")
  revalidatePath("/settings")
}

export type DonorSetupV2Result = { ok: true; data: DonorSetup } | { ok: false; reason: Refusal | "error" }

export async function getDonorSetupV2(): Promise<DonorSetupV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const [tags, fields] = await Promise.all([
      loadManagedTags(ctx.admin, ctx.orgId),
      loadManagedFields(ctx.admin, ctx.orgId),
    ])
    return { ok: true, data: { tags, fields, canManage: ctx.canManage } }
  } catch (e) {
    console.error(`${LOG} load failed`, e)
    return { ok: false, reason: "error" }
  }
}

export type SetupChangeV2Result =
  | { ok: true }
  | {
      ok: false
      reason: Refusal | "forbidden" | "invalid" | "exists" | "not_found" | "full" | "not_set_up" | "error"
    }

// ── Tags ────────────────────────────────────────────────────────────────────

/** A new tag. Any team member may, as from a person's profile. */
export async function addTagV2(input: { name: string }): Promise<SetupChangeV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    const name = cleanTagName(input?.name)
    if (name === null) return { ok: false, reason: "invalid" }
    if (tagNameTaken(await loadTagNames(ctx.admin, ctx.orgId), name)) return { ok: false, reason: "exists" }
    const made = await insertTag(ctx.admin, ctx.orgId, name)
    if (made === "exists") return { ok: false, reason: "exists" }
    refresh()
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} add tag failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function renameTagV2(input: { id: string; name: string }): Promise<SetupChangeV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    const name = cleanTagName(input?.name)
    if (!id.success || name === null) return { ok: false, reason: "invalid" }

    const tags = await loadTagNames(ctx.admin, ctx.orgId)
    const tag = tags.find((t) => t.id === id.data)
    if (!tag) return { ok: false, reason: "not_found" }
    if (tag.name === name) return { ok: true }
    if (tagNameTaken(tags, name, tag.id)) return { ok: false, reason: "exists" }

    const outcome = await renameTag(ctx.admin, ctx.orgId, tag.id, name)
    if (outcome !== "ok") return { ok: false, reason: outcome }

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "tag.renamed",
      entityType: "tag",
      entityId: tag.id,
      summary: setupAudit.tagRenamed(tag.name, name),
      details: { from: tag.name, to: name },
    })
    refresh()
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} rename tag failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function mergeTagsV2(input: { fromId: string; intoId: string }): Promise<SetupChangeV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const from = idSchema.safeParse(input?.fromId)
    const into = idSchema.safeParse(input?.intoId)
    if (!from.success || !into.success || from.data === into.data) return { ok: false, reason: "invalid" }

    // Names for the activity log, read before the merge removes one.
    const tags = await loadTagNames(ctx.admin, ctx.orgId)
    const fromTag = tags.find((t) => t.id === from.data)
    const intoTag = tags.find((t) => t.id === into.data)
    if (!fromTag || !intoTag) return { ok: false, reason: "not_found" }

    const merged = await mergeTags(ctx.admin, ctx.orgId, fromTag.id, intoTag.id)
    if (!merged.ok) return { ok: false, reason: merged.reason }

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "tag.merged",
      entityType: "tag",
      entityId: intoTag.id,
      summary: setupAudit.tagMerged(fromTag.name, intoTag.name, merged.people),
      details: { from: fromTag.name, into: intoTag.name, people: merged.people },
    })
    refresh()
    return { ok: true }
  } catch (e) {
    if (e instanceof TagSetupMissing) return { ok: false, reason: "not_set_up" }
    console.error(`${LOG} merge tags failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function deleteTagV2(input: { id: string }): Promise<SetupChangeV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "invalid" }

    // With its count, for the activity log.
    const tag = (await loadManagedTags(ctx.admin, ctx.orgId)).find((t) => t.id === id.data)
    if (!tag) return { ok: false, reason: "not_found" }
    const deleted = await deleteTag(ctx.admin, ctx.orgId, tag.id)
    if (!deleted) return { ok: false, reason: "not_found" }

    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "tag.deleted",
      entityType: "tag",
      entityId: tag.id,
      summary: setupAudit.tagDeleted(tag.name, tag.people),
      details: { name: tag.name, people: tag.people, reports: tag.reports, drafts: tag.drafts },
    })
    refresh()
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} delete tag failed`, e)
    return { ok: false, reason: "error" }
  }
}

// ── Fields ──────────────────────────────────────────────────────────────────

/** The existing field actions throw sentences; this turns the ones a person can cause into reasons. */
function fieldFailure(e: unknown): SetupChangeV2Result {
  const message = e instanceof Error ? e.message : ""
  if (message === "Unauthorized") return { ok: false, reason: "unauthorized" }
  if (message.startsWith("Only owners and admins")) return { ok: false, reason: "forbidden" }
  if (message.includes("already exists")) return { ok: false, reason: "exists" }
  if (message.startsWith("You can define up to")) return { ok: false, reason: "full" }
  if (message.startsWith("Label") || message.startsWith("Select fields") || message === "Invalid field type") {
    return { ok: false, reason: "invalid" }
  }
  console.error(`${LOG} field change failed`, e)
  return { ok: false, reason: "error" }
}

const fieldTypeSchema = z.enum(["text", "number", "date", "select"])

export async function addFieldV2(input: {
  label: string
  type: (typeof FIELD_TYPES)[number]
  choices?: string
}): Promise<SetupChangeV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const label = cleanFieldLabel(input?.label)
    const type = fieldTypeSchema.safeParse(input?.type)
    if (label === null || !type.success) return { ok: false, reason: "invalid" }
    const options = type.data === "select" ? parseChoices(typeof input?.choices === "string" ? input.choices : "") : []
    if (type.data === "select" && choicesProblem(options) !== null) return { ok: false, reason: "invalid" }

    const existing = await loadManagedFields(ctx.admin, ctx.orgId)
    if (existing.length >= MAX_FIELDS) return { ok: false, reason: "full" }
    if (existing.some((f) => f.label.trim().toLowerCase() === label.toLowerCase())) return { ok: false, reason: "exists" }

    let made: { id: string }
    try {
      made = await createCustomFieldDefinition({ label, field_type: type.data, options })
    } catch (e) {
      return fieldFailure(e)
    }
    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "custom_field.added",
      entityType: "custom_field",
      entityId: made.id,
      summary: setupAudit.fieldAdded(label),
      details: { type: type.data },
    })
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} add field failed`, e)
    return { ok: false, reason: "error" }
  }
}

/** The label, and for "A choice of" the choices. The type never changes. */
export async function updateFieldV2(input: { id: string; label: string; choices?: string }): Promise<SetupChangeV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    const label = cleanFieldLabel(input?.label)
    if (!id.success || label === null) return { ok: false, reason: "invalid" }

    const fields = await loadManagedFields(ctx.admin, ctx.orgId)
    const field = fields.find((f) => f.id === id.data)
    if (!field) return { ok: false, reason: "not_found" }
    if (fields.some((f) => f.id !== field.id && f.label.trim().toLowerCase() === label.toLowerCase())) {
      return { ok: false, reason: "exists" }
    }
    const options = field.type === "select" ? parseChoices(typeof input?.choices === "string" ? input.choices : "") : null
    if (options !== null && choicesProblem(options) !== null) return { ok: false, reason: "invalid" }

    try {
      await updateCustomFieldDefinition(field.id, options === null ? { label } : { label, options })
    } catch (e) {
      return fieldFailure(e)
    }
    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "custom_field.changed",
      entityType: "custom_field",
      entityId: field.id,
      summary: setupAudit.fieldChanged(label),
    })
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} update field failed`, e)
    return { ok: false, reason: "error" }
  }
}

export async function deleteFieldV2(input: { id: string }): Promise<SetupChangeV2Result> {
  try {
    const ctx = await context()
    if (!ctx.ok) return ctx
    if (!ctx.canManage) return { ok: false, reason: "forbidden" }
    const id = idSchema.safeParse(input?.id)
    if (!id.success) return { ok: false, reason: "invalid" }
    const field = await findField(ctx.admin, ctx.orgId, id.data)
    if (!field) return { ok: false, reason: "not_found" }
    try {
      await deleteCustomFieldDefinition(field.id)
    } catch (e) {
      return fieldFailure(e)
    }
    await logAuditEvent({
      orgId: ctx.orgId,
      userId: ctx.userId,
      action: "custom_field.deleted",
      entityType: "custom_field",
      entityId: field.id,
      summary: setupAudit.fieldDeleted(field.label),
    })
    return { ok: true }
  } catch (e) {
    console.error(`${LOG} delete field failed`, e)
    return { ok: false, reason: "error" }
  }
}
