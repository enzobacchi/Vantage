import { NextResponse } from "next/server"
import { isAuthorizedCron } from "@/lib/cron-auth"
import { runTrialEmails } from "@/lib/trial-emails/run"
import { trialEmailDeps } from "@/lib/trial-emails/service"

export const runtime = "nodejs"
export const maxDuration = 120

/**
 * Daily cron — the notes a free trial gets from Enzo after the welcome: about a week left, two
 * days left, and the day after it ends (lib/trial-emails). Each is stamped on the subscription
 * row before it is sent, so it goes once, and un-stamped if the send fails, so the next run
 * tries again. The same run tells Enzo, once per organisation, about free trials 3 or more days
 * in with no donors yet (stalled_alert_sent_at).
 *
 * Fires from Vercel Cron (see vercel.json). Auth via CRON_SECRET header.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request.headers.get("authorization"))) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    return NextResponse.json({ error: "RESEND_API_KEY not set" }, { status: 500 })
  }

  const summary = await runTrialEmails(trialEmailDeps(apiKey))
  // A failed lookup or send shows as a failed cron run, not only in the body.
  return NextResponse.json(
    { ...summary, errors: summary.errors.slice(0, 10) },
    { status: summary.errors.length > 0 ? 500 : 200 }
  )
}
