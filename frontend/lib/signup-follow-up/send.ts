/**
 * What happens by email when someone starts a new organisation: Enzo's welcome to them (or
 * today's automatic welcome while FOUNDER_EMAIL_FROM is unset) and a heads-up to Enzo.
 * Called once per new organisation, by the request that made it (lib/auth.ts).
 * Best effort: a failed send is logged and never stops the signup.
 */

import { Resend } from "resend"

import { welcomeTrialEmailHtml } from "@/lib/email-templates"
import { TRIAL_DURATION_DAYS, type TrialTier } from "@/lib/subscription"

import { cleanBookingUrl, founderWelcomeEmail, isTestAddress, signupHeadsUpEmail } from "./emails"

export type SendMail = (message: {
  from: string
  to: string
  subject: string
  html: string
  text?: string
  replyTo?: string
}) => Promise<void>

const NOTIFICATIONS_FROM = "Vantage <notifications@vantagedonorai.com>"
const DEFAULT_APP_URL = "https://vantagedonorai.com"
/** Served from frontend/public; the proxy lets image files through without signing in. */
const PHOTO_PATH = "/email/enzo.jpg"
const SEND_TIMEOUT_MS = 5_000

function withTimeout(work: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer after ${ms / 1000}s`)), ms)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

export type NewSignup = {
  email: string | null
  fullName: string | null
  phone: string | null
  orgName: string | null
  trialTier: TrialTier | null
  trialEndsAt: string
  signedUpAt: Date
}

export type SignupEnv = {
  FOUNDER_EMAIL_FROM?: string
  FOUNDER_BOOKING_URL?: string
  FEEDBACK_EMAIL_TO?: string
  NEXT_PUBLIC_APP_URL?: string
}

export async function welcomeNewSignup(
  signup: NewSignup,
  deps: { send: SendMail; env: SignupEnv }
): Promise<void> {
  const email = signup.email?.trim() || null
  // Test and demo logins get neither of the new emails; while the switch is off they still get
  // today's welcome, exactly as before.
  const testLogin = email !== null && isTestAddress(email)

  const appUrl = (deps.env.NEXT_PUBLIC_APP_URL?.trim() || DEFAULT_APP_URL).replace(/\/+$/, "")
  const founderFrom = deps.env.FOUNDER_EMAIL_FROM?.trim()
  const enzo = deps.env.FEEDBACK_EMAIL_TO?.trim()
  const firstName = signup.fullName?.trim().split(/\s+/)[0] || null

  const sends: Array<{ label: string; run: () => Promise<void> }> = []

  if (email) {
    sends.push({
      label: "welcome",
      run: () => {
        if (!founderFrom || testLogin) {
          return deps.send({
            from: NOTIFICATIONS_FROM,
            to: email,
            subject: "Welcome to Vantage — your free trial is active",
            html: welcomeTrialEmailHtml({
              firstName,
              trialEndsAt: signup.trialEndsAt,
              trialDurationDays: TRIAL_DURATION_DAYS,
              appUrl: `${appUrl}/dashboard`,
            }),
          })
        }
        const message = founderWelcomeEmail({
          firstName,
          orgName: signup.orgName,
          trialEndsAt: signup.trialEndsAt,
          trialDurationDays: TRIAL_DURATION_DAYS,
          signInUrl: `${appUrl}/dashboard`,
          photoUrl: `${appUrl}${PHOTO_PATH}`,
          bookingUrl: cleanBookingUrl(deps.env.FOUNDER_BOOKING_URL),
        })
        return deps.send({ from: founderFrom, to: email, ...message })
      },
    })
  }

  if (enzo && !testLogin) {
    sends.push({
      label: "heads-up",
      run: () => {
        const message = signupHeadsUpEmail({
          fullName: signup.fullName,
          email: email ?? "no email on the login",
          phone: signup.phone,
          orgName: signup.orgName,
          trialTier: signup.trialTier,
          signedUpAt: signup.signedUpAt,
        })
        return deps.send({ from: NOTIFICATIONS_FROM, to: enzo, ...message, replyTo: email ?? undefined })
      },
    })
  }

  // A stalled mail service must not hold up the new login's first page for long.
  const results = await Promise.allSettled(sends.map((s) => withTimeout(s.run(), SEND_TIMEOUT_MS)))
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason)
      console.error(`[signup-follow-up] ${sends[i].label} email failed`, reason)
    }
  })
}

/** Sends through Resend; throws when Resend refuses, so the caller can log it. */
export function resendSender(apiKey: string): SendMail {
  const resend = new Resend(apiKey)
  return async (message) => {
    const { error } = await resend.emails.send(message)
    if (error) throw new Error(error.message)
  }
}
