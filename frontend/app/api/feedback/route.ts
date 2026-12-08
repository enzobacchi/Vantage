import path from "node:path"
import { config } from "dotenv"
import { NextResponse } from "next/server"
import { Resend } from "resend"
import { requireUserOrg } from "@/lib/auth"
import { buildFeedbackEmail } from "@/lib/frame-extras/feedback-email"
import { createAdminClient } from "@/lib/supabase/admin"

const FROM_EMAIL = "Vantage <notifications@vantagedonorai.com>"

/** Explicitly load .env.local if FEEDBACK_EMAIL_TO or RESEND_API_KEY are missing (Next.js/Turbopack may not load them) */
function ensureFeedbackEnv(): void {
  if (process.env.FEEDBACK_EMAIL_TO && process.env.RESEND_API_KEY) return
  const candidates = [
    path.join(process.cwd(), ".env.local"),
    path.join(process.cwd(), "frontend", ".env.local"),
    path.resolve(process.cwd(), "..", ".env.local"),
  ]
  for (const envPath of candidates) {
    config({ path: envPath, override: true, quiet: true })
    if (process.env.FEEDBACK_EMAIL_TO && process.env.RESEND_API_KEY) break
  }
}
const FEEDBACK_TYPES = ["bug", "feature_request", "general"] as const

export async function POST(request: Request) {
  const auth = await requireUserOrg()
  if (!auth.ok) {
    return auth.response
  }

  let body: { type?: string; message?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const { type, message } = body
  const trimmed = typeof message === "string" ? message.trim() : ""
  if (trimmed.length < 10) {
    return NextResponse.json(
      { error: "Message must be at least 10 characters" },
      { status: 400 }
    )
  }
  if (!type || !FEEDBACK_TYPES.includes(type as (typeof FEEDBACK_TYPES)[number])) {
    return NextResponse.json(
      { error: "Invalid feedback type. Use bug, feature_request, or general" },
      { status: 400 }
    )
  }

  const supabase = createAdminClient()
  const { error } = await supabase.from("user_feedback").insert({
    organization_id: auth.orgId,
    user_id: auth.userId,
    feedback_type: type,
    message: trimmed,
  })

  if (error) {
    console.error("[feedback] POST:", error.message);
    return NextResponse.json(
      { error: "Failed to save feedback" },
      { status: 500 }
    )
  }

  // Send email notification if configured
  ensureFeedbackEnv()
  const toEmail = process.env.FEEDBACK_EMAIL_TO?.trim()
  const apiKey = process.env.RESEND_API_KEY?.trim()
  if (!toEmail || !apiKey) {
    console.log("[api/feedback] Email skipped: FEEDBACK_EMAIL_TO or RESEND_API_KEY missing (cwd:", process.cwd(), ")")
  }
  if (toEmail && apiKey) {
    const typeLabel =
      type === "bug" ? "Bug" : type === "feature_request" ? "Feature Request" : "General"
    // Who sent it. A failed lookup never holds the email back: the ids go in its place.
    const [sender, org] = await Promise.all([
      supabase.auth.admin.getUserById(auth.userId).then(
        ({ data }) => data.user,
        () => null
      ),
      supabase
        .from("organizations")
        .select("name")
        .eq("id", auth.orgId)
        .maybeSingle()
        .then(
          ({ data }) => data,
          () => null
        ),
    ])
    const meta = sender?.user_metadata as { full_name?: unknown; name?: unknown } | undefined
    const senderName =
      typeof meta?.full_name === "string" ? meta.full_name : typeof meta?.name === "string" ? meta.name : null
    const email = buildFeedbackEmail({
      typeLabel,
      message: trimmed,
      userId: auth.userId,
      orgId: auth.orgId,
      senderName,
      senderEmail: sender?.email ?? null,
      orgName: org?.name ?? null,
      referer: request.headers.get("referer"),
    })
    const resend = new Resend(apiKey)
    const { error: sendError } = await resend.emails.send({
      from: FROM_EMAIL,
      to: toEmail,
      subject: email.subject,
      html: email.html,
      ...(email.replyTo ? { replyTo: email.replyTo } : {}),
    })
    if (sendError) {
      console.error("[api/feedback] Resend failed:", sendError.message)
    } else {
      console.log("[api/feedback] Email sent to", toEmail)
    }
  }

  return NextResponse.json({ ok: true })
}
