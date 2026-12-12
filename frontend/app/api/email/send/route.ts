import { NextResponse } from "next/server"
import { requireUserOrg } from "@/lib/auth"
import { createAdminClient } from "@/lib/supabase/admin"
import { logTouchpoint } from "@/lib/meter/log-touchpoint"
import { emailEnabledServer } from "@/lib/features"
import { blankDate, checkBlanks, fillBlanks, needsBlank } from "@/lib/email/blanks"
import {
  GmailNeedsReauthError,
  GmailNotConnectedError,
  GmailSendError,
  sendGmailMessage,
} from "@/lib/gmail/send"

export const runtime = "nodejs"

const HOURLY_LIMIT = 50

export async function POST(request: Request) {
  if (!emailEnabledServer) {
    return NextResponse.json(
      { error: "Email sending is not enabled" },
      { status: 403 }
    )
  }

  const auth = await requireUserOrg()
  if (!auth.ok) {
    return auth.response
  }

  let body: { donorEmail: string; subject: string; message: string; donorId: string; timeZone?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    )
  }

  const { donorEmail, subject, message, donorId } = body
  if (!donorEmail || typeof donorEmail !== "string" || !donorEmail.trim()) {
    return NextResponse.json(
      { error: "donorEmail is required" },
      { status: 400 }
    )
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  if (!emailRegex.test(donorEmail.trim())) {
    return NextResponse.json(
      { error: "Invalid email address format" },
      { status: 400 }
    )
  }
  if (!subject || typeof subject !== "string" || !subject.trim()) {
    return NextResponse.json(
      { error: "subject is required" },
      { status: 400 }
    )
  }
  if (!message || typeof message !== "string") {
    return NextResponse.json(
      { error: "message is required" },
      { status: 400 }
    )
  }
  if (!donorId || typeof donorId !== "string") {
    return NextResponse.json(
      { error: "donorId is required" },
      { status: 400 }
    )
  }

  // A blank Vantage does not know (a typo such as {{donor_nam}}) stops the
  // send here, before any quota is used: it must never reach a donor as typed.
  const blanks = checkBlanks(subject, message)
  if (!blanks.ok) {
    return NextResponse.json(
      { error: blanks.sentence, code: "unknown_blank", blanks: blanks.blanks },
      { status: 400 }
    )
  }

  const supabase = createAdminClient()

  const { data: donor, error: donorError } = await supabase
    .from("donors")
    .select("id, display_name")
    .eq("id", donorId)
    .eq("org_id", auth.orgId)
    .maybeSingle()

  if (donorError || !donor) {
    return NextResponse.json(
      { error: "Donor not found or access denied" },
      { status: 404 }
    )
  }

  // The blanks are filled here, on the server, with the organisation's stored
  // name and the donor's own row: nothing the browser typed stands in for them.
  let orgName = ""
  if (needsBlank("org_name", subject, message)) {
    const { data: org, error: orgError } = await supabase
      .from("organizations")
      .select("name")
      .eq("id", auth.orgId)
      .maybeSingle()
    if (orgError || !org?.name) {
      return NextResponse.json(
        { error: "Could not read your organisation's name. Nothing was sent. Try again." },
        { status: 500 }
      )
    }
    orgName = org.name
  }
  const values = {
    donor_name: donor.display_name ?? "",
    org_name: orgName,
    date: blankDate(new Date(), typeof body.timeZone === "string" ? body.timeZone : null),
  }
  const filledSubject = fillBlanks(subject, values).trim()
  const filledMessage = fillBlanks(message, values)

  if (!filledSubject) {
    // The subject was only a blank, and this person has no name on file.
    return NextResponse.json(
      { error: "The subject is empty once its blank is filled in. Nothing was sent." },
      { status: 400 }
    )
  }

  // Atomic per-user hourly rate limit: reserves a slot (or rejects) in one
  // race-free call, replacing the previous count-then-insert which two
  // concurrent requests could both slip under.
  const { data: allowed, error: rateLimitError } = await supabase.rpc(
    "try_consume_email_quota",
    {
      p_user_id: auth.userId,
      p_org_id: auth.orgId,
      p_limit: HOURLY_LIMIT,
      p_window: "01:00:00",
    }
  )
  if (rateLimitError) {
    return NextResponse.json(
      { error: "Could not check email rate limit", code: "RATE_LIMIT_CHECK_FAILED" },
      { status: 500 }
    )
  }
  if (!allowed) {
    return NextResponse.json(
      {
        error: `Email rate limit exceeded. You can send up to ${HOURLY_LIMIT} emails per hour. Please try again later.`,
        code: "RATE_LIMIT_EXCEEDED",
      },
      { status: 429 }
    )
  }

  const html = `<p>${filledMessage
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>")}</p>`

  let sendResult
  try {
    sendResult = await sendGmailMessage({
      userId: auth.userId,
      orgId: auth.orgId,
      to: donorEmail.trim(),
      subject: filledSubject,
      html,
    })
  } catch (err) {
    if (err instanceof GmailNotConnectedError) {
      return NextResponse.json(
        {
          error: "Connect Gmail to send email as your ministry.",
          code: "gmail_not_connected",
        },
        { status: 412 }
      )
    }
    if (err instanceof GmailNeedsReauthError) {
      return NextResponse.json(
        {
          error: "Gmail access expired. Please reconnect.",
          code: "gmail_needs_reauth",
        },
        { status: 412 }
      )
    }
    if (err instanceof GmailSendError) {
      console.error("[email/send] Gmail API error:", err.status, err.body)
      return NextResponse.json(
        { error: "Failed to send email via Gmail. Please try again." },
        { status: 502 }
      )
    }
    const msg = err instanceof Error ? err.message : "Unknown send error"
    console.error("[email/send] Unexpected error:", msg)
    return NextResponse.json(
      { error: "Failed to send email." },
      { status: 500 }
    )
  }

  const logged = await logTouchpoint(supabase, {
    orgId: auth.orgId,
    userId: auth.userId,
    donorId,
    kind: "email",
    direction: "outbound",
    subject: filledSubject,
    content: filledMessage.trim(),
  })

  if (!logged.ok) {
    console.error("[email/send] Failed to log interaction:", logged.message)
    return NextResponse.json(
      { error: "Email sent but failed to log to timeline." },
      { status: 500 }
    )
  }

  return NextResponse.json({
    success: true,
    id: sendResult.messageId,
    fromEmail: sendResult.fromEmail,
  })
}
