"use server"

import { getSessionContext } from "@/lib/auth"
import type { RestoredMessage } from "@/lib/scout/conversations"
import {
  clearConversations,
  listConversations,
  loadConversation,
  loadDonorName,
  type ConversationSummary,
} from "@/lib/scout/service"
import { isUuid } from "@/lib/scout/view"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Scout's panel in Experience v2. The organisation and user always come from
 * the session; the browser sends only a conversation or donor id, checked as a
 * UUID and looked up together with the session's organisation (and, for a
 * conversation, the session's user: nobody reads anyone else's). Each entry
 * point refuses unless `experience_v2` is on and never throws to the browser.
 * Questions themselves go through `/api/chat`.
 */

type Refusal = { ok: false; reason: "unauthorized" | "disabled" | "invalid" | "not_found" | "error" }

async function v2Context() {
  const org = await getSessionContext()
  if (!org) return { ok: false as const, reason: "unauthorized" as const }
  if (!org.features.experience_v2) return { ok: false as const, reason: "disabled" as const }
  return { ok: true as const, owner: { orgId: org.orgId, userId: org.userId }, admin: createAdminClient() }
}

/** The last few conversations, newest first, for the "Earlier" menu. */
export async function getScoutConversationsV2(): Promise<{ ok: true; conversations: ConversationSummary[] } | Refusal> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const conversations = await listConversations(ctx.admin, ctx.owner)
    return conversations ? { ok: true, conversations } : { ok: false, reason: "error" }
  } catch (e) {
    console.error("[scout] list:", e instanceof Error ? e.message : e)
    return { ok: false, reason: "error" }
  }
}

/** One earlier conversation, with its cards. */
export async function getScoutConversationV2(
  id: unknown
): Promise<{ ok: true; id: string; updatedAt: string; messages: RestoredMessage[] } | Refusal> {
  try {
    if (!isUuid(id)) return { ok: false, reason: "invalid" }
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const found = await loadConversation(ctx.admin, ctx.owner, id.toLowerCase())
    if (found === "error") return { ok: false, reason: "error" }
    if (!found) return { ok: false, reason: "not_found" }
    return { ok: true, id: id.toLowerCase(), updatedAt: found.updatedAt, messages: found.messages }
  } catch (e) {
    console.error("[scout] open:", e instanceof Error ? e.message : e)
    return { ok: false, reason: "error" }
  }
}

/** Removes all of this person's earlier conversations. */
export async function clearScoutConversationsV2(): Promise<{ ok: true } | Refusal> {
  try {
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    return (await clearConversations(ctx.admin, ctx.owner)) ? { ok: true } : { ok: false, reason: "error" }
  } catch (e) {
    console.error("[scout] clear:", e instanceof Error ? e.message : e)
    return { ok: false, reason: "error" }
  }
}

/** The name of the donor whose profile is open, for the panel's "Looking at" line. */
export async function getScoutPersonV2(donorId: unknown): Promise<{ ok: true; name: string } | Refusal> {
  try {
    if (!isUuid(donorId)) return { ok: false, reason: "invalid" }
    const ctx = await v2Context()
    if (!ctx.ok) return ctx
    const name = await loadDonorName(ctx.admin, ctx.owner.orgId, donorId.toLowerCase())
    return name ? { ok: true, name } : { ok: false, reason: "not_found" }
  } catch (e) {
    console.error("[scout] person:", e instanceof Error ? e.message : e)
    return { ok: false, reason: "error" }
  }
}
