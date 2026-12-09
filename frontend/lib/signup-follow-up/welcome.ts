/**
 * Sends a new signup's emails (Enzo's welcome and his heads-up, see ./send.ts) with the server's
 * own settings. For callers outside lib/auth.ts, which keeps its own copy of this (a Slop-Free
 * Zone, not changed here). Best effort: never throws, and does nothing without RESEND_API_KEY.
 * Loads Resend only when called.
 */

import type { NewSignup } from "./send"

export async function sendSignupEmails(signup: NewSignup): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return
  try {
    const { welcomeNewSignup, resendSender } = await import("./send")
    await welcomeNewSignup(signup, {
      send: resendSender(apiKey),
      env: {
        FOUNDER_EMAIL_FROM: process.env.FOUNDER_EMAIL_FROM,
        FOUNDER_BOOKING_URL: process.env.FOUNDER_BOOKING_URL,
        FEEDBACK_EMAIL_TO: process.env.FEEDBACK_EMAIL_TO,
        NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
      },
    })
  } catch (e) {
    console.error("[signup-follow-up] signup emails failed", e instanceof Error ? e.message : e)
  }
}
