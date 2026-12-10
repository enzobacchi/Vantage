import { anthropic } from "@ai-sdk/anthropic"
import {
  convertToModelMessages,
  stepCountIs,
  streamText,
  type UIMessage as AiUIMessage,
} from "ai"

import { NextResponse } from "next/server"

import { requireUserOrg } from "@/lib/auth"
import { isFeatureEnabled } from "@/lib/org-features"
import {
  ChatPIIRedactor,
  redactReplayedText,
  redactPIIPatterns,
  registerReplayedToolOutputs,
} from "@/lib/chat/pii-redactor"
import { openConfirmGate } from "@/lib/chat/confirm-gate"
import { buildSystemPrompt } from "@/lib/chat/system-prompt"
import { buildTools } from "@/lib/chat/tools"
import { readJsonObject } from "@/lib/http"
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"
import { loadDonorPiiIndex } from "@/lib/chat/donor-pii-index"
import { storedPartsOf } from "@/lib/scout/conversations"
import { ensureConversation, loadDonorName, saveExchange } from "@/lib/scout/service"
import { isUuid, parseScoutView, viewPrompt } from "@/lib/scout/view"
import { getUsage, incrementUsage, isLimitExceeded } from "@/lib/subscription"

export const runtime = "nodejs"
export const maxDuration = 60

type UITextPart = { type: "text"; text: string }
type UIMessage = {
  role: string
  content?: string
  parts?: Array<UITextPart | { type: string }>
}

/**
 * Extract plain text from a UI message (string `content` or text parts).
 */
function extractText(m: UIMessage): string {
  if (typeof m.content === "string") return m.content
  if (!Array.isArray(m.parts)) return ""
  return m.parts
    .filter((p): p is UITextPart => p.type === "text")
    .map((p) => p.text)
    .join("")
}

/**
 * Replace every text part of a UI message with the redacted version.
 * Mutates `m` in place.
 */
function replaceText(m: UIMessage, redacted: string): void {
  if (typeof m.content === "string") {
    m.content = redacted
    return
  }
  if (!Array.isArray(m.parts)) return
  let first = true
  m.parts = m.parts.map((p) => {
    if (p.type !== "text") return p
    if (first) {
      first = false
      return { ...(p as UITextPart), text: redacted }
    }
    // Collapse subsequent text parts — the redacted version already
    // represents the concatenation of all original text parts.
    return { ...(p as UITextPart), text: "" }
  })
}

