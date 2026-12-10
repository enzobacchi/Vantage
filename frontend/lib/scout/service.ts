import type { createAdminClient } from "@/lib/supabase/admin"
import type { Json } from "@/types/database"

import {
  conversationsToRemove,
  fitToStore,
  KEEP_CONVERSATIONS,
  restoreMessages,
  textOf,
  titleOf,
  type RestoredMessage,
  type StoredPart,
} from "./conversations"

/**
 * Scout's conversations in the app (`chat_conversations`, `chat_messages`).
 * The admin client skips row-level security, so every function here takes the
 * session's organisation and user and filters by both. `chat_messages` has no
 * organisation column: a conversation's ownership is always checked first.
 */

type Admin = ReturnType<typeof createAdminClient>
type Owner = { orgId: string; userId: string }

const LOG = "[scout]"

export type ConversationSummary = { id: string; title: string; updatedAt: string }

/** Removes this person's conversations past the newest five or older than thirty days. */
/** How long a conversation with no messages yet is left alone (its first answer may still be arriving). */
const EMPTY_KEEP_MS = 10 * 60_000

async function prune(admin: Admin, owner: Owner): Promise<void> {
  const { data, error } = await admin
    .from("chat_conversations")
    .select("id,updated_at,chat_messages(id)")
    .eq("organization_id", owner.orgId)
    .eq("user_id", owner.userId)
    .order("updated_at", { ascending: false })
    .limit(200)
    .limit(1, { referencedTable: "chat_messages" })
  if (error || !data) return
  // A conversation whose first answer never arrived holds nothing: it takes no place among the
  // five kept, and goes once it cannot still be the one being answered.
  const now = Date.now()
  const empty = data.filter((row) => row.chat_messages.length === 0)
  const stale = empty.filter((row) => now - Date.parse(row.updated_at) > EMPTY_KEEP_MS).map((row) => row.id)
  const ids = [
    ...stale,
    ...conversationsToRemove(
      data.filter((row) => row.chat_messages.length > 0).map((row) => ({ id: row.id, updatedAt: row.updated_at })),
      now
    ),
  ]
  if (!ids.length) return
  const { error: removeError } = await admin
    .from("chat_conversations")
    .delete()
    .in("id", ids)
    .eq("organization_id", owner.orgId)
    .eq("user_id", owner.userId)
  if (removeError) console.error(LOG, "prune:", removeError.message)
}

/**
 * Makes sure the conversation the browser named exists and is this person's.
 * A new id starts a conversation; an id that belongs to anyone else is refused.
 */
export async function ensureConversation(
  admin: Admin,
  owner: Owner,
  id: string,
  firstQuestion: string
): Promise<"ok" | "refused" | "error"> {
  const { data, error } = await admin
    .from("chat_conversations")
    .select("organization_id,user_id")
    .eq("id", id)
    .maybeSingle()
  if (error) {
    console.error(LOG, "ensure:", error.message)
    return "error"
  }
  if (data) return data.organization_id === owner.orgId && data.user_id === owner.userId ? "ok" : "refused"
  const { error: insertError } = await admin.from("chat_conversations").insert({
    id,
    organization_id: owner.orgId,
    user_id: owner.userId,
    title: titleOf(firstQuestion),
  })
  if (insertError) {
    // Two requests can race to start the same conversation; the loser re-reads.
    if (insertError.code !== "23505") {
      console.error(LOG, "start:", insertError.message)
      return "error"
    }
    const again = await admin.from("chat_conversations").select("organization_id,user_id").eq("id", id).maybeSingle()
    return again.data?.organization_id === owner.orgId && again.data.user_id === owner.userId ? "ok" : "refused"
  }
  await prune(admin, owner)
  return "ok"
}