export async function POST(request: Request) {
  const auth = await requireUserOrg()
  if (!auth.ok) return auth.response

  // Rate limit: 30 chat messages per org per minute
  const rl = await checkRateLimit(`chat:${auth.orgId}`, 30, 60_000)
  if (rl.limited) return rateLimitResponse(rl.retryAfterMs)

  // Monthly per-plan chat cap (stacked on top of the minute-rate limit).
  // Trial/Starter = 300/mo, Growth = 1,500/mo, Pro = 3,000/mo, Enterprise = unlimited (lib/subscription.ts).
  if (await isLimitExceeded(auth.orgId, "chat_messages")) {
    const usage = await getUsage(auth.orgId, "chat_messages")
    return NextResponse.json(
      {
        error: "chat_cap_reached",
        message: `You've used all ${usage.limit} AI chat messages for this month. Upgrade your plan for more.`,
        used: usage.used,
        limit: usage.limit,
        resetsAt: usage.resetsAt,
        upgradeUrl: "/settings?tab=billing",
      },
      { status: 429 }
    )
  }

  const parsed = await readJsonObject(request)
  if (!parsed.ok) return parsed.response
  const messages = (parsed.body as { messages?: UIMessage[] }).messages
  // The browser's IANA zone, so "today" and "Friday" mean the user's dates.
  const rawTimeZone = (parsed.body as { timeZone?: unknown }).timeZone
  const timeZone = typeof rawTimeZone === "string" && rawTimeZone.length <= 64 ? rawTimeZone : undefined
  // Scout's panel in the app (Experience v2) names the conversation it is in and
  // where the user is. The phone app and the v1 window send neither.
  const rawConversationId = (parsed.body as { conversationId?: unknown }).conversationId
  const conversationId = isUuid(rawConversationId) ? rawConversationId.toLowerCase() : null
  // "Try again" re-sends the last question; it is stored once.
  const askedAgain = (parsed.body as { trigger?: unknown }).trigger === "regenerate-message"
  const view = parseScoutView((parsed.body as { view?: unknown }).view)
  if (!Array.isArray(messages)) {
    return NextResponse.json(
      { error: "messages must be an array" },
      { status: 400 }
    )
  }

  const supabase = createAdminClient()
  const redactor = new ChatPIIRedactor()

  // Seed the redactor from the org's donor index so user messages and tool
  // results share a consistent placeholder map, and so the outbound stream
  // transform can unredact any name the model types back verbatim.
  // Fail closed: with a missing or partial list, donor names would reach the model.
  try {
    redactor.seedFromDonors(await loadDonorPiiIndex(supabase, auth.orgId))
  } catch (e) {
    console.error("[chat] Failed to load donor index:", e instanceof Error ? e.message : e)
    return NextResponse.json({ error: "Could not start the chat. Please try again." }, { status: 500 })
  }

  // Seed every campaign/fund/category name too: tool outputs replayed from
  // earlier turns are converted before any tool runs this request. Stable
  // order keeps each option's placeholder the same across requests. Fail
  // closed: without the seed, replayed fund names would reach the model.
  const { data: optionIndex, error: optionError } = await supabase
    .from("org_donation_options")
    .select("type,name")
    .eq("org_id", auth.orgId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
  if (optionError) {
    console.error("[chat] Failed to load donation options:", optionError.message)
    return NextResponse.json(
      { error: "Chat is temporarily unavailable. Please try again." },
      { status: 503 }
    )
  }
  redactor.seedOptions(optionIndex ?? [])

  // Learn names, addresses and custom values from replayed tool outputs
  // first, so every text redaction below (the new message included) knows them.
  registerReplayedToolOutputs(messages, redactor)

  // Redact the last user message *in place* before it reaches the LLM.
  let redactedLastUserText = ""
  let rawLastUserText = ""
  let lastUserIndex = -1
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "user") continue
    const raw = extractText(messages[i])
    rawLastUserText = raw
    redactedLastUserText = redactor.redactUserText(raw)
    replaceText(messages[i], redactedLastUserText)
    lastUserIndex = i
    break
  }
  // Earlier turns come back from the client with real names restored.
  redactReplayedText(messages, redactor, lastUserIndex)

  const owner = { orgId: auth.orgId, userId: auth.userId }
  if (conversationId) {
    const started = await ensureConversation(supabase, owner, conversationId, rawLastUserText)
    if (started === "refused") return NextResponse.json({ error: "Conversation not found." }, { status: 404 })
    if (started === "error") {
      return NextResponse.json({ error: "Could not start the chat. Please try again." }, { status: 500 })
    }
  }

  // Where the user is: the screen's name and, on a profile, the donor. The donor
  // is looked up in this organisation and reaches the model as its placeholder
  // only; if the name cannot be swapped, the donor is left out.
  let viewBlock: string | undefined
  if (view) {
    let donor: { id: string; ref: string } | null = null
    if (view.donorId) {
      const name = await loadDonorName(supabase, auth.orgId, view.donorId)
      const ref = name ? redactor.redactUserText(name) : ""
      if (name && /^\[DONOR_\d+\]$/.test(ref)) donor = { id: view.donorId, ref }
    }
    viewBlock = viewPrompt(view, donor)
  }

  // Write-confirm gate: takes the previews this user was shown in their
  // previous request (stored server-side, so text-only clients work too).
  // create_donor / create_donation may write only those, once each.
  const gate = await openConfirmGate(supabase, {
    orgId: auth.orgId,
    userId: auth.userId,
    requestId: crypto.randomUUID(),
  })

  // The same wrapped tools must reach convertToModelMessages: tool outputs
  // replayed from earlier turns are raw in the UI messages, and only the
  // tools' toModelOutput redacts them before they reach the model.
  const meter = await isFeatureEnabled(auth.orgId, "touchpoint_meter")
  const tools = buildTools(auth.orgId, auth.userId, redactor, gate, { meter })

  const result = streamText({
    model: anthropic("claude-haiku-4-5-20251001"),
    system: buildSystemPrompt(auth.orgId, timeZone, { meter }, viewBlock),
    messages: await convertToModelMessages(messages as AiUIMessage[], { tools }),
    tools,
    maxOutputTokens: 16384,
    maxRetries: 2,
    stopWhen: stepCountIs(8),
    experimental_transform: redactor.createStreamTransform(),
    onFinish: async ({ text }) => {
      // This turn's previews become approvable for the user's next message.
      try {
        await gate.finalize()
      } catch (e) {
        console.error("[chat] Failed to finalize confirm gate:", e)
      }
      try {
        // Increment monthly chat usage only after the stream finishes
        // successfully — failed requests (e.g. Anthropic 5xx) should not
        // burn a quota slot.
        await incrementUsage(auth.orgId, "chat_messages")
      } catch (e) {
        console.error("[chat] Failed to increment usage:", e)
      }
      // The panel's conversations are stored when the response message is complete (below).
      if (conversationId) return
      try {
        if (redactedLastUserText) {
          await supabase.from("chat_history").insert({
            org_id: auth.orgId,
            user_id: auth.userId,
            role: "user",
            content: redactedLastUserText,
          })
        }

        // Persist the assistant response. `text` is already unredacted by
        // the stream transform for the client, so re-apply pattern redaction
        // as a last-line defense against any stray email/phone that slipped
        // through (e.g. from an LLM-hallucinated value not in the map).
        if (text) {
          await supabase.from("chat_history").insert({
            org_id: auth.orgId,
            user_id: auth.userId,
            role: "assistant",
            content: redactPIIPatterns(text),
          })
        }
      } catch (e) {
        console.error("[chat] Failed to persist history:", e)
      }
    },
  })

  if (!conversationId) return result.toUIMessageStreamResponse()

  return result.toUIMessageStreamResponse({
    onFinish: async ({ responseMessage }) => {
      // Stored for this person only, with every finished step, so cards and charts
      // come back when the conversation is reopened. The words get the same
      // last-line pattern redaction as `chat_history`.
      try {
        await saveExchange(
          supabase,
          owner,
          conversationId,
          rawLastUserText,
          storedPartsOf(responseMessage.parts, redactPIIPatterns),
          askedAgain
        )
      } catch (e) {
        console.error("[chat] Failed to store the conversation:", e)
      }
    },
  })
}