/** Stores one question and Scout's answer. The conversation must already have passed `ensureConversation`. */
export async function saveExchange(
  admin: Admin,
  owner: Owner,
  conversationId: string,
  question: string,
  answer: StoredPart[],
  /** "Try again": the same question was asked again, so it replaces the attempt before it. */
  again = false
): Promise<void> {
  const now = Date.now()
  let askedBefore = false
  if (again && question.trim()) {
    const { data: last } = await admin
      .from("chat_messages")
      .select("content,created_at")
      .eq("conversation_id", conversationId)
      .eq("role", "user")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (last && last.content === question) {
      askedBefore = true
      await admin.from("chat_messages").delete().eq("conversation_id", conversationId).gt("created_at", last.created_at)
    }
  }
  const rows: { conversation_id: string; role: string; content: string; tool_calls: Json | null; created_at: string }[] = []
  if (question.trim() && !askedBefore) {
    rows.push({ conversation_id: conversationId, role: "user", content: question, tool_calls: null, created_at: new Date(now).toISOString() })
  }
  const parts = fitToStore(answer)
  if (parts.some((p) => p.type !== "step-start")) {
    rows.push({
      conversation_id: conversationId,
      role: "assistant",
      content: textOf(parts),
      tool_calls: parts as unknown as Json,
      created_at: new Date(now + 1).toISOString(),
    })
  }
  if (!rows.length) return
  const { error } = await admin.from("chat_messages").insert(rows)
  if (error) {
    console.error(LOG, "save:", error.message)
    return
  }
  const { error: touchError } = await admin
    .from("chat_conversations")
    .update({ updated_at: new Date(now + 1).toISOString() })
    .eq("id", conversationId)
    .eq("organization_id", owner.orgId)
    .eq("user_id", owner.userId)
  if (touchError) console.error(LOG, "touch:", touchError.message)
}

/** This person's most recent conversations that have at least been started. */
export async function listConversations(admin: Admin, owner: Owner): Promise<ConversationSummary[] | null> {
  await prune(admin, owner)
  const { data, error } = await admin
    .from("chat_conversations")
    .select("id,title,updated_at,chat_messages!inner(id)")
    .eq("organization_id", owner.orgId)
    .eq("user_id", owner.userId)
    .order("updated_at", { ascending: false })
    .limit(KEEP_CONVERSATIONS)
    .limit(1, { referencedTable: "chat_messages" })
  if (error) {
    console.error(LOG, "list:", error.message)
    return null
  }
  return (data ?? []).map((row) => ({ id: row.id, title: row.title, updatedAt: row.updated_at }))
}

/** One of this person's conversations, oldest message first; null when it is not theirs or is gone. */
export async function loadConversation(
  admin: Admin,
  owner: Owner,
  id: string
): Promise<{ updatedAt: string; messages: RestoredMessage[] } | null | "error"> {
  const { data: conversation, error } = await admin
    .from("chat_conversations")
    .select("id,updated_at")
    .eq("id", id)
    .eq("organization_id", owner.orgId)
    .eq("user_id", owner.userId)
    .maybeSingle()
  if (error) {
    console.error(LOG, "open:", error.message)
    return "error"
  }
  if (!conversation) return null
  // The newest 200, then put back in order: a long conversation keeps its latest part.
  const { data: rows, error: rowsError } = await admin
    .from("chat_messages")
    .select("id,role,content,tool_calls,created_at")
    .eq("conversation_id", conversation.id)
    .order("created_at", { ascending: false })
    .limit(200)
  if (rowsError) {
    console.error(LOG, "messages:", rowsError.message)
    return "error"
  }
  return { updatedAt: conversation.updated_at, messages: restoreMessages([...(rows ?? [])].reverse()) }
}

/** Removes every one of this person's conversations (their messages go with them). */
export async function clearConversations(admin: Admin, owner: Owner): Promise<boolean> {
  const { error } = await admin
    .from("chat_conversations")
    .delete()
    .eq("organization_id", owner.orgId)
    .eq("user_id", owner.userId)
  if (error) console.error(LOG, "clear:", error.message)
  return !error
}

/** A donor's name, only if the donor is in this organisation. */
export async function loadDonorName(admin: Admin, orgId: string, donorId: string): Promise<string | null> {
  const { data, error } = await admin
    .from("donors")
    .select("display_name")
    .eq("id", donorId)
    .eq("org_id", orgId)
    .maybeSingle()
  if (error) {
    console.error(LOG, "donor:", error.message)
    return null
  }
  const name = data?.display_name?.trim()
  return name ? name : null
}
